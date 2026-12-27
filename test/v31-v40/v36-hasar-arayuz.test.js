// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v36 4 istemci: birliksiz tesis uzaktan vurusun hedefi
// (sag tik, secimden vurus), catisma kipinde neden, rapor penceresinin "Tesis hasarı" satirlari, denge paneli. Sahte DOM:
// v18-panel-sahte-dom.js. Catisma soyut oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve(s, c, n) { return s.startsWith('/shared/') ? n(new URL('.' + s, ROOT).href, c) : n(s, c); } });
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const { body } = installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.getSelection = () => ({ isCollapsed: true });
for (const id of ['map-wrap', 'map', 'modal-root', 'screen-app', 'toolbar', 'status-measure']) { const n = new FakeEl('div'); n.id = id; body.append(n); }
globalThis.L = { DomEvent: { stopPropagation() {} }, latLng: (a, b) => ({ lat: a, lng: b }) };

const { store } = await import('../../public/js/store.js');
const B = await import('../../public/js/battle.js');
const AT = await import('../../public/js/attack.js');
const { setLang } = await import('../../shared/i18n.js');
const inLang = (lang, fn) => { setLang(lang, { reload: false }); try { return fn(); } finally { setLang('tr', { reload: false }); } };

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const at = (x) => ({ type: 'Point', coordinates: [x, 33] });
const unit = (id, f, x, extra = {}) => ({ id, type: 'marker', layerId: 'l1', title: id.toUpperCase(), factionId: f, geometry: at(x), forces: [{ typeId: 'inf', count: 100 }], ...extra });
const plant = (id, x, extra = {}) => ({ id, type: 'marker', layerId: 'l1', title: `Tesis ${id}`, geometry: at(x), economy: { kind: 'refinery', owner: 'state_aaaaaaaa' }, ...extra });
function fresh(balance = undefined) {
  store.reset();
  store.setState({
    session: { id: 's_v36', rev: 1, name: 'Deneme' }, me: ADMIN, profiles: [ADMIN], groups: [],
    layers: [{ id: 'l1', name: 'Açık', order: 0, visibility: { mode: 'public' } }],
    factions: [{ id: 'f_n', name: 'Kuzey', color: '#334455' }, { id: 'f_s', name: 'Güney', color: '#556677' }],
    relations: { 'f_n|f_s': 'hostile' },
    unitTypes: [{ id: 'inf', name: 'Piyade', category: 'infantry' }, { id: 'how', name: 'Obüs', category: 'artillery', rangeKm: 30 }],
    items: [
      unit('top', 'f_n', 35, { forces: [{ typeId: 'how', count: 20 }] }),
      unit('g1', 'f_s', 35.1),
      plant('raf', 35.05),
      plant('uzak', 37),
      plant('yikik', 35.04, { status: 'destroyed' }),
      plant('liman', 35.06, { factionId: 'f_s', forces: [{ typeId: 'inf', count: 50 }] }),
      { id: 'state_aaaaaaaa', type: 'polygon', layerId: 'l1', title: 'Botsvana', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
    ],
    countries: {}, palette: [], battles: [],
    ...(balance ? { balance } : {}),
  });
  store.connected = true;
}

test('hedef kurali: birliksiz tesis vurulabilir, catismaya girmez; garnizonlu tesis savasan ikon; yok edilmis ve denge 0 iken degil', () => {
  fresh();
  const it = (id) => store.rawItem(id);
  assert.equal(B.isStructureTarget(it('raf')), true);
  assert.equal(B.canFight(it('raf')), false);
  assert.equal(B.canBeStruck(it('raf')), true);
  assert.equal(B.canBeStruck(it('yikik')), false);
  assert.equal(B.isStructureTarget(it('liman')), false, 'tarafi ve birligi olan tesis bugunku gibi');
  assert.equal(B.canBeStruck(it('liman')), true);
  assert.equal(B.isStructureTarget(it('g1')), false);
  assert.deepEqual(B.strikersInRange('raf'), ['top'], 'tarafi olmayan tesise her tarafin topcusu');
  assert.deepEqual(B.strikersInRange('uzak'), [], 'menzil disi');
  assert.equal(B.facilityOwnerText(it('raf')), 'Botsvana', 'bagli oldugu ulke (devlet ogesi)');
  assert.equal(B.facilityOwnerText(plant('x', 0, { economy: { kind: 'mine' } })), 'Bağlı ülkesi yok');
  fresh({ facilityDamage: 0 });
  assert.equal(B.canBeStruck(store.rawItem('raf')), false, 'denge 0 kapatir');
});

test('sag tik: tesiste "Bu tesisi uzaktan vur…", catisma satiri nedeniyle kapali; secimle uzaktan vurus satiri; TR ve EN', () => {
  fresh();
  const rows = AT.attackRows('raf');
  assert.deepEqual(rows.map((r) => [r.label, !!r.disabled]), [
    ['Çatışma başlat… (Tesis çatışmaya girmez, uzaktan vurulabilir)', true],
    ['Bu tesisi uzaktan vur…', false],
  ]);
  assert.equal(rows[1].icon, 'strike');
  const en = inLang('en', () => AT.attackRows('raf').map((r) => r.label));
  assert.deepEqual(en, ['Start a battle… (A facility does not join a battle; it can be struck from afar)', 'Strike this facility…']);
  assert.equal(AT.attackRows('uzak')[1].label, 'Bu tesisi uzaktan vur… (Menzilde vurabilen birlik yok)');
  assert.equal(AT.attackRows('yikik')[1].disabled, true);
  store.selectMany(['top']);
  const sel = AT.attackRows('raf');
  assert.deepEqual(sel.map((r) => r.head || r.label), ['Uzaktan vur', 'Seçili 1 birlikle bu tesisi uzaktan vur', 'Öteki saldırı seçenekleri']);
  assert.equal(sel[1].disabled, false);
  assert.deepEqual(sel[2].sub.map((r) => r.label), ['Çatışma başlat… (Tesis çatışmaya girmez, uzaktan vurulabilir)', 'Bu tesisi uzaktan vur…']);
});

test('rapor penceresi: tesis satiri ad, tur, eklenen hasar ve uygulaninca durum; planlanan atlanir; uygulanmis rapor bugunku durum', () => {
  fresh();
  const report = { applied: false, sides: [{ units: [] }, { units: [] }] };
  const row = (extra = {}) => B.facilityRowText(report, { itemId: 'raf', damage: 45, lat: 33, lng: 35.05, ...extra });
  assert.deepEqual(row({ direct: true }), { name: 'Tesis raf', kind: 'Rafineri', damage: '+45 hasar puanı (doğrudan vuruş)', outcome: 'uygulanınca: Hasarlı' });
  assert.equal(row({ damage: 12 }).outcome, 'durumu değişmez (Çalışıyor)');
  assert.equal(row({ damage: 100 }).outcome, 'uygulanınca: Yok edildi');
  assert.equal(row().damage, '+45 hasar puanı (yan hasar)');
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('raf'), status: 'planned' }] } });
  assert.equal(row().outcome, 'uygulanmaz: planlanan ya da doğrulanmamış ikon');
  assert.equal(B.facilityRowText(report, { itemId: 'yok', damage: 40 }).outcome, 'uygulanmaz: tesis silinmiş');
  assert.equal(B.facilityRowText({ ...report, applied: true }, { itemId: 'yikik', damage: 40 }).outcome, 'Yok edildi');
  const en = inLang('en', () => B.facilityRowText(report, { itemId: 'uzak', damage: 30, direct: true }));
  assert.deepEqual(en, { name: 'Tesis uzak', kind: 'Refinery', damage: '+30 damage points (direct hit)', outcome: 'when applied: Damaged' });
});

