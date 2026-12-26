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

# Update rule: append one entry here whenever you make a change AND the user confirms it works.
# Record: date, what changed, gate passed (npm test / manual demo), confirmed by user.
# Commit first using conventional-commits format (see project_manifest.yml commits section), e.g.
#   feat(ancient): add BC date parse/display helpers
# Then bump last_updated in project_manifest.yml and refresh affected sections.
