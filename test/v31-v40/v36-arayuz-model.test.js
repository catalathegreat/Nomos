// Nomos: kurgusal Model BM kriz haritasi. SPEC-v36 6.1-6.5 arayuzunun saf yardimcilari (public/js/gov-model.js): kisaltmali tutar,
// sekme esleme, alan gruplari, derece dokumu, harita rozeti modeli, etkileyenler listesi ve bildirim farki. DOM yok (yalniz i18n
// cozumu icin ortak sahne yuklenir). Rakamlar komitenin kendi senaryosudur. Zararsiz egitim yazilimi testi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';

const M = await import('../../public/js/gov-model.js');
const { GOV_FIELDS } = await import('../../shared/gov.js');
const { EFFECT_FIELDS } = await import('../../shared/effects.js');

test('6.4: kisaltmali tutar ("12 Mn", "1,5 Mr", "300 B"), binlik ayiricili yazim; yuzde alaninda kisaltma yok', () => {
  assert.equal(M.parseAmountText('12 Mn'), 12e6);
  assert.equal(M.parseAmountText('1,5 Mr'), 1.5e9);
  assert.equal(M.parseAmountText('300 B'), 3e5);
  assert.equal(M.parseAmountText('2tn'), 2e12);
  assert.equal(M.parseAmountText('1.200.000'), 1200000);
  assert.equal(M.parseAmountText('-250 B'), -250000);
  assert.equal(M.parseAmountText('12 Xy'), null, 'bilinmeyen kisaltma');
  assert.equal(M.parseAmountText('abc'), null);
  // Ingilizce tablo: B milyar, K bin (ayni harf iki dilde farkli)
  assert.equal(M.parseAmountText('1.5B', { lang: 'en', thousands: ',' }), 1.5e9);
  assert.equal(M.parseAmountText('300K', { lang: 'en', thousands: ',' }), 3e5);
  assert.equal(M.parseAmountText('12M', { lang: 'en', thousands: ',' }), 12e6);
  assert.equal(M.groupedText(190000000), '190.000.000');
  assert.equal(M.parseNumber(M.groupedText(1234567.5)), 1234567.5, 'yazim ve okuma ayni dilde doner');
  assert.equal(M.parseFieldValue('money', '900 Mn'), 9e8);
  assert.equal(M.parseFieldValue('count', '120 B'), 120000);
  assert.equal(M.parseFieldValue('percent', '12,5'), 12.5);
  assert.equal(M.parseFieldValue('percent', '12 Mn'), '12 Mn', 'yuzde alaninda kisaltma okunmaz, metin kalir');
  assert.equal(M.parseFieldValue('money', ''), undefined);
  assert.equal(M.fieldInputText('money', 2500000), '2.500.000');
  assert.equal(M.fieldInputText('percent', 12.5), '12,5');
});

test('6.4: alti sekme, TAB_ALIAS eski anahtarlari yeni sekmeye ve alt bolume yonlendirir; salt okunur sekmeler', () => {
  assert.deepEqual(M.TABS.map((x) => x.key), ['summary', 'econ', 'welfare', 'politics', 'events', 'settings']);
  // SPEC-v37 3.2: 'summary' ilk ekran "Durum"dur (sekme seridinde degil)
  assert.deepEqual(M.TABS.map((x) => x.label), ['Durum', 'Ekonomi ve kasa', 'Toplum', 'Siyaset', 'Olaylar', 'Ayarlar']);
  for (const [old, tab] of [['treasury', 'econ'], ['health', 'welfare'], ['relations', 'politics'], ['regions', 'politics'], ['cabinet', 'politics'],
    ['parties', 'politics'], ['security', 'politics'], ['visibility', 'settings']]) {
    assert.deepEqual(M.resolveTab(old), { tab, part: old }, old);
  }
  assert.deepEqual(M.resolveTab('econ'), { tab: 'econ', part: '' });
  assert.equal(M.resolveTab('yok'), null);
  assert.equal(M.PARTS.parties.label, 'Siyasi partiler');
  // rakip: ekonomisi gizli kart ve rakami gelmeyen herkese acik tesis Ekonomi sekmesini acmaz (s33 dumani bunu bekler)
  assert.deepEqual(M.readOnlyTabs({ welfare: { stability: 'high' } }, [{ id: 'x', numbers: false }]), ['summary', 'welfare']);
  assert.deepEqual(M.readOnlyTabs({ welfare: { stability: 'high' } }, [{ id: 'x', numbers: true }]), ['summary', 'econ', 'welfare'], 'delegasyon rakami gorur');
  assert.deepEqual(M.readOnlyTabs({ health: { epidemicRisk: 'low' }, cabinet: [{ role: 'B', name: 'K' }], events: [{ text: 'o' }] }), ['summary', 'welfare', 'politics', 'events']);
  assert.deepEqual(M.readOnlyTabs({ baseIncome: 5 }), ['summary', 'econ']);
  assert.deepEqual(M.readOnlyTabs(null), ['summary']);
});

