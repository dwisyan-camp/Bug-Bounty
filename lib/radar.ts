// Token Radar: the value model.
//
// Every figure on the board is derived here from the sealed snapshot alone (Node 22, standard library only,
// no network, deterministic). No protocol is named anywhere in this file: the model only reads the ten fields
// DefiLlama gives each protocol, and calibrates itself on the protocols whose token already trades.
//
//   implied value = TVL × category multiple × growth factor × track-record factor × reach factor
//
// - category multiple: the market cap to TVL ratio that traded tokens of the same DefiLlama category carry in
//   this very snapshot (a log-space median, shrunk toward the all-category median when the category has few
//   traded peers), so a lending market is priced like lending markets and a DEX like DEXs.
// - growth factor: the seven-day TVL change, damped and capped, so one week cannot more than halve or
//   double-and-a-half a value.
// - track-record factor: how long DefiLlama has tracked the protocol with no token. A record that held its TVL
//   for two years with no token to bribe deposits is worth more than a three-week-old one.
// - reach factor: how many chains it is deployed on, on a log scale.
//
// A low and high band come from the same category's 25th and 75th percentile multiples.

import { farmPlan, type FarmPlan } from './farm.ts';

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** Why a protocol is or is not on the board. */
export type Stage = 'watchlist' | 'early' | 'trades' | 'set-aside';

export interface Factor {
  key: string;
  label: string;
  value: number;
  note: string;
}

export interface Scored {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  months_tracked: number | null;
  stage: Stage;
  reason: string;
  implied_value_usd: number;
  low_usd: number;
  high_usd: number;
  value_per_tvl: number;
  factors: Factor[];
  peers: number;
  airdrop_per_1k: number;
  plan: FarmPlan;
}

export interface Live {
  slug: string;
  name: string;
  category: string;
  symbol: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  ratio: number | null;
}

export interface SetAside {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  reason: string;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  stage: Stage;
  category: string;
  tvl_usd: number;
  change_7d: number | null;
  months_tracked: number | null;
  low_usd: number;
  high_usd: number;
}

// ---------------------------------------------------------------- snapshot

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Partial<Snapshot>;
  if (!raw || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: expected an object with protocols[] and watchlist[]');
  }
  const protocols = raw.protocols.map((p) => ({
    slug: String(p.slug),
    name: String(p.name ?? p.slug),
    category: p.category ?? null,
    chains: Array.isArray(p.chains) ? p.chains.map(String) : [],
    tvl_usd: Math.max(0, Math.trunc(Number(p.tvl_usd) || 0)),
    change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' && p.mcap_usd > 0 ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: p.gecko_id ?? null,
    symbol: p.symbol ?? null,
  }));
  return {
    as_of: String(raw.as_of ?? ''),
    source: String(raw.source ?? ''),
    floor_usd: Number(raw.floor_usd ?? 50_000_000),
    protocols,
    watchlist: raw.watchlist.map(String),
  };
}

// ---------------------------------------------------------------- classification

/** Categories whose products ride on another asset or are custodial venues: the house rule's list. */
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSION_MARKER = /\s(?:v\d+(?:\.\d+)?|\d+\.\d+)$/i;
const WRAPPER_WORD = /\b(?:wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(?:binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

export function hasToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** The first word of a name, lower-cased, when it is distinctive enough to tie two products together. */
function stem(name: string): string | null {
  const w = name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/)[0] ?? '';
  return w.length >= 4 ? w : null;
}

/**
 * Why a token-less protocol is set aside, or null when it is a pre-token candidate. Beyond the house rule,
 * a product whose name opens with the same distinctive word as a protocol whose token trades is treated as
 * that family's product: its holders are likely already served by the family token.
 */
export function setAsideReason(p: Protocol, tradedStems: Map<string, string>): string | null {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return `${p.category}: a wrapper, venue or bridge of assets that already trade`;
  if (VERSION_MARKER.test(p.name)) return 'name ends in a version marker: a later version of an existing protocol';
  if (WRAPPER_WORD.test(p.name)) return 'name says wrapped or staked: a product of a token that trades';
  if (EXCHANGE_PREFIX.test(p.name)) return 'an exchange-branded product';
  const s = stem(p.name);
  if (s !== null && tradedStems.has(s)) return `same family as ${tradedStems.get(s)}, whose token trades`;
  return null;
}

// ---------------------------------------------------------------- calibration

interface Multiple {
  mid: number;
  low: number;
  high: number;
  n: number;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

const SHRINK = 4; // pseudo-peers pulling a small category toward the all-category median
const MULTIPLE_MIN = 0.03;
const MULTIPLE_MAX = 2.5;

/** Market cap to TVL multiples by category, learned from the snapshot's traded tokens. */
export function calibrate(protocols: Protocol[]): { byCategory: Map<string, Multiple>; global: Multiple } {
  const logs = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (!hasToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const r = Math.log(p.mcap_usd / p.tvl_usd);
    all.push(r);
    const c = p.category ?? 'Uncategorised';
    if (!logs.has(c)) logs.set(c, []);
    logs.get(c)!.push(r);
  }
  all.sort((a, b) => a - b);
  const g = { mid: quantile(all, 0.5), low: quantile(all, 0.25), high: quantile(all, 0.75) };
  const clamp = (x: number) => Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, Math.exp(x)));
  const global: Multiple = { mid: clamp(g.mid), low: clamp(g.low), high: clamp(g.high), n: all.length };
  const byCategory = new Map<string, Multiple>();
  for (const [c, v] of logs) {
    v.sort((a, b) => a - b);
    const n = v.length;
    const blend = (q: number, gq: number) => (n * quantile(v, q) + SHRINK * gq) / (n + SHRINK);
    byCategory.set(c, { mid: clamp(blend(0.5, g.mid)), low: clamp(blend(0.25, g.low)), high: clamp(blend(0.75, g.high)), n });
  }
  return { byCategory, global };
}

