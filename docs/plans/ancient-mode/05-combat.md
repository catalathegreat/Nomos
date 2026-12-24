# Task 5 — Ancient combat rules

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-05-combat`  
**Base:** `ancient-mode`  
**Depends on:** task 4 ancient unit categories  
**Source:** Nomos ancient Mediterranean mode task list, section 5

## Purpose

Add era-specific combat behaviour for ancient armies and fleets without changing
modern combat values or breaking existing combat tests.

## Checklist

- [ ] Read `shared/combat.js`, `combat-factors.js`, `combat-real.js`,
      `combat-tables.js`, `strike.js`, `advance.js` and `landing.js` before editing.
- [ ] Add era-specific constants instead of changing modern ones. Cap advance
      distance per battle at about 30 km (modern is 300 km).
- [ ] Disable air attack, air superiority, interception, kamikaze, jamming, radar
      hunting and aircraft carriers. Limit stand-off strikes to siege engines at
      their short range.
- [ ] Verify naval units can fight under the chosen fire mode, and sea still blocks
      land units from fighting each other.
- [ ] Terrain: rough ground penalises phalanx, chariots and heavy cavalry; hills
      favour defenders.
- [ ] Elephants: shock bonus against cavalry and on first contact, with a chance to
      panic when losses or skirmisher fire are high.
- [ ] Fortifications: field camp and city walls replace trench and defence network.
      Keep existing siege, supply cut and surrender rules; make walled cities hard
      to storm.
- [ ] Rename ammunition to supplies and repair to refit; keep wounded recovery.
- [ ] Winter sailing: warn about or penalise sea movement from November to March as
      an optional setting.

## Done when

Seeded tests show sensible results for legion against phalanx on flat and rough
ground, cavalry against skirmishers, elephants against cavalry, a siege, and a
fleet action. Existing tests remain unchanged and passing.

## Assumptions to confirm

- Optional winter-sailing rule and its size.
- All combat values are game values and will be reported as guesses.
