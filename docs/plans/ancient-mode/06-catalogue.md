# Task 6 — Ready-made ancient unit catalogue

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-06-catalogue`  
**Base:** `ancient-mode`  
**Depends on:** task 4 ancient unit categories  
**Source:** Nomos ancient Mediterranean mode task list, section 6

## Purpose

Provide a ready-made ancient unit roster that crisis staff can place without
building every unit by hand, using the existing catalogue record shape and the new
ancient categories.

## Checklist

- [ ] Create `public/data/katalog-ancient.json` with about 40–60 entries using the
      existing record shape; extend `tools/katalog_uret.mjs` or add a sibling script.
- [ ] Cover Rome (velites, hastati and principes, triarii before about 107 BC;
      cohort legionaries after), Carthage, Numidia, Antigonid Macedon, the
      Seleucids, the Ptolemies, Pergamon, Rhodes, the Greek leagues, Pontus, Gauls
      and Iberians, Balearic slingers and Cretan archers.
- [ ] Replace the modern west/east bloc filter with culture groups, and handle
      service years through the BC display conversion.
- [ ] Mark every uncertain date or attribution for the owner to check.

## Done when

The catalogue loads in ancient mode with the same record contract as the modern
catalogue, and every uncertain date or attribution is flagged for review.

## Owner review required

Historical dates, unit names, service periods and attributions must be checked by
the owner before the catalogue is treated as final.
