# Task 3 — BC dates

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-03-bc-dates`  
**Base:** `ancient-mode`  
**Depends on:** task 2 era setting  
**Source:** Nomos ancient Mediterranean mode task list, section 3

## Purpose

Let ancient committees work with BC dates while keeping the stored `YYYY-MM-DD`
format and modern behaviour unchanged. Stored years remain in the modern-compatible
1–9999 range; conversion happens only at parse/display boundaries.

## Checklist

- [ ] Keep the stored format. In ancient mode store `stored year = 2401 − BC year`
      (218 BC = `2183`, 200 BC = `2201`, 101 BC = `2300`, 100 BC = `2301`).
- [ ] Convert only when parsing and displaying: input accepts a BC year; output reads
      `15/03/200 BC` in English and `15/03/MÖ 200` in Turkish. Cover the date chip,
      native date picker (replace it in ancient mode), reports, chronicle, agenda,
      trend charts, agreements and notifications.
- [ ] Make years count down on screen as time advances: 31 December 200 BC plus one
      day is 1 January 199 BC.
- [ ] Disable real data by era, not by date. `oldDate` in `public/js/gov-real-ui.js`
      compares against `'2015'`, so a stored ancient year would otherwise pass as
      modern.
- [ ] Never apply the offset to real clock timestamps (backups, save times).

## Done when

Tests cover parsing, display, ordering, month and year rollover, and no screen or
export shows a stored year.

## Assumptions to confirm

- Start date 200 BC unless the owner chooses another visible date.
- Turkish and English both kept.
