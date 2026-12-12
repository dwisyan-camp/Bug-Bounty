# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/dwisyan-camp/Bug-Bounty/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/dwisyan-camp/Bug-Bounty/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's "Build the best token launch radar" bounty (`token-radar-01`). It reads the
sealed DefiLlama snapshot, finds the protocols that record no token (and are not a wrapped, staked, bridged or
exchange product of a token that already trades), prices each one with a value model built only from the
snapshot's own figures, and hands in a static dashboard that runs with no network: a ranked board, a detail view
per protocol, filters, and a farm plan with costs and times for every row.

## The value model

```
implied value = TVL × size curve × category tilt × growth × track record × reach
```

- **Size curve**: a Huber regression of ln(market cap / TVL) on ln(TVL) over the snapshot's 128 traded tokens
  that record a market cap: market cap grows as TVL^0.55, so small protocols earn larger multiples.
- **Model selection**: four candidates (one flat multiple, category multiples, size curve, size curve + category
  tilt) are scored leave-one-out on those tokens at run time; the smallest median error wins. On this snapshot
  the size curve wins: ×3.51 median out-of-sample error against ×5.07 for one flat multiple and ×4.94 for
  category multiples. Band = the winning fit's 25th / 75th percentile residuals.
- **Growth**: 1 + half the seven-day TVL change, held within ×0.55 and ×1.6.
- **Track record**: months DefiLlama has tracked it with no token, on a log curve from ×0.6 (new) to ×1.25 (3 years).
- **Reach**: 1 + 0.06 × log₂(chains).

No protocol name is hardcoded: `lib/radar.ts` reads only the ten snapshot fields. Protocols whose token trades are
kept off the board and used as comparables (the "Already trading" tab); token-less wrappers, venues, later
versions and family products are listed with their reason under "Set aside".

## Run it

```sh
# Node 22.18+, standard library only. The grader mounts /input and /output; locally:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
# then open out/dashboard/index.html in a browser (it reads out/data.js, no server needed)
```

`board.json`, `data.js` and `dossier.json` at the repository root are the outputs of that run on the kit's
snapshot (as of 2026-11-14), so `dashboard/index.html` also opens straight from a checkout.
`scripts/shoot.mjs` (a dev tool, needs Playwright) re-takes the three screenshots.

## Layout

| Path | What |
| --- | --- |
| `main.ts` | entrypoint: snapshot → board.json, data.js, dashboard/, screenshots/, dossier.json |
| `lib/radar.ts` | classification, calibration, value model, gate self-check |
| `lib/farm.ts` | farm plans: chain, gas, ticket size, hold, exit rule, steps with cost and time |
| `dashboard/` | the static page (index.html, radar.css, radar.js) |
| `screenshots/` | board, detail view, filtered view |
| `vendor/makefun-board.ts` | make.fun's dossier library, vendored from the kit |

Implied values are this radar's own estimate, not a forecast that any token will launch, and not financial advice.

## License

MIT
