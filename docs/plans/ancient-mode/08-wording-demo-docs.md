# Task 8 — Wording, demo and documentation

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-08-wording-demo-docs`  
**Base:** `ancient-mode`  
**Depends on:** tasks 1–7  
**Source:** Nomos ancient Mediterranean mode task list, section 8 and final acceptance

## Purpose

Finish the ancient-mode experience: remove modern wording from ancient screens,
add a playable 200 BC demo, document the mode, and run the final acceptance checks.

## Checklist

- [ ] Sweep ancient-mode screens in both languages for modern words: tank, radar,
      aircraft, ammunition, GDP, UN, newspaper, KML layer defaults. Rename or hide
      them.
- [ ] Bulletin sources become envoy, herald, merchant rumour and intercepted letter.
- [ ] Intelligence scanning becomes scouting, based on scout and ship sight ranges.
- [ ] Add a demo seed for the Second Macedonian War (200 BC): Rome, Macedon,
      Pergamon and Rhodes, with visibility that differs between sides.
- [ ] Add a short ancient-mode section to the README and finish
      `docs/ANCIENT-MODE.md` with data formats and game values.

## Final acceptance

- [ ] All earlier tests pass, and a committee without `era` saves byte for byte as
      before.
- [ ] New tests cover era setting, dates, categories, combat cases and data loading.
- [ ] A delegate connected to the demo never receives hidden ancient units, states
      or reports.
- [ ] Manual run works: create committee, add parties, place units, move, fight,
      besiege, advance a year, save and restore.
- [ ] Report what was not done, which values are guesses, and any test that could
      not be run.

## Notes

Keep all UI text bilingual through the existing Turkish/English helper. Do not
weaken server-side visibility filtering (`shared/visibility.js`).
