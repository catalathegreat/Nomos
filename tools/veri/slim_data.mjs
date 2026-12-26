// Natural Earth verisini uygulamanin ihtiyac duydugu alanlara indirger.
// Kullanim: node tools/slim_data.mjs  (raw/ klasorundeki indirilmis dosyalardan)
//   raw/ne_50m_admin_0_countries.geojson
//   raw/ne_10m_populated_places.geojson  (tam surum: NAME_TR / NAME_EN tasir)
import fs from 'node:fs';
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const round = (c) => Array.isArray(c[0]) ? c.map(round) : [Math.round(c[0]*1e4)/1e4, Math.round(c[1]*1e4)/1e4];
const ctry = read('raw/ne_50m_admin_0_countries.geojson');
const out = { type:'FeatureCollection', features: ctry.features.map((f)=>{
  const p=f.properties; const code=p.ADM0_A3;
  return { type:'Feature', id: code, properties:{ code, iso: p.ISO_A3, name: p.NAME, nameTr: p.NAME_TR||p.NAME, nameLong:p.NAME_LONG, continent:p.CONTINENT, mapcolor: p.MAPCOLOR7 }, geometry:{ type:f.geometry.type, coordinates: round(f.geometry.coordinates) } };
})};
const ids = new Set(); out.features.forEach(f=>{ if(ids.has(f.id)) throw new Error('dup '+f.id); ids.add(f.id); });
fs.writeFileSync('public/data/countries-50m.geojson', JSON.stringify(out));
const pl = read('raw/ne_10m_populated_places.geojson');
const r4 = (v) => Math.round(v*1e4)/1e4;
const places = pl.features.map(f=>{const p=f.properties; const en=p.NAME_EN||p.NAME; const tr=p.NAME_TR||en;
  return [en, r4(f.geometry.coordinates[1]), r4(f.geometry.coordinates[0]), p.SCALERANK, p.POP_MAX|0, p.ADM0CAP?1:0, p.ADM0_A3, tr===en?'':tr];});
fs.writeFileSync('public/data/places.json', JSON.stringify({fields:['name','lat','lng','scalerank','pop','capital','country','nameTr'], rows:places}));
console.log('countries', out.features.length, 'places', places.length, 'with distinct TR', places.filter(r=>r[7]).length);
console.log(places.filter(r=>/^(Beirut|Damascus|Moscow|Istanbul|Athens|Algiers|Paris)$/.test(r[0])).map(r=>r[0]+'='+(r[7]||'(ayni)')).join(', '));