test('6.4: Toplum alan gruplari butun alanlari tam bir kez kapsar; dolu sayisi', () => {
  for (const sec of ['welfare', 'health', 'people']) {
    const keys = M.FIELD_GROUPS.filter((g) => g.section === sec).flatMap((g) => g.keys);
    assert.deepEqual([...keys].sort(), GOV_FIELDS[sec].map((f) => f.key).sort(), sec);
  }
  assert.equal(M.FIELD_GROUPS[0].keys[0], 'stability', 'istikrar ilk grubun basinda');
  const infra = M.FIELD_GROUPS.find((g) => g.key === 'infra');
  assert.deepEqual(M.groupFill(infra, { rail: 'low', water: 'high', mining: 'low' }), { filled: 2, total: 7 });
});

test('6.3, 6.4: derece dokumu "Yüksek (taban Orta, +1)", "şu an" notu, taban yokken bekleyen etki; etki metni', () => {
  const row = { base: 'moderate', value: 'high', sum: 1, applied: true, parts: [{ id: 'a', amount: 1, factor: 1 }], other: 0 };
  assert.equal(M.levelDetail('high', row), 'Yüksek (taban Orta, +1)');
  assert.equal(M.levelDetail('moderate', { ...row, value: 'moderate', sum: 0.5 }), 'Orta (taban Orta, +0,5)', 'hasarli: yarim basamak yazilir');
  assert.equal(M.levelDetail('high', null), 'Yüksek', 'dokum gelmeyen izleyici: yalniz deger');
  assert.equal(M.levelDetail(undefined, { applied: false, reason: 'noBase', parts: [{}, {}], other: 0 }), 'Taban girilmedi, 2 etki bekliyor');
  assert.equal(M.levelNowNote(row), 'şu an Yüksek (+1)');
  assert.equal(M.levelNowNote({ ...row, sum: 0 }), '');
  assert.equal(M.effectText({ section: 'welfare', key: 'stability', amount: 1 }), 'Genel istikrar +1');
  assert.equal(M.effectText({ section: 'welfare', key: 'stability', amount: -1 }, 0.5), 'Genel istikrar -0,5');
  assert.match(M.effectText({ section: 'econ', key: 'gdp', amount: 2500000 }, 1, 'Pula'), /^GSYİH \+2,5\sMn Pula$/);
  assert.equal(M.effectText({ section: 'econ', key: 'inflation', amount: -2 }), 'Enflasyon -2 puan');
  assert.equal(M.conditionNote('damaged'), 'Hasarlı: gelir ve etkiler yarıda.');
  assert.equal(M.conditionLabel('destroyed'), 'Yok edildi');
  assert.equal(M.CONDITION_FACTOR('planned'), 0);
  assert.ok([...EFFECT_FIELDS.keys()].every((id) => { const [s, k] = id.split('.'); return !M.effectFieldLabel(s, k).includes('.'); }), 'her hedefin adi var');
});

