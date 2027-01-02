# Nomos Map: development

[README](../../README.md) · [Manual](MANUAL.md) · [Environment variables](ENVIRONMENT.md)

```bash
npm test
```

`npm test` has two stages. First all tests run in parallel, then the timing tests in `test/basarim/` (terrain step,
province transfer) run one by one: they put a wall-clock limit on a step and run apart so that the suite's own load does
not distort the measurement. If the first stage fails, the second does not run. The output has two summaries; the total
test count is their sum. Extra arguments given with `npm test -- ...` go to the second stage only.

Browser test suite: `npm run duman` (one scenario `npm run duman -- s04`, core only `npm run duman -- --cekirdek`, list
`npm run duman -- --liste`, another engine `npm run duman -- --tarayici firefox` or `--tarayici webkit`). It needs
Python 3 and Playwright (Chromium; Firefox and WebKit for the other engines) installed on the machine; they are not repository
dependencies, the script installs nothing and it is not part of `npm test` (without Python or Playwright it exits with
code 2; on Windows the automatic install of the Python Install Manager is switched off while probing). Each scenario
starts its own server on port 0, on 127.0.0.1 only, in a `zorby-duman-` folder under the system temporary folder, sets up
the demo committee and blocks outbound requests; afterwards it closes the server and removes the folder (the server also
removes it when it shuts down after an interrupted run). It never touches real committees or the local data folder. A
scenario fails if an event limit line (`[limit]`) appears in the server log. For a failed scenario, the screenshot, DOM dump and
last console lines (passwords masked) are in the `zorby-kanit-` folder printed in the output. Exit codes: 0 passed,
1 failed, 2 environment missing, 3 usage error, 4 a safety guard refused.

**Caching of files.** The page asks for code, style and data files at an address with a version stamp (`/v/<build id>/js/...`,
`server/static-stamp.js`). The stamp is a digest of the file contents; since such an address never changes, the browser keeps it for a
year and the second visit only asks for the page itself and the state. `index.html` is never stored: a new version changes the stamp
and with it every address, so no old file remains. A file that changes while the server is running, or is asked for with another
stamp, is served but not stored. Code is sent without comments (the file on disk does not change and line numbers stay the same), and
country borders travel in a shorter lossless form. A delegate downloads only the map and the Map and Updates tabs; the properties panel,
the country window, the right-click menu and printing arrive on first use. The panels of the Crisis Staff are never requested for a
delegate (`DESK_ONLY` and `ON_NEED` in `public/js/main-panels.js`). A first tap made while the connection is down is not lost: the part
arrives and opens when the connection is back; if it cannot be loaded, a "Reload the page" button appears (`public/js/late.js`). Measurement: `python tools/giris-yuku.py`.

The tests cover the visibility rule, every operation, and end-to-end leak scenarios with an admin and delegates
connected to a real server. Data schema: section 2 of `docs/SPEC.md`; user requirements: `docs/ISTEKLER.md`; audit reports:
Data schema: section 2 of `docs/SPEC.md`; user requirements: `docs/ISTEKLER.md`. The technical contracts build on each other; where they conflict, the newer one wins:

| Document | Topic |
|---|---|
| `docs/SPEC.md` | Base contract: modules, data schema, visibility rule |
| `docs/SPEC-v36.md` | Effects of icons on countries, automatic damage |
| `docs/SPEC-v37.md` | Country status open to everyone, party instead of color on icons, the Status screen |
| `docs/SPEC-v38.md` | No color labels in the interface, only parties; the World section |
| `docs/SPEC-v39.md` | Inputs with units, currencies, exchange rates, foreign debt, linked economy |
| `docs/SPEC-v40.md` | Fixes of the general review: staying up, and things that worked wrongly |
| `docs/SPEC-v41.md` | War, territory, army, politics and ties between countries |
| `docs/SPEC-v42.md` | Setting up countries together, who plays whom, ready-made events |
| `docs/SPEC-v43.md` | Real countries with official population and economy figures |
| `docs/SPEC-v44.md` | Everyday work of the Crisis Staff and the delegates; the country's course, the news of the month, a fast first sign-in |
| `docs/SPEC-v46.md` | The cost of a unit, the economy by territory, countries born on the map, occupied provinces, realistic war |
| `docs/SPEC-v47.md` | What v46 left: the land of countries deleted together, money from country to country, surrender, the phone |

```
server/        Express + Socket.io, operation validation, per-profile filtering, automatic backups, icon proxy
shared/        code shared by server and browser: schema, visibility rule, two languages, color
public/js/     browser modules (no build step)
public/data/   Natural Earth country, province (admin1/) and settlement data, My Maps icon catalogue
public/sw.js   notification worker (no cache, no request interception)
tools/         one-click launcher (Windows, macOS, Linux), restoring backups, demo session, data preparation, packaging
deploy/        Docker Compose + Caddy, systemd unit and Caddy example without Docker
```

Map data: [Natural Earth](https://www.naturalearthdata.com/) (public domain). The My Maps icon catalogue was extracted
from the Google My Maps editor's own tables; the icon images belong to Google and are not stored in this repository.

Population and economy figures of real countries (`public/data/ulke-verisi.json`): [World Bank](https://data.worldbank.org/),
World Development Indicators and Worldwide Governance Indicators, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
retrieved on 17 December 2026. Values were converted to the units of the game and rounded; the generator is
`tools/ulke-verisi.mjs`. The population and GDP shares of provinces (`public/data/il-payi.json`) are not official
statistics: `tools/il-payi.mjs` works them out from settlements, area and the urban share.
