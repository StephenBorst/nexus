# Edge hunt scripts

Python, offline, read-only: they fetch Binance's public archive and write only to the folder they run in. Results: `docs/research/edge-hunt-2027-01-01.md`.

From an empty folder holding these files in `scr/`: `lst` (every perp) → `dl` (files) → `panel` → `xs a`, `xs m`, `ts` (the eleven) → `plac`, `atk`, `atk2`, `atk3`
(trying to break X6) → `dec`, `dect` (December, Orderly's coins) → `okx`, `fin`. Needs numpy, pandas, aiohttp, arch. `dl` takes a kind and a JSON list of symbols.
`dect`, `atk` and `okx` also read saved replies of Orderly's `/v1/public/futures` and our `/intel/okx-taker`.