test('6.2: rozet modeli: masada economy, delegasyonda rakamli economyView; rakipte yok; yon ve kosul; ipucu yaziyla', () => {
  const mine = { id: 'm', type: 'marker', status: 'active', economy: { kind: 'mine', owner: 'BWA', income: 3000, upkeep: 400 } };
  let m = M.ecoBadgeModel(mine);
  assert.deepEqual([m.money, m.stab, m.other, m.condition, m.nominal], ['up', null, false, 'ok', 2600]);
  const uni = { id: 'u', type: 'marker', status: 'damaged', economy: { kind: 'institution', owner: 'BWA', upkeep: 300, effects: [{ section: 'welfare', key: 'stability', amount: 1 }, { section: 'welfare', key: 'education', amount: 1 }] } };
  m = M.ecoBadgeModel(uni);
  assert.deepEqual([m.money, m.stab, m.other, m.condition], ['down', 'up', true, 'damaged'], 'kurum: gider ama istikrar artirir');
  assert.equal(M.ecoTipText(m, { name: 'Botsvana', currency: 'Pula' }), 'Botsvana · ayda -300 Pula · Genel istikrar +1 · Eğitim +1 · Hasarlı: yarısı');
  const riot = { id: 'r', type: 'marker', status: 'destroyed', economy: { kind: 'unrest', owner: 'BWA', effects: [{ section: 'welfare', key: 'stability', amount: -1 }] } };
  m = M.ecoBadgeModel(riot);
  assert.deepEqual([m.money, m.stab, m.condition], [null, 'down', 'destroyed'], 'yon nominal, kosul ayri');
  const bare = { id: 'b', type: 'marker', economy: { kind: 'custom' } };
  assert.equal(M.ecoBadgeModel(bare).money, 'flat', 'rakamsiz tesis: yalniz sikke');
  assert.match(M.ecoTipText(M.ecoBadgeModel(bare), { name: 'X' }), /rakam girilmedi/);
  // delegasyon: economyView rakam tasir; rakip: yalniz tur, sahip, durum -> rozet yok
  assert.ok(M.ecoBadgeModel({ type: 'marker', economyView: { kind: 'mine', owner: 'BWA', income: 10 } }));
  assert.ok(M.ecoBadgeModel({ type: 'marker', economyView: { kind: 'unrest', owner: 'BWA', effects: [{ section: 'welfare', key: 'stability', amount: -1 }] } }));
  assert.equal(M.ecoBadgeModel({ type: 'marker', economyView: { kind: 'mine', owner: 'BWA', state: 'damaged' } }), null, 'rakip');
  assert.equal(M.ecoBadgeModel({ type: 'circle', economy: { kind: 'mine' } }), null);
  assert.equal(M.ecoBadgeModel({ type: 'marker', economy: { kind: 'bilinmeyen' } }), null);
});

const state = (items, govs = {}) => ({ items, govs, layers: [] });
const W = (key, amount) => ({ section: 'welfare', key, amount });

test('6.3: etkileyenler: etkililer once (istikrar etkisi parasi olandan once), etkisizler sonda; kisa etki metni kosula gore ayarli, net ile', () => {
  const items = [
    { id: 'd', type: 'marker', title: 'Santral', status: 'destroyed', icon: { key: 'zm:power_plant' }, economy: { kind: 'power', owner: 'BWA', income: 5, effects: [W('energyProduction', 1)] } },
    { id: 'u', type: 'marker', title: 'Üniversite', status: 'damaged', icon: { key: 'zm:government' }, economy: { kind: 'institution', owner: 'BWA', upkeep: 300, effects: [W('stability', 1)] } },
    { id: 'm', type: 'marker', title: 'Maden', icon: { key: 'zm:mine_site' }, economy: { kind: 'mine', owner: 'BWA', income: 3000 } },
    { id: 'z', type: 'marker', title: 'Başka', economy: { kind: 'mine', owner: 'ZAF', income: 1 } },
  ];
  const rows = M.influencers(state(items), 'BWA', { desk: true });
  assert.deepEqual(rows.map((r) => [r.id, r.condition]), [['u', 'damaged'], ['m', 'ok'], ['d', 'destroyed']]);
  assert.equal(rows[1].glyph, 'zm:mine_site');
  assert.equal(M.influenceText(rows[1], 'Pula'), 'ayda +3.000 Pula');
  assert.equal(M.influenceText(rows[0], 'Pula'), 'Genel istikrar +0,5 · ayda -300 Pula', 'hasarli: ikon paneli ve tabloyla ayni ayarli deger');
  assert.equal(rows[2].factor, 0);
  assert.equal(M.influenceText(rows[2], 'Pula'), 'Enerji üretimi +1', 'etkisiz: nominal (durum yongasi etkisiz oldugunu soyler)');
});

