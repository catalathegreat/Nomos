# Task 2 — Era setting and map data

**Status:** planning draft — implementation blocked on owner-supplied geography/city files  
**Branch:** `ancient-mode-02-era-map-data`  
**Base:** `ancient-mode`  
**Depends on:** task 1 audit  
**Source:** Nomos ancient Mediterranean mode task list, section 2

## Purpose

Introduce the opt-in `settings.era = 'ancient'` switch and load the owner's ancient
Mediterranean world without changing committees where `era` is absent. Modern
committees must behave and save exactly as before.

## Checklist

- [ ] Normalise `settings.era` in `shared/schema.js`. Set it when a committee is
      created; do not allow switching once the map has content. Carry it through
      templates, project files, save points and backups. Delegates must receive it.
- [ ] Add `shared/era.js` as the single source for era-dependent choices (data files,
      unit categories, currencies, events, visible features).
- [ ] Load the owner's polity file in ancient mode. Required feature shape, matching
      `public/data/countries-50m.geojson`: `id`, and properties `code`, `iso`,
      `name`, `nameTr`, `nameLong`, `continent`, `mapcolor`; Polygon or MultiPolygon.
- [ ] Give polities three-letter codes starting with `X` (`XRO` Rome, `XCA`
      Carthage, `XSE` Seleucids). Real ISO codes collide with modern tables.
- [ ] Gate every ISO-keyed table (common names, neighbours, currency defaults, real
      country data) so ancient mode never reads it.
- [ ] Keep land and sea separate from political borders so unclaimed or tribal land
      does not become sea. Use the modern coastline as a land mask, or an ancient
      land mask if the owner supplies one.
- [ ] Regenerate neighbour and province-share data into new files with
      `tools/komsular.mjs` and `tools/il-payi.mjs`. Provinces are optional; hide
      province controls when none are supplied.
- [ ] Load a separate `places-ancient.json` for labels, urban cover and civilian
      losses, with the same fields as `public/data/places.json` (`name, lat, lng,
      scalerank, pop, capital, country, nameTr`).
- [ ] Allow only base maps without modern roads, borders or place names (plain
      relief and offline plain maps), checking each for modern labels.

## Owner inputs required

- Ancient polity GeoJSON matching the schema above.
- Ancient cities file `places-ancient.json`.
- Optional ancient land mask and province files.

Do not search for, download or generate GeoJSON. Stop and ask if a required file
is missing or off-schema.

## Done when

A new ancient committee opens with only ancient polities and cities, and unclaimed
land still counts as land.
