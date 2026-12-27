// SPEC-v16 bolum 5 (kol C): kriz ekibinde "kim duzenliyor", saf cekirdek (shared/presence.js). Kurgusal Model BM kriz
// haritasi ve masa oyunu; zararsiz kod. Burada sinananlar: sabitler, cleanPresenceIds (U-16 kimlik kurali, 50 tavani,
// uzun dizi reddedilmez), presenceByItem (kendi yankisi, ayni hesabin oteki sekmesi, Kriz Masasi olmayan ve silinmis
// profil, silinmis oge), yonga ve not satiri metinleri iki dilde (K-18 "tarafindan da" kalibi, coklu secim, kendi
// oteki sekmen, uc addan fazlasi), adlar duz metin kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const P = await import('../../shared/presence.js');
const I18N = await import('../../shared/i18n.js');

function inLang(lang, fn) {
  const prev = I18N.getLang();
  I18N.setLang(lang, { reload: false });
  try { return fn(); } finally { I18N.setLang(prev, { reload: false }); }
}

test('sabitler', () => {
  assert.equal(P.PRESENCE_IDS_MAX, 50);
  assert.equal(P.PRESENCE_ID_MAX_LEN, 64);
  assert.equal(P.PRESENCE_WINDOW_MS, 5000);
  assert.equal(P.PRESENCE_RATE_MAX, 10);
  assert.equal(P.PRESENCE_SEND_DEBOUNCE_MS, 250);
  assert.equal(P.PRESENCE_RATE_KEY, 'presenceRate');
  assert.ok(!['clock', 'rejects'].includes(P.PRESENCE_RATE_KEY));
});

test('cleanPresenceIds: dize, en cok 64 karakter, var olan; tekrarsiz; ilk 50; dizi olmayan bos', () => {
  const have = new Set(['a_1', 'a_2', 'a_3', 'x'.repeat(64), 'x'.repeat(65)]);
  assert.deepEqual(P.cleanPresenceIds(['a_2', 'a_2', 'a_1', 7, null, {}, ['a_3'], '', 'yok', 'x'.repeat(65), 'x'.repeat(64)], have),
    ['a_2', 'a_1', 'x'.repeat(64)]);
  assert.deepEqual(P.cleanPresenceIds(['a_1', 'a_9'], (id) => id === 'a_9'), ['a_9'], 'islev de kabul edilir');
  for (const bad of [null, undefined, 'a_1', 5, { ids: ['a_1'] }]) assert.deepEqual(P.cleanPresenceIds(bad, have), []);
  assert.deepEqual(P.cleanPresenceIds(['a_1'], null), [], 'varlik bilgisi yoksa hicbiri');
  const many = new Set(Array.from({ length: 300 }, (_, i) => `i_${i}`));
  const raw = [...many];
  const got = P.cleanPresenceIds(raw, many);
  assert.equal(got.length, 50);
  assert.deepEqual(got, raw.slice(0, 50));
  // 250 elemanli dizide ilk 50 GECERLI kimlik (gecersizler araya karisinca)
  const mixed = [];
  for (let i = 0; i < 250; i++) mixed.push(i % 2 ? `i_${i}` : `bozuk_${i}`);
  const g2 = P.cleanPresenceIds(mixed, many);
  assert.equal(g2.length, 50);
  assert.equal(g2[49], 'i_99');
  assert.deepEqual(P.cleanPresenceIds(raw, many, 3), ['i_0', 'i_1', 'i_2']);
});

test('sameIds', () => {
  assert.equal(P.sameIds([], []), true);
  assert.equal(P.sameIds(['a'], ['a']), true);
  assert.equal(P.sameIds(['a', 'b'], ['b', 'a']), false);
  assert.equal(P.sameIds(null, []), false);
});

test('presenceByItem: kendi yankisi atlanir; ayni hesabin oteki sekmesi self; Kriz Masasi olmayan ve silinmis oge atlanir', () => {
  const entries = [
    { key: 'k_me', profileId: 'p_me', ids: ['i1'] },
    { key: 'k_tab2', profileId: 'p_me', ids: ['i1', 'i2'] },
    { key: 'k_ali', profileId: 'p_ali', ids: ['i1', 'i_gone'] },
    { key: 'k_del', profileId: 'p_del', ids: ['i1'] },
    { key: 'k_bos', profileId: 'p_ali', ids: [] },
    null, { profileId: 'p_ali', ids: ['i1'] },
  ];
  const by = P.presenceByItem(entries, {
    myKey: 'k_me', meId: 'p_me', showProfile: (pid) => pid !== 'p_del', exists: (id) => id !== 'i_gone',
  });
  assert.deepEqual([...by.keys()].sort(), ['i1', 'i2']);
  assert.deepEqual(by.get('i1'), [{ key: 'k_tab2', profileId: 'p_me', self: true }, { key: 'k_ali', profileId: 'p_ali', self: false }]);
  assert.deepEqual(by.get('i2'), [{ key: 'k_tab2', profileId: 'p_me', self: true }]);
});

