# Task 4 — Ancient unit categories

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-04-unit-categories`  
**Base:** `ancient-mode`  
**Depends on:** tasks 2–3 (era switch and dates)  
**Source:** Nomos ancient Mediterranean mode task list, section 4

## Purpose

Add a second, era-selected unit category system for the ancient Mediterranean.
Modern category arrays and their order stay untouched because existing test
generators depend on them.

## Category groups

- **Foot:** heavy infantry (legion), pike phalanx, medium spearmen, light
  skirmishers, warband, elite guard. Phalanx is strong from the front and weak in
  rough ground.
- **Missile:** archers, slingers. Short range, weak against armour.
- **Mounted:** light cavalry, shock cavalry, cataphracts, war elephants, scythed
  chariots. Elephants and chariots can disorder their own side.
- **Siege:** stone and bolt throwers, siege engineers and towers. Slow; matter
  against walls.
- **Command and supply:** general and staff, baggage train. Reuse existing command
  and support fire modes.
- **Scouting:** scouts and lookouts. Sensor fire mode, range about 20 km.
- **Sea:** light galley (lembos), trireme, quinquereme, heavier polyremes,
  transport. Ramming and boarding.

## Checklist

- [ ] Define the ancient category list in `shared/units.js`, selected by era, with
      the same object shape; leave the modern array order untouched.
- [ ] Starting ranges: melee 1 km, missiles 1 km, siege engines 1 km, naval combat
      2 km.
- [ ] Define target priorities, attributes and weights for each category. Exclude
      air, air-defence, radar, electronic warfare, submarine and carrier categories
      from ancient mode.
- [ ] Map icons to categories and add simple original SVG icons for new ones.
- [ ] Replace per-category tables elsewhere: unit counts to choose from, daily pace
      in `shared/agenda.js`, crews in `shared/crew.js`, upkeep in
      `shared/upkeep-cost.js`, unit names, casualty and prisoner rules.
- [ ] Starting daily pace in km: heavy infantry 20, light troops 25, cavalry 40,
      elephants 20, siege train 10, galleys 90, transports 80.

## Done when

Every ancient category can be created, placed, split, merged and fought, and no
modern category appears in any picker.

## Notes

Scores, ranges and movement rates are game values, not historical measurements.
Confirm rates with the owner before treating them as final.
