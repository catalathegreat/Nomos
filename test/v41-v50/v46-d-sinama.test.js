// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar soyut oyun puanidir. SPEC-v46 D kolunun bagimsiz
// sinamasinda bulunan hatalar (docs/denetim/v46-2026-12-18/kol-d-sinama.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setWorld, modalRoot, net } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { setLang } from '../../shared/i18n.js';
import { createFanout } from '../../server/fanout.js';
import { emptyChanged } from '../../server/ops.js';
import { normalizeSettings } from '../../server/ops-helpers.js';
import { simulateBattle } from '../../shared/combat.js';
import { UNIT_CATEGORIES, defaultScores } from '../../shared/units.js';
import { NEW_SESSION_BALANCE } from '../../shared/schema.js';

test('Y10: karma kuvvette de bolmek sonucu degistirmez (ucaklarin ikon sayisi dusman ucaklarini ustune cekmez)', () => {
  const unitTypes = UNIT_CATEGORIES.map((c) => ({ id: c.key, name: c.key, category: c.key, multiplier: 1, scores: defaultScores(c.key) }));
  const side = (p, rows, n, lat) => Array.from({ length: n }, (_, i) => ({
    itemId: p + i, title: p + i, factionId: p, lat, lng: 30, lines: Object.entries(rows).map(([typeId, count]) => ({ typeId, count: count / n })),
  }));
  const planes = (a) => {
    const SEEDS = 24;
    let lost = 0;
    for (let s = 1; s <= SEEDS; s++) {
      const r = simulateBattle({
        sides: [{ key: 'A', posture: 'attack', units: a }, { key: 'B', posture: 'defend', units: side('b', { fighter: 60, infantry: 4000 }, 1, 40.045) }],
        unitTypes, factions: [], terrain: {}, rounds: 6, seed: s * 977, balance: { ...NEW_SESSION_BALANCE },
      });
      lost += r.sides[0].units.flatMap((u) => u.lines).filter((l) => l.typeId === 'fighter').reduce((n, l) => n + l.lost, 0) / SEEDS;
    }
    return lost;
  };
  const one = planes(side('a', { fighter: 60, infantry: 4000 }, 1, 40));
  const ten = planes(side('a', { fighter: 60, infantry: 4000 }, 10, 40));
  const apart = planes([...side('a', { fighter: 60 }, 10, 40), ...side('c', { infantry: 4000 }, 1, 40)]);
  assert.ok(Math.abs(one - ten) < 4 && Math.abs(one - apart) < 4, `60 ucaktan kayip: tek ikon ${one.toFixed(1)}, on karma ikon ${ten.toFixed(1)}, on ucak ikonu ${apart.toFixed(1)}`);
});

test('yayin: islemi yapan, geriden geliyor olsa da kendi sonucunu yanitla birlikte alir', () => {
  const got = [];
  const s = { id: 's', rev: 1 };
  const live = () => new Map(['m', 'd1', 'd2'].map((id) => [id, { id }]));
  const f = createFanout({
    send: (_s, p, before, after, res) => got.push(`${p.id} ${before.n}>${after.n} ${[...res.changed.items].join('')}`),
    index: (st) => ({ n: st.rev }), liveProfiles: live, sessionOf: () => s, first: (p, res) => p.id === 'm' || res.log.by === p.id, sliceMs: -1, later: () => {},
  });
  const op = (by, item) => { const before = { rev: s.rev }; s.rev++; got.length = 0; f.publish(s, before, { broad: false, log: { by }, changed: { ...emptyChanged(), items: new Set([item]) } }); };
  op('m', 'a');
  assert.deepEqual(got, ['m 1>2 a'], 'delegeler sirada');
  op('d2', 'b');
  assert.deepEqual(got, ['m 2>3 b', 'd2 1>3 ab'], 'bekledigi islemlerle birlikte, tek seferde');
  assert.equal(f.waiting('s'), 1);
});

test('Katman ekle penceresi hazir adi yazar; degismeden eklenen ad iki dilde kaydedilir, elle yazilan ad oldugu gibi', async () => {
  const LP = await import('../../public/js/panels/layers.js');
  for (const [lang, typed, want] of [['tr', null, ['Katman 1', 'Layer 1']], ['en', null, ['Katman 1', 'Layer 1']], ['tr', 'Cephe', ['Cephe', '']]]) {
    setLang(lang, { reload: false });
    setWorld();
    net.answer = (kind, d) => (kind === 'layer:create' ? { layer: { id: 'l_yeni', ...d.layer } } : {});
    const done = LP.addLayerDialog();
    const input = modalRoot.querySelector('input');
    assert.equal(input.value, lang === 'tr' ? 'Katman 1' : 'Layer 1');
    if (typed) input.value = typed;
    fire(modalRoot.querySelectorAll('button').find((b) => /primary/.test(b.className)), 'click');
    await done;
    const { layer } = net.sent.find((x) => x.kind === 'layer:create');
    assert.deepEqual([layer.name, layer.nameEn], want, lang);
  }
  setLang('tr', { reload: false });
});

test('oturum ayarinda nesne uyesi adi (toString) ayar sayilmaz: geri al kaydi dusmez', () => {
  assert.equal(Object.hasOwn(normalizeSettings({ toString: 1, constructor: 'x' }), 'toString'), false);
  assert.equal(normalizeSettings({ ozel: 1 }).ozel, 1);
});

test('SA-17: birkac birim kaldiysa rapor "tamamını yitirdi" demez', () => {
  const unitTypes = UNIT_CATEGORIES.map((c) => ({ id: c.key, name: c.key, category: c.key, multiplier: 1, scores: defaultScores(c.key) }));
  const unit = (id, lng, rows) => ({ itemId: id, title: id, factionId: id, lat: 39.2, lng, lines: rows });
  const texts = new Set();
  for (let count = 18000; count <= 30000; count += 1000) {
    const r = simulateBattle({
      sides: [{ key: 'A', posture: 'attack', units: [unit('a', 34.6, [{ typeId: 'infantry', count }])] }, { key: 'B', posture: 'defend', units: [unit('b', 34.61, [{ typeId: 'infantry', count: 4000 }, { typeId: 'tank', count: 300 }])] }],
      unitTypes, factions: [], terrain: {}, rounds: 4, seed: 3, balance: { ...NEW_SESSION_BALANCE },
    });
    const left = r.sides[1].units[0].lines[0].after;
    const gone = (r.reasons || []).find((x) => x.key === 'gone:B');
    if (!gone) continue;
    assert.equal(/gücünün tamamını/.test(gone.tr), left === 0, `${left} kaldi: ${gone.tr}`);
    assert.equal(/lost all of/.test(gone.en), left === 0, gone.en);
    texts.add(/neredeyse/.test(gone.tr) ? 'neredeyse' : left === 0 ? 'hepsi' : 'oran');
  }
  assert.ok(texts.has('neredeyse') && texts.has('hepsi'), [...texts].join());
});
