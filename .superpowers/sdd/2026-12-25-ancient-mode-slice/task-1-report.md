# Task 1 Report — Era and BC shared core

## Implementation
- Created `shared/era.js` with strict era helpers, BC/stored-year conversion, EN/TR BC parsing and display, stored game-date formatting, and year-safe UTC day addition.
- Added era-aware delegation to `shared/schema.js` for `formatGameDate(v, opts)` and `addGameDays(date, days, opts)` while preserving default modern output and bounds.
- Added explicit era normalization to `server/ops-helpers.js`: only `ancient` is persisted; missing, modern, invalid, and non-ancient values omit `settings.era`.
- Added no ancient geography, city data, troop/combat/catalogue changes, or icon changes.

## Test Evidence
### RED
- Initial focused run failed because `shared/era.js` was missing.
- Added normalization/round-trip coverage and ran it before implementing era normalization; it failed because invalid `era: 'bad'` leaked through `normalizeSettings` as an extra setting.

### GREEN
- Post-implementation focused run: `node --import ./test/ortam-temiz.mjs --test test/ancient-era.test.js` — 7 tests passed.
- Combined focused and existing date suites: 118 tests passed.
- Post-commit focused run: 7 tests passed.

## Fix evidence — open findings
### TDD RED
- Added a focused ancient `settings.gameDate` boundary test for `2200-12-31`, `2400-12-31`, `0001-01-01`, `2401-01-01`, and `9999-12-31`.
- Ran `node --import ./test/ortam-temiz.mjs --test test/ancient-era.test.js`; RED confirmed ancient mode incorrectly accepted `2401-01-01`.

### Implementation
- Updated `shared/schema.js` `normalizeGameDate(v, opts)` to enforce the ancient stored-year upper bound of 2400 only when era is ancient; modern and missing-era behavior remains 1–9999.
- Updated `server/ops-helpers.js` settings game-date normalization to pass era context, so base and patch game dates are validated under the active era.
- Updated `server/ops-war.js` `repairReadyOn(s, report)` to call `addGameDays(date, days, { era: eraOf(s.settings) })`, preserving the surrounding repair behavior.

### GREEN
- Post-fix focused run: 8/8 tests passed.
- Relevant existing date/settings/war suites: 135/135 tests passed.

## Files Changed
- `shared/era.js`
- `shared/schema.js`
- `server/ops-helpers.js`
- `server/ops-war.js`
- `test/ancient-era.test.js`

## Commit
- Original Task 1 SHA: `116af46c5631d4ffef4b4a37be6853543ff1b72a`
- Original subject: `Add era and BC shared date core`
- Follow-up fix SHA: `3a99ba9b7aa18a9e83b3a18cbed86e8c29e4e1d2`
- Follow-up fix subject: `Fix era-aware date bounds and repair rollover`

## TDD Sequence
1. Wrote `test/ancient-era.test.js` first.
2. Ran focused test and observed RED for missing module.
3. Implemented `shared/era.js` and schema delegation.
4. Added normalization test and observed RED for invalid era leakage.
5. Implemented explicit era normalization.
6. Added ancient-boundary RED test and observed `2401-01-01` incorrectly accepted.
7. Implemented era-aware normalization and repair caller option.
8. Ran focused and existing suites GREEN.
9. Review, stage, and commit the fix pass.

## Self-Review
- Modern `formatGameDate` remains `DD/MM/YYYY` without an opts era.
- Modern `addGameDays` keeps the existing clamp to `9999-12-31` and leap-year behavior.
- Ancient addition uses the stored year range and clamps only above 9999, not ancient year 2400 boundaries; this task specifies year-safe UTC behavior for 1–9999, while BC conversion maps only ancient stored values 1–2400.
- Missing era is omitted in new/normalized modern sessions.
- Legacy `newSessionData`/`upgradeSession` round-trip was covered for missing era in the focused test.
- Ancient settings now reject stored ISO years above 2400 and retain 1–2400, including `0001-01-01` and `2400-12-31`.
- Modern/missing-era settings retain existing stored ISO year support through 9999.
- Real clock `createdAt`, `updatedAt`, `savedAt`, and log timestamps are untouched.
- Era immutability after map content exists was not implemented in this task; the brief assigns shared core only and later session/task work owns enforcement.
- No prohibited areas were modified.

## Concerns
- `parseBcIso` rejects whitespace around components beyond outer trimming, as intended by strict input requirements.
- Ancient stored dates outside 1–2400 format without a BC label in `formatBcIso` (it returns `''`), keeping display safe from invalid stored years.
- The pre-existing untracked `docs/superpowers/` directory remains untouched and uncommitted.