test('6.5: bildirim farki: durum degisince istikrar ve aylik net; Kriz Masasi rakam yazimini bildirmez, delegasyon bildirir; ozet', () => {
  const card = { currency: 'Pula', welfare: { stability: 'moderate', education: 'low' }, baseIncome: 0 };
  const uni = (status, upkeep = 300) => ({ id: 'u', type: 'marker', title: 'Gaborone Üniversitesi', status, economy: { kind: 'institution', owner: 'BWA', upkeep, effects: [W('stability', 1)] } });
  const before = M.ecoSnapshot(state([uni('active')], { BWA: card }), { desk: true });
  assert.equal(before.get('BWA').levels['welfare.stability'], 'high', 'etkin deger');
  const after = M.ecoSnapshot(state([uni('damaged')], { BWA: card }), { desk: true });
  const d = M.ecoDiff(before, after, { onlyCauses: true });
  assert.deepEqual(d, [{ owner: 'BWA', itemId: 'u', cause: 'damaged', title: 'Gaborone Üniversitesi', changes: [{ field: 'welfare.stability', from: 'high', to: 'moderate' }] }]);
  assert.equal(M.ecoNotifyText(d, { nameOf: () => 'Botsvana' }), 'Gaborone Üniversitesi hasar aldı: Botsvana istikrarı Yüksek → Orta');
  // silinince geri doner; aylik net de degisir
  const gone = M.ecoSnapshot(state([], { BWA: card }), { desk: true });
  const d2 = M.ecoDiff(before, gone, { onlyCauses: true });
  assert.equal(d2[0].cause, 'removed');
  assert.deepEqual(d2[0].changes.map((c) => c.field), ['welfare.stability', 'monthly'], 'istikrar once, aylik net sonda');
  assert.match(M.ecoNotifyText(d2, { nameOf: () => 'Botsvana', currencyOf: () => 'Pula' }), /^Gaborone Üniversitesi kaldırıldı: Botsvana istikrarı Yüksek → Orta, Botsvana aylık neti -300 Pula → 0 Pula$/);
  // Kriz Masasi yalniz gideri degistirdi: bildirim yok; delegasyon gorunumunde (onlyCauses: false) var
  const fig = M.ecoSnapshot(state([uni('active', 900)], { BWA: card }), { desk: true });
  assert.deepEqual(M.ecoDiff(before, fig, { onlyCauses: true }), []);
  assert.equal(M.ecoDiff(before, fig, { onlyCauses: false })[0].changes[0].field, 'monthly');
  // delegasyon disi kart (updatedAt yok) goruntuye girmez
  assert.equal(M.ecoSnapshot(state([], { BWA: card }), { desk: false }).size, 0);
  assert.equal(M.ecoSnapshot(state([], { BWA: { ...card, updatedAt: 1 } }), { desk: false }).size, 1);
  // birden cok ulke: tek ozet
  const many = [{ owner: 'A', changes: [{ field: 'welfare.stability', from: 'high', to: 'low' }] }, { owner: 'B', changes: [{ field: 'welfare.stability', from: 'low', to: 'moderate' }] }];
  assert.equal(M.ecoNotifyText(many), '2 ülkede etki değişti: A istikrarı Yüksek → Düşük; B istikrarı Düşük → Orta');
  assert.equal(M.ecoNotifyText([]), '');
});