test('kaynak: vurus penceresinde "Tesisler" grubu, rapor penceresinde "Tesis hasarı", denge panelinde ayar; iki dilli, em dash yok', () => {
  const battle = read('public/js/battle.js');
  assert.match(battle, /t\('Tesisler', 'Facilities'\)/);
  assert.match(battle, /t\('Tesis hasarı', 'Facility damage'\)/);
  assert.match(battle, /dataset: \{ field: 'battle\.facilities' \}/);
  assert.match(battle, /facilitiesBlock\(report\),/);
  assert.match(battle, /if \(targetId && canBeStruck\(store\.rawItem\(targetId\)\)\)/);
  const war = read('public/js/panels/war.js');
  assert.match(war, /\{ key: 'facilityDamage', tr: 'Tesislere savaş hasarı', en: 'War damage to facilities', step: 0\.05 \}/);
  assert.match(war, /keys: \['realWar', 'lossRate', 'civilian', 'civilianVolume', 'facilityDamage', 'economyImpact'\]/);
  assert.match(war, /facilityDamage: \(\) => t\('Tesislere savaş hasarı 1 iken/);
  for (const rel of ['public/js/battle.js', 'public/js/attack.js', 'public/js/panels/war.js', 'shared/facility-damage.js', 'server/ops-war.js', 'shared/combat.js']) {
    const lines = read(rel).split('\n').filter((l) => /SPEC-v36|Tesis|tesis|facilit/i.test(l));
    for (const l of lines) assert.equal(l.includes('—'), false, `${rel}: ${l}`);
  }
});

test('vurus penceresi: hedeften acilinca tesis secili, "Tesisler" grubunda sahip ulkeyle; menzildeki topcu vuranlarda', async () => {
  fresh();
  globalThis.CSS = globalThis.CSS || { escape: (x) => x };
  const pending = B.openStrikeDialog({ targetId: 'raf' });
  await new Promise((r) => setTimeout(r, 0));
  const root = document.getElementById('modal-root');
  const text = root.textContent;
  assert.match(text, /Tesisler/);
  assert.match(text, /Tesis raf/);
  assert.match(text, /Rafineri · Botsvana/);
  assert.equal(text.includes('Tesis yikik'), false, 'yok edilmis tesis listede yok');
  assert.equal(text.includes('Tesis liman'), true, 'garnizonlu tesis tarafinin grubunda');
  const radio = root.querySelector('[data-key="b:raf"]');
  assert.equal(radio && radio.checked, true, 'hedef secili geldi');
  const shooter = root.querySelector('[data-key="a:top"]');
  assert.equal(shooter && shooter.checked, true, 'menzildeki topcu secili');
  const cancel = [...root.querySelectorAll('button')].find((x) => x.textContent === 'Vazgeç');
  assert.ok(cancel, 'Vazgeç düğmesi');
  fire(cancel, 'click');
  assert.equal(await Promise.race([pending, new Promise((r) => setTimeout(() => r('acik'), 200))]), undefined, 'pencere kapandi');
});

// Duzeltme 1B-3: sunucu konumu rapordan farkli tesisi atlar; pencere "uygulanınca" demez
test('rapor penceresi: tasinmis tesis ve artik tesis olmayan ikon icin "uygulanmaz"; konumsuz eski satirda karsilastirma yok; TR ve EN', () => {
  fresh();
  const report = { applied: false, sides: [{ units: [] }, { units: [] }] };
  const row = { itemId: 'raf', damage: 45, lat: 33, lng: 35.05 };
  assert.equal(B.facilityRowText(report, row).outcome, 'uygulanınca: Hasarlı', 'on kosul: yerinde');
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('raf'), geometry: at(35.2) }] } });
  assert.equal(B.facilityRowText(report, row).outcome, 'uygulanmaz: tesis taşındı');
  assert.equal(inLang('en', () => B.facilityRowText(report, row).outcome), 'not applied: the facility was moved');
  assert.equal(B.facilityRowText(report, { itemId: 'raf', damage: 45 }).outcome, 'uygulanınca: Hasarlı', 'konumsuz satir');
  const { economy, ...plain } = store.rawItem('raf');
  assert.ok(economy);
  store.applyPatch({ items: { upsert: [{ ...plain, geometry: at(35.05) }] } });
  assert.equal(B.facilityRowText(report, row).outcome, 'uygulanmaz: ikon artık tesis değil');
  assert.equal(inLang('en', () => B.facilityRowText(report, row).outcome), 'not applied: the icon is no longer a facility');
});