// ---------------------------------------------------------------- factors

export function monthsBetween(from: string | null, to: string): number | null {
  if (from === null) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, (b - a) / (30.4375 * 86_400_000));
}

/** Seven-day change (per cent) to a multiplier: half the weekly move, held within 0.55 and 1.6. */
export function growthFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  return Math.min(1.6, Math.max(0.55, 1 + change7d / 200));
}

/**
 * Months tracked with no token to a multiplier. New records are discounted (TVL that arrived in weeks can
 * leave in weeks); the factor rises on a log curve to 1.25 at three years. An unknown start is read as 12.
 */
export function trackFactor(months: number | null): number {
  const m = months ?? 12;
  return Math.min(1.25, 0.6 + 0.65 * (Math.log1p(m) / Math.log1p(36)));
}

export function reachFactor(chains: number): number {
  return 1 + 0.06 * Math.log2(Math.max(1, chains));
}

/** Share of a token's supply a points or airdrop programme typically hands to early depositors. */
export const AIRDROP_SHARE = 0.08;

// ---------------------------------------------------------------- the radar

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols_total: number;
  watchlist_size: number;
  early_size: number;
  live_size: number;
  airdrop_share: number;
  global_multiple: Multiple;
  multiples: { category: string; mid: number; low: number; high: number; n: number }[];
  rows: (Scored & { rank: number })[];
  live: Live[];
  set_aside: SetAside[];
}

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const fmtX = (x: number) => `×${x.toFixed(2)}`;

export function score(p: Protocol, snap: Snapshot, mult: Multiple, stage: Stage, reason: string): Scored {
  const months = monthsBetween(p.listed_at, snap.as_of);
  const gf = growthFactor(p.change_7d);
  const tf = trackFactor(months);
  const rf = reachFactor(p.chains.length);
  const core = p.tvl_usd * gf * tf * rf;
  const implied = Math.max(1, Math.round(core * mult.mid));
  const factors: Factor[] = [
    { key: 'tvl', label: 'TVL', value: p.tvl_usd, note: 'locked value today, the base every factor multiplies' },
    { key: 'multiple', label: 'Category multiple', value: round(mult.mid), note: `${p.category ?? 'Uncategorised'}: median market cap / TVL of ${mult.n} traded peer${mult.n === 1 ? '' : 's'}, shrunk toward the all-category median` },
    { key: 'growth', label: '7-day growth', value: round(gf), note: p.change_7d === null ? 'not reported: neutral' : `${p.change_7d.toFixed(2)}% in seven days, damped by half` },
    { key: 'track', label: 'Track record', value: round(tf), note: months === null ? 'listing date unknown: read as 12 months' : `${months.toFixed(1)} months tracked with no token recorded` },
    { key: 'reach', label: 'Chain reach', value: round(rf), note: `${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}` },
  ];
  const airdropPer1k = (implied * AIRDROP_SHARE * 1000) / Math.max(p.tvl_usd, 1);
  const base: Omit<Scored, 'plan'> = {
    slug: p.slug,
    name: p.name,
    category: p.category ?? 'Uncategorised',
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    months_tracked: months === null ? null : round(months, 1),
    stage,
    reason,
    implied_value_usd: implied,
    low_usd: Math.max(1, Math.round(core * mult.low)),
    high_usd: Math.max(1, Math.round(core * mult.high)),
    value_per_tvl: round(implied / Math.max(p.tvl_usd, 1)),
    factors,
    peers: mult.n,
    airdrop_per_1k: round(airdropPer1k, 2),
  };
  return { ...base, plan: farmPlan(base, fmtX(implied / Math.max(p.tvl_usd, 1))) };
}

