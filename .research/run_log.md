# .research run log

- 2026-12-27 — Created .research/ project context manifest (project_manifest.yml,
  experiment_matrix.yml, data_dictionary.yml, open_questions.md, decisions.md) so future
  agents orient without re-fetching the whole repo. Working tree on nomos-map branch
  qol/file-cleanup with uncommitted cleanup (renames, deploy changes, SPEC doc removals).
  Ancient mode tasks 01-08 and custom-map-sets dropdown commits exist in history.

- 2026-12-27 — Rebranded all zorby → nomos across tracked non-test files: package name,
  data formats (project/backup/media/round/yerel-yedek), paths, defaults, deploy config,
  Dockerfile, docs, and .research/ context files. Test directory left for the other agent.
  Gate: confirmed no zorby remains in any tracked non-test file; npm test not rerun (user
  directed test work to another agent). Confirmed by user.

- 2026-12-27 — Removed unnecessary tracked clutter: .superpowers/ session report,
  ornekler/ example KMLs, _test-out.txt test artifact, superseded oldREADME.md (5 files,
  19209 deletions). Kept package-lock.json (user decision: stays). Commit fffe769 on main,
  pushed to origin/main. Gate: working tree clean after commit.

- 2026-12-27 — Reconnected old-root feature/ancient branches to main via
  `git merge --allow-unrelated-histories main` (option b), resolving all add/add conflicts
  in favor of main's rebranded Nomos content. Branches preserved and not behind main:
  ancient-mode (+3), ancient-mode-01..08 (+4 each), ancient-mode-integration (+19),
  chore/file-cleanup (+50), feature/map-sets (+25). All pushed to origin (--all). Gate:
  `git rev-list main...branch` shows 0 behind for every branch.

- 2026-12-27 — Fixed map-sets shortcut on feature/map-sets: removed closed KNOWN_MAP_SETS
  list and the root-level countries-carthagerome.json override; any map set under
  public/data/maps/<set>/ now loads via /data/maps/<set>/countries.geojson; ops-helpers
  persists any non-empty mapSet (was only carthagerome, silently dropping others).
  Commit b500e65 on feature/map-sets, pushed to origin. Gate: v50-harita-seti.test.js
  7/7 pass; full suite 5459 pass / 227 fail (all 227 pre-existing, unrelated to mapset).

- 2026-12-27 — Added docs/DEPLOYMENT-OPTIONS.md: extensive pros/cons comparison of
  Cloudflare Tunnel (already in place), Docker Compose + VPS + Caddy (recommended),
  Docker on a VPS (audax/pugnax-style), systemd + Node + Caddy, Fly.io, PaaS-on-VPS,
  managed PaaS, serverless, Kubernetes, and home server. Nomos is stateful (local disk
  data), single-process, Socket.io-based — serverless, managed PaaS with ephemeral disk,
  and horizontal scaling are poor fits. Commit 3e831c8 on main, pushed to origin/main.

- 2026-12-27 — Added orthogonal unit tests for shared/era.js:
  test/diger/ancient-era.test.js — 13 tests, 0 fail. Covers isEra/normalizeEra/eraOf,
  storedYearToBcYear/bcYearToStoredYear bounds (1-2400), EN/TR BC parse/display, and
  era-aware game-date formatting/day addition. Sanderson-style: one logical assertion
  per test, no external services, no shared state. Commit 196be56 on main, pushed to
  origin/main. Gate: 13/13 pass.

- 2026-12-27 — Prepared docs/env-variables branch for a documentation PR (to be opened
  manually on GitHub): root .env.example, docs/ENVIRONMENT.md, README env-vars section,
  .gitignore negation so .env.example is tracked. Bilingual Turkish/English. Covers all
  env vars (NOMOS_SETUP_KEY required; NOMOS_PUBLIC_URL, NOMOS_DATA_DIR, NOMOS_WAR_HEAP_MB,
  NOMOS_IDLE_UNLOAD_MIN, NOMOS_CSP, NOMOS_NO_LAN, TRUST_PROXY, etc. optional). Commit
  d1ed63e on docs/env-variables, force-pushed to origin. npm test not run per subagent
  instructions; defaults cross-checked against source code.

# Update rule: append one entry here whenever you make a change AND the user confirms it works.
# Record: date, what changed, gate passed (npm test / manual demo), confirmed by user.
# Commit first using conventional-commits format (see project_manifest.yml commits section), e.g.
#   feat(ancient): add BC date parse/display helpers
# Then bump last_updated in project_manifest.yml and refresh affected sections.
