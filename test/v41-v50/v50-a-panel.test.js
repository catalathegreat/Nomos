// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol A: taraf kartinin ve bildirimin sayilari (ulke, il, cizim; TR, EN).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byId, store, W, world, op, apply } from '../yardimcilar/taraf-dom.mjs';

const i18n = await import('../../shared/i18n.js');
const profiles = await import('../../public/js/panels/profiles.js');
const del = await import('../../public/js/panels/party-delete.js');
const { partyStyle } = await import('../../shared/party.js');
const { PLAIN_STYLE } = await import('../../shared/party-paint.js');

const tick = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const panel = () => byId('panel-profiles');
const field = (key) => panel().querySelector(`[data-field="${key}"]`);
const en = (fn) => { const was = i18n.getLang(); i18n.setLang('en', { reload: false }); try { return fn(); } finally { i18n.setLang(was, { reload: false }); } };

test('sayilar iki dilde; sifir yazilmaz, tekil dogru', () => {
  assert.equal(del.wornText({ countries: 2, provinces: 3, shapes: 5 }), '2 ülke, 3 il, 5 çizim');
  assert.equal(en(() => del.wornText({ countries: 1, provinces: 1, shapes: 1 })), '1 country, 1 province, 1 drawing');
  assert.equal(en(() => del.wornText({ shapes: 4 })), '4 drawings');
  assert.equal(del.wornText({}), '');
});

test('kart boyanacaklari yazar, cizim ve il yamasinda tazelenir; bildirim sunucunun sayisini yazar', async () => {
  world();
  const blue = '#2563eb';
  const p = op('party:create', { name: 'Kuzey', color: blue, account: { username: 'kuzey', password: 'Deneme-1234' }, faction: {} });
  const layer = op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  const arrow = () => ({ item: { type: 'arrow', layerId: layer, geometry: { type: 'LineString', coordinates: [[35, 33], [36, 34]] }, style: partyStyle(blue) } });
  const land = (code) => ({ code, patch: { style: { ...PLAIN_STYLE, color: blue, fillOpacity: 0.4 } } });
  op('item:create', arrow());
  profiles.init();
  store.emit('change', { full: true });
  await tick(40);
  field(`plk.${p.faction.id}`).click();
  await tick(40);
  assert.equal(field('party.worn').textContent, 'Bu tarafın renginde duranlar da boyanır: 1 çizim.');
  const live = async (kind, payload, sent) => { apply({ kind, ...payload }); store.raw.items = W.s.items; store.raw.countries = W.s.countries; store.emit('change', { full: false, items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] }, ...sent }); await tick(40); };
  await live('item:create', arrow(), { items: { upsert: ['x'], remove: [] } });
  assert.match(field('party.worn').textContent, /: 2 çizim\.$/);
  await live('country:update', land('TUR-2289'), { countries: { upsert: ['TUR-2289'], remove: [] } });
  await live('country:update', land('SYR'), { countries: { upsert: ['SYR'], remove: [] } });
  assert.match(field('party.worn').textContent, /: 1 ülke, 1 il, 2 çizim\.$/);
  await del.recolorParty({ army: true, factionId: p.faction.id, id: p.faction.id, name: 'Kuzey', nameEn: 'Kuzey', color: blue }, '#14b8a6');
  await tick(20);
  assert.match(byId('toast-root').textContent, /Kuzey: Turkuaz · 1 ülke, 1 il, 2 çizim boyandı/);
  assert.equal(W.s.countries.SYR.style.color, '#14b8a6');
});
