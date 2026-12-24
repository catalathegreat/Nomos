# Task 7 — States, economy and politics

**Status:** planning draft — no runtime code changes yet  
**Branch:** `ancient-mode-07-states-economy-politics`  
**Base:** `ancient-mode`  
**Depends on:** tasks 2–3 (era switch and BC dates)  
**Source:** Nomos ancient Mediterranean mode task list, section 7

## Purpose

Give ancient committees state types, economic fields, currencies, events and
political labels that fit the era, without exposing modern terms or values.

## Checklist

- [ ] Disable World Bank data and modern ready-made country types. Add ancient types
      (great power, kingdom, city-state or league, tribal confederation) with sizes
      suited to them.
- [ ] In ancient mode show only fields that make sense: population, treasury, income
      and spending, debt, grain and agriculture, mining, trade, ports, roads, water,
      order and stability, corruption. Hide energy, rail, communications, drug
      trafficking and modern health figures. Keep field keys so old files still load.
- [ ] Make sure hidden fields have no effect in `shared/econ-link.js`.
- [ ] Add a small ancient currency list (denarius, Attic drachma, Ptolemaic drachma,
      Seleucid tetradrachm, Carthaginian shekel) with X-prefixed codes that do not
      clash with real ones. `shared/fx.js` assumes a USD base, so make the base
      depend on era.
- [ ] Replace modern shocks such as oil with harvest failure, grain fleet loss,
      piracy, plague, slave revolt, mercenary mutiny and omen or succession crisis.
- [ ] Politics labels: parties become factions, cabinet becomes magistrates or
      court. Elections apply only where the owner marks a state as holding them.

## Done when

A state can be set up and advanced 12 months without any modern term or value
appearing.

## Owner approval required

- Starting currency rates and the FX base for ancient mode.
- Annual event weights/rates.
- Which states hold elections.