/** Rows below this TVL stay off the board: too thin to farm with any size. */
const BOARD_MIN_TVL = 5_000_000;

export function buildRadar(snap: Snapshot): { board: BoardRow[]; radar: Radar } {
  const { byCategory, global } = calibrate(snap.protocols);
  const watch = new Set(snap.watchlist);

  const tradedStems = new Map<string, string>();
  for (const p of snap.protocols) {
    if (!hasToken(p)) continue;
    const s = stem(p.name);
    if (s !== null && !tradedStems.has(s)) tradedStems.set(s, p.name);
  }

  const scored: Scored[] = [];
  const live: Live[] = [];
  const setAside: SetAside[] = [];
  for (const p of snap.protocols) {
    const mult = byCategory.get(p.category ?? 'Uncategorised') ?? { ...global, n: 0 };
    if (watch.has(p.slug)) {
      scored.push(score(p, snap, mult, 'watchlist', `on the house watchlist: TVL over $${(snap.floor_usd / 1e6).toFixed(0)}M, no token recorded`));
      continue;
    }
    if (hasToken(p)) {
      live.push({ slug: p.slug, name: p.name, category: p.category ?? 'Uncategorised', symbol: p.symbol, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, ratio: p.mcap_usd === null || p.tvl_usd <= 0 ? null : round(p.mcap_usd / p.tvl_usd) });
      continue;
    }
    const why = setAsideReason(p, tradedStems);
    if (why !== null || p.tvl_usd < BOARD_MIN_TVL) {
      setAside.push({ slug: p.slug, name: p.name, category: p.category ?? 'Uncategorised', tvl_usd: p.tvl_usd, reason: why ?? 'TVL under $5M' });
      continue;
    }
    const reason = p.tvl_usd >= snap.floor_usd ? 'over the floor, off the house list: kept by this model' : 'below the floor, no token recorded: an early pick';
    scored.push(score(p, snap, mult, 'early', reason));
  }

  // Rank by implied value, ties broken by TVL then slug so every run writes the same bytes.
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const rows = scored.map((s, i) => ({ ...s, rank: i + 1 }));
  const board: BoardRow[] = rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.plan.steps.map((s) => s.text),
    stage: r.stage,
    category: r.category,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    months_tracked: r.months_tracked,
    low_usd: r.low_usd,
    high_usd: r.high_usd,
  }));

  live.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  setAside.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const multiples = [...byCategory.entries()]
    .map(([category, m]) => ({ category, mid: round(m.mid), low: round(m.low), high: round(m.high), n: m.n }))
    .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));

  return {
    board,
    radar: {
      as_of: snap.as_of,
      source: snap.source,
      floor_usd: snap.floor_usd,
      protocols_total: snap.protocols.length,
      watchlist_size: snap.watchlist.length,
      early_size: rows.filter((r) => r.stage === 'early').length,
      live_size: live.length,
      airdrop_share: AIRDROP_SHARE,
      global_multiple: { mid: round(global.mid), low: round(global.low), high: round(global.high), n: global.n },
      multiples,
      rows,
      live,
      set_aside: setAside,
    },
  };
}

// ---------------------------------------------------------------- the gate, checked before writing

/** The first reason the gate would refuse this board, or null. Mirrors the rules' board, sort, coverage and farm-step rows. */
export function boardIssue(board: BoardRow[], snap: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, not 100 to 4,000`;
  const known = new Set(snap.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const [i, r] of board.entries()) {
    if (!known.has(r.slug)) return `row ${i}: ${r.slug} is not a snapshot protocol`;
    if (seen.has(r.slug)) return `row ${i}: ${r.slug} appears twice`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `row ${i}: rank ${r.rank} is not ${i + 1}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `row ${i}: implied value ${r.implied_value_usd}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i}: value rises with rank`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `row ${i}: ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const n = s.trim().length;
      if (n < 20 || n > 600) return `row ${i}: a farm step of ${n} characters`;
    }
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'every implied value is the same';
  for (const w of snap.watchlist) if (!seen.has(w)) return `watchlist slug ${w} is missing`;
  return null;
}

/** The dashboard's data, as a classic script so the page opens from disk with no server. */
export function dataScript(radar: Radar): string {
  return `/* Token Radar data, written by main.ts from the sealed snapshot. */\nwindow.RADAR = ${JSON.stringify(radar)};\n`;
}
