// Token Radar: farm plans.
//
// Each board row gets a plan of concrete steps, each with what it costs (gas, in US dollars, at typical
// late-2026 fees on the chain the plan uses) and how long it takes. The plan is sized from the snapshot's own
// figures: the ticket keeps gas under 1% of the deposit and the position under 0.05% of the protocol's TVL, the
// hold follows the protocol's track record, and the exit rule follows its seven-day move.

export interface Step {
  title: string;
  text: string;
  cost_usd: number;
  minutes: number;
}

export interface FarmPlan {
  chain: string;
  gas_per_tx: number;
  ticket_usd: number;
  hold_days: number;
  total_cost_usd: number;
  est_airdrop_usd: number;
  action: string;
  risk: string;
  steps: Step[];
}

interface PlanInput {
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  months_tracked: number | null;
  stage: string;
  implied_value_usd: number;
  airdrop_per_1k: number;
}

/** Typical cost of one contract call, in US dollars. */
const GAS: [RegExp, number][] = [
  [/^ethereum$/i, 2.5],
  [/^bitcoin$/i, 1.5],
  [/^(solana|sui|aptos|ton|tron|hyperliquid l1|near|stellar|ripple|cardano|algorand)$/i, 0.02],
  [/^(arbitrum|base|optimism|linea|scroll|zksync era|blast|mantle|mode|unichain|ink|plasma|monad|sonic|berachain|robinhood chain|abstract|soneium|katana|starknet|polygon zkevm)$/i, 0.05],
];
export function gasFor(chain: string): number {
  for (const [re, usd] of GAS) if (re.test(chain)) return usd;
  return 0.1;
}

/** The chain a plan uses: the cheapest of the protocol's first three listed chains (DefiLlama lists the largest first). */
export function pickChain(chains: string[]): string {
  const top = chains.slice(0, 3);
  if (top.length === 0) return 'Ethereum';
  return top.reduce((best, c) => (gasFor(c) < gasFor(best) ? c : best), top[0]!);
}

interface Play {
  action: string;
  enter: string;
  txs: number;
  minutes: number;
  upkeep: string;
  risk: string;
}

/** What a depositor actually does, by DefiLlama category family. */
function play(category: string): Play {
  const c = category.toLowerCase();
  if (/curator|capital allocator|yield aggregator|liquidity manager|options vault|indexes/.test(c))
    return { action: 'vault deposit', enter: 'approve the stablecoin and deposit into its largest USDC or ETH vault; note the vault address and share price', txs: 2, minutes: 10, upkeep: 'compare the vault\'s net APY with plain lending once a month; move only if it trails by more than 2 points', risk: 'curator risk: the vault lends into markets you did not pick; read its allocation page before sizing up' };
  if (/dex|amm|clmm|perps|derivatives|options|prediction|basis/.test(c))
    return { action: 'trade and provide liquidity', enter: 'swap or trade a small size to register activity, then add liquidity to a deep stable or majors pool so the deposit earns fees as well as points', txs: 3, minutes: 20, upkeep: 'make 2 to 4 trades a month in different weeks: programmes weigh active weeks, not one big day', risk: 'impermanent loss and liquidation risk; keep leverage at 1× while farming' };
  if (/lending|cdp|uncollateralized|collateral|rwa lending/.test(c))
    return { action: 'supply and borrow', enter: 'supply a blue-chip collateral, then borrow 25% to 35% of its limit in a stablecoin and supply that back, so both sides of the book count', txs: 4, minutes: 20, upkeep: 'keep the health factor above 2.0; check it weekly and after any 10% market move', risk: 'liquidation and oracle risk; never loop past 2× while farming' };
  if (/rwa|stablecoin|dual-token|basis trading|ce ?defi|yield$|farm|leveraged/.test(c))
    return { action: 'mint or deposit the yield asset', enter: 'mint or buy its yield-bearing token with USDC and hold it in the protocol\'s own vault or points-eligible pool', txs: 2, minutes: 15, upkeep: 'claim and redeposit yield monthly; keep the asset in the eligible contract, not your wallet', risk: 'issuer and redemption risk: check the redemption queue length before entering' };
  if (/restaking|staking pool|chain|anchor btc|decentralized btc|payments|privacy/.test(c))
    return { action: 'stake or bridge in', enter: 'stake or bridge the native asset through the protocol\'s own app and keep the receipt token in its points-eligible form', txs: 2, minutes: 20, upkeep: 'restake rewards monthly and use the network for one real transfer a month', risk: 'unbonding delay: exits can take days, so size what you can leave locked' };
  return { action: 'deposit and use', enter: 'deposit a stablecoin through its main product and use one core feature, so the address shows real use and not only a balance', txs: 2, minutes: 15, upkeep: 'use the product once a week for the first month, then twice a month', risk: 'smart-contract risk on a young record: cap the position and keep it in one wallet' };
}

