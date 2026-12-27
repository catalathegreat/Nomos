// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. v37 inceleme duzeltmeleri (sunucu):
//   D7  toplu "Tarafsız" yalniz eski tarafin rengini izleyen ikonu griye boyar; elle verilmis ozel renk kalir (tek ikon yolu gibi)
//   D8  sablon eski komitenin egilim (prev) bilgisini tasimaz
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { scrubTemplate, TEMPLATE_RESET_GOV_FIELDS } from '../../server/template.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = () => ({ type: 'Point', coordinates: [25, -22] });

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Duzeltme', admin });
  const act = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload });
  const pub = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Mavi Ordu', color: '#2563eb' } }).data.faction;
  const mk = (icon) => act('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Ikon', factionId: fa.id, icon } }).data.item;
  return { s, act, fa, mk };
}

test('D7: toplu Tarafsiz: tarafin rengindeki ikon griye doner, ozel renkli ikon rengini korur', () => {
  const { s, act, mk } = scene();
  const follows = mk({ key: 'zm:infantry', color: '#2563eb' });
  const custom = mk({ key: 'zm:infantry', color: '#16a34a', pattern: 'stripe', color2: '#ffffff' });
  act('items:bulkUpdate', { ids: [follows.id, custom.id], patch: { factionId: '' } });
  const f = s.items.find((x) => x.id === follows.id);
  const c = s.items.find((x) => x.id === custom.id);
  assert.equal('factionId' in f, false);
  assert.equal('factionId' in c, false);
  assert.equal(f.icon.color, '#64748b', 'tarafin rengini izleyen ikon notr gri');
  assert.equal(c.icon.color, '#16a34a', 'elle verilmis renk kalir');
  assert.equal(c.icon.pattern, 'stripe');
});

test('D8: sablon karttaki egilimi (prev) siler; oteki senaryo alanlari kalir', () => {
  assert.ok(TEMPLATE_RESET_GOV_FIELDS.includes('prev'));
  const { s, act } = scene();
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'moderate' } } });
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'low' } } });
  assert.equal(s.govs.BWA.prev['welfare.stability'], 'moderate', 'on kosul: egilim yazildi');
  const out = scrubTemplate(JSON.parse(JSON.stringify(s)));
  const g = (out.govs || (out.session && out.session.govs) || {}).BWA;
  assert.ok(g, 'kart sablona gecer');
  assert.equal(g.welfare.stability, 'low');
  assert.equal('prev' in g, false, 'egilim tasinmaz');
});
