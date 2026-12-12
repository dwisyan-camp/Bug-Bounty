// Token Radar: a token launch radar for make.fun's token-radar-01 bounty (Node 22, standard library only).
//
// Reads the sealed DefiLlama snapshot (/input/snapshot.json, or --input <file|dir>), prices every protocol that
// records no token with the model in lib/radar.ts, writes the ranked board to /output/board.json and the page's
// data to /output/data.js, copies dashboard/ and screenshots/ to /output, and writes /output/dossier.json last
// with buildDossier from vendor/makefun-board.ts. No network, no clock: two runs write the same bytes.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR (or --output) stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/radar.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const DOSSIER_CAPS = {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
};
const PLAIN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq?.slice(name.length + 3);
}

function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** Copy a directory's plain regular files (recursively), skipping dot-names. Returns the relative paths copied. */
function copyTree(from: string, to: string, prefix = ''): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    if (!PLAIN.test(name)) fail(`${prefix}${name}: names are letters, digits and . _ -`);
    const src = join(from, name);
    const st = statSync(src);
    if (st.isDirectory()) copied.push(...copyTree(src, join(to, name), `${prefix}${name}/`));
    else if (st.isFile()) {
      copyFileSync(src, join(to, name));
      copied.push(`${prefix}${name}`);
    }
  }
  return copied;
}

const input = arg('input') ?? '/input';
const inputFile = input.endsWith('.json') ? input : join(input, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|dir> or mount /input`, 2);
const out = arg('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the board would fail the gate: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: snapshot.as_of, model: 'tvl x category multiple x growth x track record x reach', rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

const pages = copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
if (!pages.includes('index.html')) fail('dashboard/index.html is missing');
const shots = copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images: hand in 3 or 4 (board, detail, filtered)`);

// Last: the scorer rebuilds the dossier from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, DOSSIER_CAPS));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols read; board of ${board.length} rows ` +
    `(${radar.watchlist_size} watchlist, ${radar.early_size} early); size curve fit on ${radar.model.n} traded tokens, LOO error ×${radar.model.checks.find((c) => c.key === radar.model.key)!.median_error_x}; ` +
    `${radar.set_aside.length} set aside\ntoken radar: wrote board.json, data.js, dashboard/ (${pages.length} files), ` +
    `screenshots/ (${shots.length}) and dossier.json to ${out}\n`,
);