const usd = (x: number) => (x >= 1000 ? `$${Math.round(x).toLocaleString('en-US')}` : x >= 10 ? `$${x.toFixed(0)}` : `$${x.toFixed(2)}`);
const big = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : usd(x));

export function farmPlan(r: PlanInput, multipleText: string): FarmPlan {
  const chain = pickChain(r.chains);
  const gas = gasFor(chain);
  const p = play(r.category);
  // Ticket: gas for the whole plan under 1% of the deposit, never more than 0.05% of TVL, $250 to $25,000.
  const planTxs = 2 + p.txs + 6 + 2;
  const floor = Math.max(250, Math.ceil((gas * planTxs * 100) / 50) * 50);
  const ticket = Math.min(25_000, Math.max(floor, Math.floor((r.tvl_usd * 0.0005) / 50) * 50));
  const months = r.months_tracked ?? 12;
  // Hold: younger records need longer to reach a snapshot; old ones may be near one, but programmes rarely snapshot under 60 days.
  const hold = months < 6 ? 180 : months < 18 ? 120 : 90;
  const exitDrop = r.change_7d !== null && r.change_7d < -10 ? 20 : 15;
  const bridgeCost = chain.toLowerCase() === 'ethereum' ? 0 : gas * 2 + 1;
  const enterCost = gas * p.txs;
  const upkeepCost = gas * 6;
  const claimCost = gas * 2;
  const total = bridgeCost + enterCost + upkeepCost + claimCost;
  const estDrop = (r.airdrop_per_1k * ticket) / 1000;

  const steps: Step[] = [
    {
      title: 'Check the record',
      text: `Check (10 min, $0): open ${r.name}'s app from its DefiLlama page, confirm no token or ticker is listed and whether a points page exists, and note today's TVL of ${big(r.tvl_usd)} as your baseline.`,
      cost_usd: 0,
      minutes: 10,
    },
    {
      title: `Fund on ${chain}`,
      text:
        chain.toLowerCase() === 'ethereum'
          ? `Fund (5 min, $0 extra): hold ${usd(ticket)} of USDC and about ${usd(gas * 10)} of ETH for gas in one fresh wallet on Ethereum, its first-listed chain.`
          : `Fund (15 min, ~${usd(bridgeCost)}): bridge ${usd(ticket)} of USDC plus ${usd(Math.max(1, gas * 20))} of gas to ${chain} with a canonical or intent bridge, into one wallet you will keep for the whole plan.`,
      cost_usd: bridgeCost,
      minutes: chain.toLowerCase() === 'ethereum' ? 5 : 15,
    },
    {
      title: `Enter: ${p.action}`,
      text: `Enter (${p.minutes} min, ~${usd(enterCost)} gas over ${p.txs} transactions): ${p.enter}.`,
      cost_usd: enterCost,
      minutes: p.minutes,
    },
    {
      title: 'Keep the address active',
      text: `Upkeep (10 min a month, ~${usd(upkeepCost)} over ${Math.round(hold / 30)} months): ${p.upkeep}.`,
      cost_usd: upkeepCost,
      minutes: 10 * Math.round(hold / 30),
    },
    {
      title: 'Hold and watch the exit rule',
      text: `Hold ${hold} days, checking every Monday (5 min, $0): exit if TVL falls more than ${exitDrop}% below your ${big(r.tvl_usd)} baseline in one week, or if the team says no token is planned. Watch for ${p.risk}.`,
      cost_usd: 0,
      minutes: 5 * Math.round(hold / 7),
    },
    {
      title: 'Claim and take profit',
      text: `After a launch (20 min, ~${usd(claimCost)}): claim within the window, sell a third at listing to cover costs and keep the rest only while TVL holds. Model estimate at ${multipleText} TVL and an ${Math.round(0.08 * 100)}% depositor share: ~${usd(estDrop)} on a ${usd(ticket)} ticket.`,
      cost_usd: claimCost,
      minutes: 20,
    },
  ];
  return {
    chain,
    gas_per_tx: gas,
    ticket_usd: ticket,
    hold_days: hold,
    total_cost_usd: Math.round(total * 100) / 100,
    est_airdrop_usd: Math.round(estDrop * 100) / 100,
    action: p.action,
    risk: p.risk,
    steps,
  };
}
