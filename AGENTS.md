# Agent context

This repo keeps its orientation memory in `.research/`. Load those files first instead of re-reading the whole repo:

- `.research/project_manifest.yml` — app layout, entrypoints, key modules, conventions, commit standard
- `.research/experiment_matrix.yml` — branch/task status and gates
- `.research/data_dictionary.yml` — datasets and schemas
- `.research/run_log.md` — append-only change log (update after user confirms a change works)
- `.research/decisions.md` — architecture decisions (empty until one is made)
- `.research/open_questions.md` — unresolved items to ask the owner about

Commit standard: conventional commits (see `commits:` in the manifest; reference https://gist.github.com/qoomon/5dfcdf8eec66a051ecd85625518cfd13).

Update rule: make a change → get user confirmation it works → commit conventionally → append a `run_log.md` entry → bump `last_updated` in the manifest → refresh affected sections.

Do not delete `.research/`; it is the project's compact context for future agents.
