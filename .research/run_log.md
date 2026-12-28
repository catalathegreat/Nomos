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

- 2026-12-28 — docs/env-variables branch (subagent deliverable, commit d1ed63e) was opened
  as PR #11 on GitHub and merged into main (merge commit ca88672): root .env.example,
  docs/ENVIRONMENT.md, README env-vars section, .gitignore negation so .env.example is
  tracked. Bilingual Turkish/English. Covers all env vars (NOMOS_SETUP_KEY required;
  NOMOS_PUBLIC_URL, NOMOS_DATA_DIR, NOMOS_WAR_HEAP_MB, NOMOS_IDLE_UNLOAD_MIN, NOMOS_CSP,
  NOMOS_NO_LAN, TRUST_PROXY, etc. optional). defaults cross-checked against source code.

- 2026-12-28 — Clarified in docs/DEPLOYMENT-OPTIONS.md that Cloudflare Tunnel (starter
  script + cloudflared, temporary trycloudflare.com URL) is preserved alongside Docker
  Compose + Caddy (permanent domain, HTTPS, persistent volume). They are complementary:
  tunnel for demos/ad-hoc, Docker for production 7/24; NOMOS_NO_TUNNEL disables the tunnel
  and TRUST_PROXY=1 is required behind either proxy. Commit ab6b4ba on main, pushed.

- 2026-12-28 — Added urgency-aware auto-update status endpoint:
  GET /api/update/status (setup-key protected) returns { active, loaded, unloaded, buildId }
  where active=true when committees are loaded in memory. Used by the cron-based
  auto-update script on audax to defer updates while a committee is running.
  Release urgency convention: tag prefix urgent- = update immediately, defer- =
  wait for idle (safe default); release body NOMOS_UPDATE: immediate|can-wait overrides.
  Include 5 focused unit tests (test/diger/update-status.test.js), 5/5 pass.
  Commit 33a4343 on main, pushed to origin/main.

- 2026-12-28 — Deployed urgency-aware auto-update on audax:
  update-check.sh installed at /opt/nomos/tools/update-check.sh, crontab set to run
  every 15 minutes. Script checks GitHub releases, parses urgency from tag/body,
  queries /api/update/status before deferred updates. Verified: script runs and
  reports \"No GitHub releases found — nothing to update\" (no releases yet).
  Endpoint verified live: setup-key authorized returns active status; unauthorized
  returns bilingual 403. Nothing committed (host-specific script on audax only).

- 2026-12-28 — Added ancient Carthage vs Rome (200-100 BC) troop icons and stats, Nomos-branded:
  public/js/icons.js (+10 land icons: legionary, hoplite/phalanx, numidian_cavalry, heavy cavalry,
  archer, slinger, javelin/peltast, war elephant, ballista, catapult; +quinquereme in zm-sea, HORSE/RIDER/MAN
  helpers; existing icons untouched), shared/units.js (+8 unit categories with era-appropriate stats,
  ICON_UNIT_CATEGORY + COUNT_KIND mappings), shared/upkeep-cost.js (+8 upkeep rows; preserves UPKEEP keys ===
  UNIT_CATEGORIES keys), public/data/katalog.json (+Rome RM / Carthage KH origins, +8 catalog records).
  Gate: npm test 5425 pass / 263 fail — all 263 failures pre-existing/environmental (missing SPEC-v46.md doc,
  missing test fixture files), none introduced by this change; v42 katalog-mapping tests now pass.
  Commit cd41d17 on main.

# Update rule: append one entry here whenever you make a change AND the user confirms it works.
# Record: date, what changed, gate passed (npm test / manual demo), confirmed by user.
# Commit first using conventional-commits format (see project_manifest.yml commits section), e.g.
#   feat(ancient): add BC date parse/display helpers
# Then bump last_updated in project_manifest.yml and refresh affected sections.
