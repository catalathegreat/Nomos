# Task 1 — Audit before changing code

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-01-audit`  
**Base:** `ancient-mode`  
**Depends on:** nothing  
**Source:** Nomos ancient Mediterranean mode task list, section 1

## Purpose

Audit the existing modern-only assumptions before adding the ancient-era switch. The
result is a concrete change list covering every unit-category literal, three-letter
country code, modern-country lookup and game-date path, so later tasks know exactly
what must change, what must be hidden or left alone.

## Checklist

- [ ] Search `shared/`, `server/` and `public/js/` for unit category keys used as
      literals (`tank`, `infantry`, `fighter`, `sam`, `carrier`, and so on).
- [ ] Search for three-letter country codes and anything keyed by modern country.
- [ ] Search for every place that parses, compares or prints a game date.
- [ ] Write the findings to `docs/ANCIENT-MODE.md`: file, assumption, planned
      action (change, hide or leave).

## Done when

Every hit is listed and classified as **change**, **hide** or **leave**.

## Notes

This task is audit-only. It must not alter runtime behaviour or existing tests.