test('yonga metni: tek kisi, kendi oteki sekmen, birden cok kisi; TR ve EN', () => {
  const nameOf = (pid) => ({ p_ali: 'Ali', p_ayse: 'Ayşe' }[pid] || '?');
  const ali = { key: 'k1', profileId: 'p_ali', self: false };
  const ayse = { key: 'k2', profileId: 'p_ayse', self: false };
  const me = { key: 'k3', profileId: 'p_me', self: true };
  const ali2 = { key: 'k4', profileId: 'p_ali', self: false };
  inLang('tr', () => {
    assert.equal(P.presenceChipText([ali], nameOf), 'Ali düzenliyor');
    assert.equal(P.presenceChipText([ali, ali2], nameOf), 'Ali düzenliyor', 'ayni kisinin iki sekmesi tek kisi');
    assert.equal(P.presenceChipText([me], nameOf), 'Siz (başka sekme)');
    assert.equal(P.presenceChipText([ali, ayse], nameOf), '2 kişi düzenliyor');
    assert.equal(P.presenceChipText([ali, me], nameOf), '2 kişi düzenliyor', 'oteki sekmen de sayilir');
    assert.equal(P.presenceChipText([], nameOf), '');
  });
  inLang('en', () => {
    assert.equal(P.presenceChipText([ali], nameOf), 'Ali is editing');
    assert.equal(P.presenceChipText([me], nameOf), 'You (another tab)');
    assert.equal(P.presenceChipText([ali, ayse, me], nameOf), '3 people are editing');
  });
});

test('not satiri: K-18 "tarafindan da" kalibi; coklu secim; kendi oteki sekmen; uc addan fazlasi; TR ve EN', () => {
  const names = { p1: 'Murat', p2: 'Ayşe', p3: 'Can', p4: 'Deniz', p5: 'Ece' };
  const nameOf = (pid) => names[pid];
  const by = (map) => new Map(Object.entries(map));
  const w = (pid, self = false) => ({ key: `k_${pid}${self ? 's' : ''}`, profileId: pid, self });
  inLang('tr', () => {
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('p1')] }), nameOf), 'Bu öğe Murat tarafından da düzenleniyor; son kaydeden geçerli olur.');
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('p1'), w('p2')] }), nameOf), 'Bu öğe Murat ve Ayşe tarafından da düzenleniyor; son kaydeden geçerli olur.');
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('p1'), w('p2'), w('p3'), w('p4'), w('p5')] }), nameOf),
      'Bu öğe Murat, Ayşe, Can ve 2 kişi daha tarafından da düzenleniyor; son kaydeden geçerli olur.');
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('pme', true)] }), nameOf), 'Bu öğe başka bir sekmenizde de açık; son kaydeden geçerli olur.');
    assert.equal(P.presenceNoteText(['i1', 'i2'], by({ i2: [w('p2')] }), nameOf),
      'Seçili öğelerden bazıları Ayşe tarafından da düzenleniyor; son kaydeden geçerli olur.');
    assert.equal(P.presenceNoteText(['i1', 'i2'], by({ i1: [w('p2')], i2: [w('p2'), w('p1')] }), nameOf),
      'Seçili öğelerden bazıları Ayşe ve Murat tarafından da düzenleniyor; son kaydeden geçerli olur.', 'ad tekrarlanmaz');
    assert.equal(P.presenceNoteText(['i1', 'i2'], by({ i1: [w('pme', true)] }), nameOf),
      'Seçili öğelerden bazıları başka bir sekmenizde de açık; son kaydeden geçerli olur.');
    assert.equal(P.presenceNoteText(['i3'], by({ i1: [w('p1')] }), nameOf), '', 'benim secimim baskasinda degil');
    assert.equal(P.presenceNoteText([], by({ i1: [w('p1')] }), nameOf), '');
  });
  inLang('en', () => {
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('p1')] }), nameOf), 'Murat is also editing this item; the last save wins.');
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('p1'), w('p2')] }), nameOf), 'Murat and Ayşe are also editing this item; the last save wins.');
    assert.equal(P.presenceNoteText(['i1', 'i2'], by({ i2: [w('p2')] }), nameOf), 'Some of the selected items are also being edited by Ayşe; the last save wins.');
    assert.equal(P.presenceNoteText(['i1'], by({ i1: [w('pme', true)] }), nameOf), 'This item is also open in another of your tabs; the last save wins.');
  });
});

test('ad kullanici icerigidir: metin yardimcilari adi oldugu gibi birakir (cagiran textContent ile yazar); yer tutucu ikinci kez islenmez', () => {
  const nameOf = () => '<b>{n}</b>';
  inLang('tr', () => {
    assert.equal(P.presenceChipText([{ key: 'k', profileId: 'p', self: false }], nameOf), '<b>{n}</b> düzenliyor');
    assert.equal(P.presenceNoteText(['i'], new Map([['i', [{ key: 'k', profileId: 'p', self: false }]]]), nameOf),
      'Bu öğe <b>{n}</b> tarafından da düzenleniyor; son kaydeden geçerli olur.');
  });
});

test('metinlerde uzun tire yok', () => {
  const src = Object.values(P).filter((v) => typeof v === 'function').map((f) => f.toString()).join('\n');
  assert.equal(/—/.test(src), false);
});
