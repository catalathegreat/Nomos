// v24 taraf cekirdegi (shared/party.js). Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi.
// docs/tasarim-v24/taraf-tasarim.md 3.2, 3.3, 4.3, 10, 11, 15.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PARTY_TONES, RESERVED_MARKS, toneOf, inkOn, contrastRatio, hasVisibleText, initials, partyMarks, nextMark, partyCards, partyIndex,
  partyColorOf, nextColor, toUsername, freeUser, sameNameCard, matchSuggestions, bulkRows, bulkCreatePayload, allPairs, followsColor,
  recolorCounts, joinKind, joinCounts, groupOpens, intelItemsOf, openedTo, armyRows, visibilityRows, togglePartyVisibility, concealAlso,
  unlinkedSignIns,
} from '../../shared/party.js';
import { validUsername, normalizeHex, LIMITS } from '../../shared/schema.js';

const P = (id, o = {}) => ({ id, username: id.replace('p_', ''), displayName: id, displayNameEn: '', role: 'delegate', groupIds: [], canEdit: false, color: '#2563eb', ...o });
const F = (id, o = {}) => ({ id, name: id, color: '#f97316', description: '', order: 0, ...o });
const links = (...profiles) => ({ profiles, groups: [] });
const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };

test('modul saf: DOM, ag, rastgelelik ve saat yok; dosya LF', () => {
  const src = readFileSync(new URL('../../shared/party.js', import.meta.url), 'utf8');
  for (const bad of ['document', 'window.', 'fetch(', 'Math.random', 'Date.now', 'crypto', 'localStorage', 'getLang']) assert.equal(src.includes(bad), false, bad);
  assert.equal(src.includes('\r'), false);
  for (const ch of ['\u2014', '\u201c', '\u2019']) assert.equal(src.includes(ch), false);
});

// ---------------------------------------------------------------- tonlar

test('PARTY_TONES: 22 ton (SPEC-v38 Kisim 2), sira sabit, iki dilli ve tekil adlar, kirmizi, uyari ve notr gri tonu yok, rozet harfi en az 4,5', () => {
  assert.deepEqual(PARTY_TONES.map((x) => x.hex), ['#2563eb', '#facc15', '#14532d', '#14b8a6', '#312e81', '#f97316',
    '#e879f9', '#d6c7a1', '#155e75', '#4338ca', '#7c2d12', '#67e8f9', '#0891b2', '#d9f99d', '#059669', '#8b5a2b', '#9d174d',
    '#b8a07a', '#93c5fd', '#6b21a8', '#f9a8d4', '#a7f3d0']);
  for (const k of ['label', 'labelEn']) assert.equal(new Set(PARTY_TONES.map((x) => x[k])).size, 22, k);
  for (const x of PARTY_TONES) {
    assert.equal(normalizeHex(x.hex), x.hex);
    assert.ok(x.label && x.labelEn);
    assert.doesNotMatch(`${x.label} ${x.labelEn}`, /^(Kırmızı|Red)\b/);
    assert.ok(contrastRatio(x.hex, inkOn(x.hex)) >= 4.5, x.hex);
  }
  for (const bad of ['#dc2626', '#b45309', '#15803d']) assert.equal(toneOf(bad), null);
  assert.equal(toneOf('#2563EB').label, 'Mavi');
  // tonlarin disinda da (kullanicinin kendi rengi) harf her zaman okunur
  for (let i = 0; i < 4096; i++) {
    const hex = normalizeHex(`#${i.toString(16).padStart(3, '0')}`);
    assert.ok(contrastRatio(hex, inkOn(hex)) >= 4.5, hex);
  }
});

// ---------------------------------------------------------------- kart turetme tablosu

test('partyCards: 3.3 tablosunun her satiri', () => {
  const st = freeze({
    profiles: [
      P('p_admin1', { role: 'admin', displayName: 'Kriz Masası' }),
      P('p_kuzey1', { displayName: 'Kuzey', color: '#F97316' }),
      P('p_kuzey2', { displayName: 'İstihbarat', color: '#abc' }),
      P('p_basin1', { displayName: 'Basın', color: '#facc15' }),
      P('p_ajans1', { displayName: 'Ajans', role: 'observer' }),
      P('p_koalis', { displayName: 'Koalisyon' }),
      P('p_uye001', { displayName: 'Üye', groupIds: ['g_kabin1'] }),
    ],
    groups: [{ id: 'g_kabin1', name: 'Kabine A', nameEn: '', color: '#f59e0b' }],
    palette: [{ id: 'c_lej001', name: 'Kuzey', public: true, color: '#2563eb' }, { id: 'c_gizli1', name: 'x', public: false, color: '#111111' }],
    factions: [
      F('f_guney1', { name: 'Güney', order: 3, parties: links('p_koalis', 'p_silinmis1', 'p_admin1'), tagId: 'c_gizli1' }),
      F('f_kuzey1', { name: 'Kuzey', order: 1, parties: links('p_kuzey1', 'p_kuzey2', 'p_kuzey1'), tagId: 'c_lej001' }),
      F('f_milis1', { name: 'Milis', order: 2 }),
      F('f_ada001', { name: 'Ada', order: 4, parties: { profiles: [], groups: ['g_kabin1', 'g_yok001'] } }),
      F('f_bati01', { name: 'Batı', order: 5, parties: links('p_koalis') }),
      F('f_admin1', { name: 'Yalnız admin bağlı', order: 6, parties: links('p_admin1') }),
    ],
  });
  const cards = partyCards(st);
  assert.deepEqual(cards.map((c) => [c.name, c.status, c.accounts.map((a) => a.id)]), [
    ['Kuzey', 'signins', ['p_kuzey1', 'p_kuzey2']], // tek kart, butun girisleriyle (tekrarsiz)
    ['Milis', 'none', []], // hic bag yok
    ['Güney', 'signins', ['p_koalis']], // admin ve silinmis kimlik karta alinmaz
    ['Ada', 'group', []], // yalniz kabine
    ['Batı', 'shared', []], // girisi baska kartta tam
    ['Yalnız admin bağlı', 'none', []],
    ['Ajans', 'signins', ['p_ajans1']], // ordusuz, ad sirasi
    ['Basın', 'signins', ['p_basin1']],
    ['Üye', 'signins', ['p_uye001']],
  ]);
  const by = (n) => cards.find((c) => c.name === n);
  assert.deepEqual(by('Kuzey').accounts.map((a) => a.colorDiffers), [false, true], 'renkler normalizeHex ile karsilastirilir');
  assert.equal(by('Kuzey').legend, true);
  assert.equal(by('Güney').legend, false, 'gizli etikete bag lejant sayilmaz');
  assert.deepEqual(by('Güney').accounts[0].otherFactions, ['f_bati01']);
  assert.deepEqual(by('Batı').alsoSees, [{ id: 'p_koalis', name: 'Koalisyon', nameEn: 'Koalisyon', homeFactionId: 'f_guney1' }]);
  assert.deepEqual(by('Ada').groups.map((g) => g.name), ['Kabine A'], 'olmayan kabine dusuyor');
  assert.equal(by('Basın').army, false);
  assert.equal(by('Basın').profileId, 'p_basin1');
  assert.equal(cards.some((c) => c.accounts.some((a) => a.id === 'p_admin1')), false);
  assert.equal(new Set(cards.map((c) => c.id)).size, cards.length);
  // belirlenimci: profil sirasi karti ve harfi degistirmez
  assert.deepEqual(partyCards({ ...st, profiles: [...st.profiles].reverse() }).map((c) => [c.id, c.mark]), cards.map((c) => [c.id, c.mark]));
});

test('partyCards: yarim haller ve bozuk girdi hata vermez; 201 girisli taraf; delegenin durumu (yalniz kendi profili)', () => {
  assert.deepEqual(partyCards({}), []);
  assert.deepEqual(partyCards(null), []);
  assert.deepEqual(partyCards({ factions: [null, 5], profiles: 'x', palette: {} }), []);
  const half = partyCards({ factions: [F('f_bir001', { parties: 'bozuk' }), F('f_iki002', { parties: { profiles: 'x' }, order: NaN })], profiles: [] });
  assert.deepEqual(half.map((c) => c.status), ['none', 'none']);
  const many = Array.from({ length: 201 }, (_, i) => P(`p_giris${String(i).padStart(3, '0')}`));
  const [c] = partyCards({ profiles: many, factions: [F('f_buyuk1', { parties: links(...many.map((p) => p.id)) })] });
  assert.equal(c.accounts.length, 201);
  const own = partyCards({ profiles: [P('p_kuzey1', { displayName: 'Kuzey Cumhuriyeti' })], groups: [] });
  assert.deepEqual(own.map((x) => [x.name, x.mark]), [['Kuzey Cumhuriyeti', 'KC']]);
});

test('partyCards: iki dilli ad yalniz Turkcesi ordu adiyla ayniyken korunur', () => {
  const st = (displayName) => ({ profiles: [P('p_kuzey1', { displayName, displayNameEn: 'Northern Republic' })], factions: [F('f_kuzey1', { name: 'Kuzey', parties: links('p_kuzey1') })] });
  assert.equal(partyCards(st('Kuzey'))[0].nameEn, 'Northern Republic');
  assert.equal(partyCards(st('Başka'))[0].nameEn, 'Kuzey');
  const solo = partyCards({ profiles: [P('p_yalniz', { displayName: '', displayNameEn: 'Press' })] })[0];
  assert.deepEqual([solo.name, solo.nameEn], ['Press', 'Press']);
});

test('partyColorOf: bagli oldugu en kucuk order ordunun rengi; yoksa kendi rengi; admin kendi rengi', () => {
  const st = { profiles: [P('p_a00001'), P('p_b00001', { color: '#ABC' }), P('p_masa01', { role: 'admin', color: '#dc2626' })],
    factions: [F('f_iki002', { order: 2, color: '#111111', parties: links('p_a00001') }), F('f_bir001', { order: 1, color: '#14b8a6', parties: links('p_a00001', 'p_masa01') })] };
  const ix = partyIndex(st);
  assert.equal(partyColorOf(st.profiles[0], st), '#14b8a6');
  assert.equal(partyColorOf(st.profiles[0], ix), '#14b8a6');
  assert.equal(partyColorOf(st.profiles[1], st), '#aabbcc');
  assert.equal(partyColorOf(st.profiles[2], st), '#dc2626');
  assert.equal(partyColorOf(null, st), '#64748b');
});

// ---------------------------------------------------------------- harfler

test('rozet harfleri: tasarimdaki ornekler, aksansiz karsilastirma, Kriz Masasi harfleri ayrilmis', () => {
  const run = (names, lang = 'tr') => [...partyMarks(names.map((n, i) => ({ id: `x${i}`, name: n, nameEn: n })), { lang }).values()];
  assert.deepEqual(run(['Iran', 'Iraq'], 'en'), ['IR', 'IQ']);
  assert.deepEqual(run(['Austria', 'Australia'], 'en'), ['AU', 'AA']);
  assert.deepEqual(run(['Irak', 'İran']), ['IR', 'İN']);
  assert.deepEqual(run(['Kızıl Cephe', 'Kuzey Cumhuriyeti']), ['KC', 'KU']);
  assert.deepEqual(run(['İsrail Ordusu']), ['İO']);
  assert.deepEqual(run(['istanbul'], 'en'), ['IS'], 'Turkce harf yoksa arayuz dilinin kurali');
  for (const lang of ['tr', 'en']) {
    const m = run(['Kuzey Makedonya', 'Costa Sur', 'Kriz Masası', 'Crisis Staff'], lang);
    for (const [r] of RESERVED_MARKS) assert.equal(m.includes(r), false, `${lang} ${r}`);
    assert.equal(new Set(m).size, 4);
  }
  assert.equal(initials(''), '?');
  assert.equal(new Set(run(['★', '★★', '...'])).size, 3, 'harfsiz adlar da ayrilir');
  assert.deepEqual(run(['中国']), ['中国']);
  // 300 ayni ad: hepsi benzersiz
  assert.equal(new Set(run(Array.from({ length: 300 }, () => 'Kuzey'))).size, 300);
  const cards = partyCards({ factions: [F('f_kuzey1', { name: 'Kuzey Cumhuriyeti' })] });
  assert.equal(nextMark('Kızıl Cephe', cards), 'KI');
  assert.equal(nextMark('Kızıl Deniz', cards, { extra: [['KD', 'Kara Deniz']] }), 'KI');
});

// ---------------------------------------------------------------- renk onerisi

test('nextColor: en az kullanilan ilk ton, belirlenimci; hesap, ordu ve lejant tek sayim', () => {
  assert.equal(nextColor({}), '#2563eb');
  const st = { profiles: [], factions: [], palette: [] };
  const seq = [];
  for (let i = 0; i < 22; i++) seq.push(nextColor(st, seq));
  assert.deepEqual(seq, PARTY_TONES.map((x) => x.hex));
  // tonlar bitince: en az kullanilan ve var olanlara en uzak ton (SPEC-v38 Kisim 2; ayrintisi v38-taraf-ton.test.js)
  assert.equal(PARTY_TONES.some((x) => x.hex === nextColor(st, seq)), true);
  // ordu ve girisi ayni renkte: bir kez sayilir
  const one = { profiles: [P('p_a00001', { color: '#2563EB' })], factions: [F('f_a00001', { color: '#2563eb', parties: links('p_a00001'), tagId: 'c_a00001' })],
    palette: [{ id: 'c_a00001', name: 'A', public: true, color: '#2563eb' }] };
  assert.equal(nextColor(one), '#facc15');
  assert.notEqual(nextColor(one, PARTY_TONES.slice(1).map((x) => x.hex)), '#64748b', 'hepsi birer kez: notr gri degil, bir ton');
  // karttan farkli renkteki giris ve serbest renk etiketi ayrica sayilir
  assert.equal(nextColor({ profiles: [P('p_a00001', { color: '#facc15' })], palette: [{ id: 'c_su0001', name: 'Su', public: true, color: '#14532d' }],
    factions: [F('f_a00001', { color: '#2563eb', parties: links('p_a00001') })] }), '#14b8a6');
});

// ---------------------------------------------------------------- kullanici adi

test('freeUser: dolu her ad gecerli bir oneri verir (aksan, latin disi, tek harf, cakisma, 24 ve 64 siniri)', () => {
  assert.equal(freeUser("Côte d'Ivoire"), 'cote_d_ivoire');
  assert.equal(freeUser('İstanbul IŞIK'), 'istanbul_isik');
  assert.equal(freeUser('Łódź'), 'lodz');
  assert.equal(freeUser('Østland'), 'ostland');
  assert.equal(freeUser('Kuzey Cumhuriyeti', ['KUZEY_cumhuriyeti']), 'kuzey_cumhuriyeti2');
  assert.equal(freeUser('Kuzey', [{ username: 'kuzey' }, { username: 'Kuzey2' }]), 'kuzey3');
  assert.equal(freeUser('中国'), 'taraf1');
  assert.equal(freeUser('中国', ['taraf1'], { lang: 'en' }), 'party1');
  assert.equal(freeUser('Россия', ['taraf1', 'taraf2']), 'taraf3');
  assert.equal(freeUser('A'), 'taraf_a');
  assert.equal(freeUser('A', [], { lang: 'en' }), 'party_a');
  assert.equal(freeUser('Çok Uzun Bir Komite Adı Burada Yazar'), 'cok_uzun_bir_komite_adi', 'sozcuk sinirinda');
  assert.equal(freeUser('a'.repeat(300)).length, 24);
  assert.equal(toUsername('  -- '), '');
  const taken = [];
  for (let i = 0; i < 1200; i++) taken.push(freeUser('a'.repeat(300), taken));
  assert.equal(new Set(taken).size, 1200);
  for (const name of ['x', '1', 'Ü', '½', '___', 'ß', `a_${'b'.repeat(60)}`, '\u200b', 'Ñandú Ö', 'A B', 'é'.repeat(80)]) {
    const u = freeUser(name, taken);
    assert.ok(validUsername(u) && u.length <= 64, `${name} -> ${u}`);
  }
});

test('hasVisibleText: bosluk, sifir genislikli ve gorunmez dolgu harfleri ad sayilmaz', () => {
  for (const bad of ['', '   ', '\u200b', '\u200b\u200d \u2060', '\u3164', '\u115f', '\u2800', '\ufeff', '\u00a0', null, undefined, 5, {}]) assert.equal(hasVisibleText(bad), false, JSON.stringify(bad));
  for (const ok of ['K', ' a ', '中', '★', '1', '\u200bK']) assert.equal(hasVisibleText(ok), true, ok);
});

test('sameNameCard: aksansiz ve buyuk kucuk harf ayirmadan', () => {
  const cards = partyCards({ factions: [F('f_guney1', { name: 'Güney  Birliği' })] });
  assert.equal(sameNameCard('guney birligi', cards).id, 'f_guney1');
  assert.equal(sameNameCard('Kuzey', cards), null);
  assert.equal(sameNameCard('  ', cards), null);
});

// ---------------------------------------------------------------- eslestirme

test('eslestirme onerisi: ayni ad, sonek, cift oneri yok; gozlemci, kabine uyesi ve yalniz kabineyle bagli ordu sayilmaz', () => {
  const st = {
    profiles: [P('p_guneyk', { displayName: 'Güney Komitesi' }), P('p_kuzey1', { displayName: 'Kuzey' }), P('p_kuzey2', { displayName: 'kuzey' }),
      P('p_gozlem', { displayName: 'Ada', role: 'observer' }), P('p_uye001', { displayName: 'Ada', groupIds: ['g_kabin1'] }), P('p_masa01', { displayName: 'Ada', role: 'admin' })],
    groups: [{ id: 'g_kabin1', name: 'Kabine A' }],
    factions: [F('f_guney1', { name: 'Güney Ordusu', order: 1 }), F('f_kuzeyo', { name: 'Kuzey Ordusu', order: 2 }), F('f_kuzey1', { name: 'Kuzey', order: 3 }),
      F('f_ada001', { name: 'Ada', order: 4, parties: { profiles: [], groups: ['g_kabin1'] } }), F('f_bos001', { name: 'Ada', order: 5 })],
    items: [{ id: 'i_1', factionId: 'f_guney1' }, { id: 'i_2', factionId: 'f_guney1' }],
  };
  const m = matchSuggestions(freeze(st));
  assert.equal(m.show, true);
  assert.deepEqual(m.signIns.map((x) => x.id).sort(), ['p_guneyk', 'p_kuzey1', 'p_kuzey2']);
  assert.equal(m.armies, 4);
  assert.deepEqual(m.rows.map((r) => [r.factionId, r.reason, r.icons]), [
    ['f_guney1', 'similar', 2],
    ['f_kuzeyo', 'similar', 0],
    ['f_kuzey1', 'same', 0], // ayni ad, benzer addan once eslesir
    ['f_bos001', '', 0],
  ]);
  assert.equal(m.rows[0].profileId, 'p_guneyk');
  assert.equal(m.rows[3].profileId, '');
  assert.deepEqual(m.rows.slice(1, 3).map((r) => r.profileId).sort(), ['p_kuzey1', 'p_kuzey2'], 'bir giris iki orduya onerilmez');
  // E10: kayit noktasina donunce bagi dusen giris; ordunun baska girisi var, yine onerilir
  const e10 = matchSuggestions({ profiles: [P('p_a00001', { displayName: 'Kuzey' }), P('p_b00001', { displayName: 'İstihbarat Servisi' })], factions: [F('f_kuzey1', { name: 'Kuzey', parties: links('p_a00001') })] });
  assert.equal(e10.show, true);
  assert.deepEqual(e10.rows.map((r) => [r.factionId, r.accounts, r.profileId]), [['f_kuzey1', 1, '']]);
  // hepsi bagli ya da ordu yok: oneri yok
  assert.equal(matchSuggestions({ profiles: [P('p_a00001')], factions: [F('f_kuzey1', { parties: links('p_a00001') })] }).show, false);
  assert.equal(matchSuggestions({ profiles: [P('p_a00001')], factions: [] }).show, false);
  assert.equal(matchSuggestions({ profiles: [P('p_a00001', { role: 'observer' })], factions: [F('f_kuzey1')] }).show, false);
});

// ---------------------------------------------------------------- toplu ekleme

test('bulkRows: satir bicimi ve hata metinleri bugunku; hatali satir otekileri durdurmaz; renk, harf ve ad satir satir', () => {
  const st = { profiles: [P('p_var001', { username: 'guney', displayName: 'Güney' })], factions: [], palette: [] };
  const text = ['Kuzey Cumhuriyeti', '# not', '', 'savunma:gizli123:Savunma Bakanlığı:Kabine A, Muhalefet', 'disisleri::Dışişleri', 'savunma:abcd:İkinci', 'guney:abcd:Var', 'x y:abcd:Bozuk', 'kisa:abc:Kısa', '中国', 'Güney'].join('\r\n');
  let n = 0;
  const rows = bulkRows(text, st, { password: () => `uretilen${++n}` });
  assert.deepEqual(rows.map((r) => [r.line, r.name, r.username, r.error && r.error[0]]), [
    [1, 'Kuzey Cumhuriyeti', 'kuzey_cumhuriyeti', null],
    [4, 'Savunma Bakanlığı', 'savunma', null],
    [5, 'Dışişleri', 'disisleri', null],
    [6, 'İkinci', 'savunma', 'Satır 6: "savunma" bu listede iki kez geçiyor (ilk kez satır 4)'],
    [7, 'Var', 'guney', 'Satır 7: "guney" zaten var'],
    [8, 'Bozuk', 'x y', 'Satır 8: geçersiz kullanıcı adı "x y"'],
    [9, 'Kısa', 'kisa', 'Satır 9: şifre en az 4 karakter olmalı'],
    [10, '中国', 'taraf1', null],
    [11, 'Güney', 'guney2', null],
  ]);
  assert.deepEqual(rows[1].groups, ['Kabine A', 'Muhalefet']);
  assert.equal(rows[1].password, 'gizli123');
  assert.equal(rows[1].generated, false);
  assert.equal(rows[2].generated, true);
  assert.match(rows[2].password, /^uretilen/);
  assert.equal(rows[8].sameName, true);
  for (const r of rows) if (r.error) assert.ok(/^Line \d+: /.test(r.error[1]), r.error[1]);
  const good = rows.filter((r) => !r.error);
  assert.equal(new Set(good.map((r) => r.color)).size, good.length, 'renkler ayri');
  assert.equal(new Set(good.map((r) => r.mark)).size, good.length, 'harfler ayri');
  assert.equal(good.some((r) => r.color === '#2563eb'), false, 'var olan girisin rengi atlanir');
  // satirda degisen renk ve anahtarlar; son acik olan acik kalir
  const over = bulkRows(text, st, { overrides: { [rows[0].key]: { color: '#ABCDEF', signIn: false, army: false } } })[0];
  assert.deepEqual([over.color, over.signIn, over.army], ['#abcdef', true, false]);
  const army = bulkRows('guney:abc:Yalnız ordu', st, { overrides: new Map([['1:guney:abc:Yalnız ordu', { signIn: false }]]) })[0];
  assert.deepEqual([army.error, army.username, army.password, army.signIn], [null, '', '', false], 'girissiz satirda kullanici adi ve sifre denetlenmez');
  assert.ok(bulkRows('a'.repeat(LIMITS.name + 1), st)[0].error);
  assert.deepEqual(bulkRows(null, st), []);
  assert.equal(bulkRows('__proto__', st)[0].error, null, 'ozel anahtar override sayilmaz');
});

test('bulkCreatePayload ve allPairs', () => {
  const [r] = bulkRows('Kuzey', {}, { password: () => 'gizli123' });
  assert.deepEqual(bulkCreatePayload(r, { reqId: 'istek-0001', canEdit: true, groupIds: ['g_kabin1'] }), {
    reqId: 'istek-0001', name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: 'gizli123', role: 'delegate', canEdit: true, groupIds: ['g_kabin1'] },
    group: null, faction: {}, relations: {}, legend: false,
  });
  assert.equal(bulkCreatePayload(r, { role: 'observer', canEdit: true }).account.canEdit, false);
  assert.equal(bulkCreatePayload({ ...r, signIn: false }).account, null);
  assert.equal(bulkCreatePayload({ ...r, army: false }).faction, null);
  assert.deepEqual(allPairs(['a', 'b', 'c', 'a'], 'hostile'), [{ a: 'a', b: 'b', relation: 'hostile' }, { a: 'a', b: 'c', relation: 'hostile' }, { a: 'b', b: 'c', relation: 'hostile' }]);
});

// ---------------------------------------------------------------- renk ve gorunurluk sayilari

const icon = (id, o = {}) => ({ id, type: 'marker', layerId: 'l_katman1', factionId: 'f_kuzey1', icon: { color: '#f97316', paletteId: '' }, visibility: { mode: 'admin' }, ...o });

test('followsColor / recolorCounts: elle boyanan ve etikete bagli ikon izlemez', () => {
  const st = { profiles: [], factions: [F('f_kuzey1')], items: [icon('i_1'), icon('i_2', { icon: { color: '#F97316' } }), icon('i_3', { icon: { color: '#000000' } }),
    icon('i_4', { icon: { color: '#f97316', paletteId: 'c_x00001' } }), icon('i_5', { factionId: 'f_baska1' }), { ...icon('i_6'), type: 'polygon' }] };
  assert.deepEqual(recolorCounts(st, 'f_kuzey1'), { follow: 2, manual: 3, tooBig: false });
  assert.deepEqual(recolorCounts(st, 'f_yok001'), { follow: 0, manual: 0, tooBig: false });
  assert.equal(followsColor(st.items[1], 'f_kuzey1', '#f97316'), true);
  const big = { ...st, items: Array.from({ length: 160 }, (_, i) => icon(`i_b${i}`, { description: 'x'.repeat(20000) })) };
  assert.equal(recolorCounts(big, 'f_kuzey1').tooBig, true);
});

test('joinKind / joinCounts: oldugu gibi, istihbaratli, zaten gorulen, herkese acik', () => {
  const custom = (profiles, groups = []) => ({ mode: 'custom', allowedProfiles: profiles, allowedGroups: groups });
  const layer = { id: 'l_katman1', visibility: { mode: 'admin' } };
  const to = P('p_to0001', { groupIds: ['g_kabin1'] });
  const k = (o, l = layer) => joinKind(icon('i_1', o), 'p_from01', to, l);
  assert.equal(k({ visibility: custom(['p_from01']) }), 'plain');
  assert.equal(k({ visibility: custom(['p_from01']), intel: links('p_from01') }), 'intel');
  assert.equal(k({ visibility: custom(['p_from01', 'p_to0001']), intel: links('p_from01') }), '', 'to kesin goruyor: dokunulmaz');
  assert.equal(k({ visibility: custom(['p_from01'], ['g_kabin1']) }), '', 'kabinesiyle goruyor');
  assert.equal(k({ visibility: custom(['p_baska1']) }), '');
  assert.equal(k({ visibility: { mode: 'admin', allowedProfiles: ['p_from01'] }, intel: links('p_from01') }), '', 'gizlenmis ikon kopyalanmaz');
  assert.equal(k({ visibility: { mode: 'inherit' }, intel: links('p_from01') }), '', 'katmandan gelen gorunurluk kopyalanmaz');
  assert.equal(k({ visibility: { mode: 'public' }, intel: links('p_from01') }), 'intel');
  assert.equal(k({ visibility: { mode: 'inherit' }, intel: links('p_from01') }, { id: 'l_katman1', visibility: { mode: 'public' } }), 'intel');
  assert.equal(k({ visibility: { mode: 'public' } }), '');
  assert.equal(joinKind(icon('i_1', { visibility: custom(['p_from01']) }), 'p_from01', P('p_from01'), layer), '');
  const st = { profiles: [P('p_from01'), to], layers: [layer], items: [icon('i_1', { visibility: custom(['p_from01']) }),
    icon('i_2', { visibility: custom(['p_from01']), intel: links('p_from01'), intelNotes: false }), icon('i_3', { visibility: custom(['p_from01']), intel: links('p_from01') })] };
  assert.deepEqual(joinCounts(st, 'p_from01', 'p_to0001'), { plain: 1, intel: 2, notes: 1 });
  assert.deepEqual(joinCounts(st, 'p_from01', ''), { plain: 1, intel: 2, notes: 1 }, 'henuz eklenmemis giris');
});

test('groupOpens, intelItemsOf, openedTo', () => {
  const layer = { id: 'l_katman1', visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: ['g_kabin1'] } };
  const st = { layers: [layer, { id: 'l_acik01', visibility: { mode: 'public' } }],
    items: [icon('i_1', { visibility: { mode: 'inherit' } }), icon('i_2', { layerId: 'l_acik01', visibility: { mode: 'inherit' } }), icon('i_3', { visibility: { mode: 'custom', allowedGroups: ['g_baska1'], allowedProfiles: ['p_a00001'] }, intel: links('p_a00001') })],
    countries: { LB: { layerId: 'l_katman1', visibility: { mode: 'inherit' } }, SY: { layerId: 'l_katman1', visibility: { mode: 'inherit' }, draftOnly: true } },
    bulletins: [{ id: 'b_1', text: 'x', visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: ['g_kabin1'] } }] };
  assert.deepEqual(groupOpens(st, ['g_kabin1']), { items: 1, countries: 1, bulletins: 1, lastSeen: 0, total: 2 });
  assert.deepEqual(groupOpens(st, []), { items: 0, countries: 0, bulletins: 0, lastSeen: 0, total: 0 });
  assert.deepEqual(intelItemsOf(st, links('p_a00001')), ['i_3']);
  assert.deepEqual(intelItemsOf(st, null), []);
  assert.equal(openedTo(st, 'p_a00001'), 1);
});

// ---------------------------------------------------------------- girissiz ordulara toplu giris (tasarim 11, sablon)

test('armyRows: girissiz her ordu icin bir satir; ad, renk ve harf ordunun; yuk var olan orduya baglanir', () => {
  const st = freeze({
    profiles: [P('p_kuzey1', { username: 'kuzey' }), P('p_bagli1', { username: 'bagli' })],
    groups: [{ id: 'g_kabin1', name: 'Kabine A' }],
    factions: [F('f_kuzey1', { name: 'Kuzey', order: 2, color: '#14b8a6' }), F('f_guney1', { name: 'Güney', order: 1 }), F('f_bagli1', { name: 'Bağlı', order: 3, parties: links('p_bagli1') }),
      F('f_kabin1', { name: 'Kabineli', order: 4, parties: { profiles: [], groups: ['g_kabin1'] } }), F('f_kuzey2', { name: 'Kuzey', order: 5 })],
  });
  const rows = armyRows(st, { password: () => 'gizli123' });
  assert.deepEqual(rows.map((r) => [r.factionId, r.name, r.username, r.color, r.signIn, r.army, r.error]), [
    ['f_guney1', 'Güney', 'guney', '#f97316', true, true, null],
    ['f_kuzey1', 'Kuzey', 'kuzey2', '#14b8a6', true, true, null], // kuzey adi dolu
    ['f_kuzey2', 'Kuzey', 'kuzey3', '#f97316', true, true, null],
  ]);
  const cards = partyCards(st);
  for (const r of rows) assert.equal(r.mark, cards.find((c) => c.factionId === r.factionId).mark);
  assert.deepEqual(bulkCreatePayload(rows[0], { reqId: 'istek-0001' }), {
    reqId: 'istek-0001', name: 'Güney', color: '#f97316', account: { username: 'guney', password: 'gizli123', role: 'delegate', canEdit: false, groupIds: [] },
    group: null, faction: { id: 'f_guney1' }, relations: {}, legend: false,
  });
  // satirda degisen kullanici adi ve sifre; kapatilan satir; hatali satir otekileri durdurmaz
  const over = armyRows(st, { password: () => 'x', overrides: { 'f:f_guney1': { username: 'kuzey' }, 'f:f_kuzey1': { username: 'guney_ordu', password: 'abc' }, 'f:f_kuzey2': { signIn: false } } });
  assert.deepEqual(over.map((r) => [r.username, r.password, r.generated, r.signIn, r.error && r.error[0]]), [
    ['kuzey', 'x', true, true, 'Güney: "kuzey" zaten var'],
    ['guney_ordu', 'abc', false, true, 'Kuzey: şifre en az 4 karakter olmalı'],
    ['', '', false, false, null],
  ]);
  assert.ok(over.every((r) => !r.error || (r.error[1] && r.error[1] !== r.error[0])));
  const twice = armyRows(st, { overrides: new Map([['f:f_guney1', { username: 'ayni' }], ['f:f_kuzey1', { username: 'AYNI' }]]) });
  assert.deepEqual(twice.map((r) => !!r.error), [false, true, false], 'listede iki kez gecen ad');
  assert.ok(armyRows(st, { overrides: { 'f:f_guney1': { username: 'x y' } } })[0].error);
  assert.deepEqual(armyRows({}), []);
});

// ---------------------------------------------------------------- gorunurluk listesi (tasarim 5)

test('visibilityRows: tarafin tek satiri, uc durumlu; istihbaratta toplu isaret kapali; koalisyon girisi yalniz evinde', () => {
  const st = freeze({
    profiles: [P('p_a00001'), P('p_a00002'), P('p_a00003'), P('p_koalis'), P('p_yalniz'), P('p_masa01', { role: 'admin' })],
    factions: [F('f_bir001', { name: 'Bir', order: 1, parties: links('p_a00001', 'p_a00002', 'p_a00003') }),
      F('f_iki002', { name: 'İki', order: 2, parties: links('p_koalis') }),
      F('f_uc0003', { name: 'Üç', order: 3, parties: links('p_koalis') }), F('f_bos004', { name: 'Boş', order: 4 })],
  });
  const rows = visibilityRows(st, { profileIds: ['p_a00001', 'p_a00002', 'p_koalis', 'p_silinmis'] });
  assert.deepEqual(rows.map((r) => [r.card.name, r.state, r.on, r.total, r.canToggle, r.locked]), [
    ['Bir', 'some', 2, 3, true, ''],
    ['İki', 'all', 1, 1, true, ''],
    ['Üç', 'none', 0, 0, false, 'elsewhere'],
    ['p_yalniz', 'none', 0, 1, true, ''],
  ], 'girissiz ordu satir olmaz');
  assert.deepEqual(rows[0].accounts.map((a) => [a.id, a.checked, a.readOnly]), [['p_a00001', true, false], ['p_a00002', true, false], ['p_a00003', false, false]]);
  assert.deepEqual(rows[2].accounts.map((a) => [a.id, a.checked, a.readOnly]), [['p_koalis', true, true]]);
  // istihbaratla acilmis giris: toplu isaret yok, girisler tek tek
  const intel = visibilityRows(st, { profileIds: ['p_a00001'], item: { intel: links('p_a00001') } });
  assert.deepEqual(intel.map((r) => [r.canToggle, r.locked]), [[false, 'intel'], [true, ''], [false, 'elsewhere'], [true, '']]);
  assert.equal(intel[0].accounts.every((a) => !a.readOnly), true);
  // toplu isaret: yalniz kendi girisleri, oteki kimlikler (silinmis dahil) sirasiyla kalir
  const ids = ['p_silinmis', 'p_a00002', 'p_koalis'];
  assert.deepEqual(togglePartyVisibility(ids, rows[0], true), ['p_silinmis', 'p_a00002', 'p_koalis', 'p_a00001', 'p_a00003']);
  assert.deepEqual(togglePartyVisibility(ids, rows[0], false), ['p_silinmis', 'p_koalis']);
  assert.deepEqual(togglePartyVisibility(ids, rows[2], false), ids, 'salt okunur giris degismez');
  assert.deepEqual(togglePartyVisibility(ids, intel[0], true), ids, 'kilitli satir hicbir sey yapmaz');
  // hem kendi girisi hem koalisyon girisi olan kart: toplu isaret koalisyon girisine dokunmaz
  const mixed = visibilityRows({ ...st, factions: st.factions.map((f) => (f.id === 'f_uc0003' ? { ...f, parties: links('p_yalniz', 'p_koalis') } : f)) }, { profileIds: ['p_koalis'] });
  const uc = mixed.find((r) => r.card.name === 'Üç');
  assert.deepEqual([uc.state, uc.on, uc.total, uc.canToggle], ['none', 0, 1, true]);
  assert.deepEqual(togglePartyVisibility(['p_koalis'], uc, true), ['p_koalis', 'p_yalniz']);
  assert.deepEqual(togglePartyVisibility(['p_koalis', 'p_yalniz'], uc, false), ['p_koalis']);
  assert.deepEqual(visibilityRows({}, {}), []);
});

test('concealAlso (E19): geri almanin kapattigi ikonu kaybeden oteki taraflar', () => {
  const st = { factions: [F('f_bir001', { name: 'Bir', parties: { profiles: ['p_a00001', 'p_koalis'], groups: ['g_kabin1'] } }), F('f_iki002', { name: 'İki', parties: links('p_koalis') }),
    F('f_uc0003', { name: 'Üç', parties: { profiles: [], groups: ['g_kabin1'] } }), F('f_dort04', { name: 'Dört', parties: links('p_baska1') })] };
  const item = { intel: { profiles: ['p_koalis', 'p_baska1'], groups: ['g_kabin1'] } };
  assert.deepEqual(concealAlso(st, item, 'f_bir001'), [
    { factionId: 'f_iki002', name: 'İki', profiles: ['p_koalis'], groups: [] }, { factionId: 'f_uc0003', name: 'Üç', profiles: [], groups: ['g_kabin1'] }]);
  assert.deepEqual(concealAlso(st, item, 'f_iki002').map((x) => x.name), ['Bir']);
  assert.deepEqual(concealAlso(st, item, 'f_dort04'), []);
  assert.deepEqual(concealAlso(st, { intel: links('p_a00001') }, 'f_bir001'), []);
  assert.deepEqual(concealAlso(st, {}, 'f_bir001'), []);
  assert.deepEqual(concealAlso(st, item, 'f_yok001'), []);
});

test('unlinkedSignIns (E10): donusten once tarafi olup sonra olmayan girisler; silinen ve Kriz Masasi sayilmaz', () => {
  const P4 = [P('p_a00001'), P('p_b00001'), P('p_c00001'), P('p_masa01', { role: 'admin' })];
  const before = { profiles: P4, factions: [F('f_bir001', { parties: links('p_a00001', 'p_b00001', 'p_masa01') }), F('f_iki002', { parties: links('p_c00001') })] };
  const after = { profiles: P4, factions: [F('f_bir001', { parties: links('p_a00001') }), F('f_uc0003', { parties: links('p_c00001') })] };
  assert.deepEqual(unlinkedSignIns(before, after), ['p_b00001'], 'baska tarafa gecen giris ayrilmis sayilmaz');
  assert.deepEqual(unlinkedSignIns(before, { ...after, profiles: [P4[0], P4[2]] }), []);
  assert.deepEqual(unlinkedSignIns({}, after), []);
});

test('olcek: 1000 giris, 100 ordu ve 100 satirlik toplu onizleme takilmaz', () => {
  const profiles = Array.from({ length: 1000 }, (_, i) => P(`p_giris${String(i).padStart(4, '0')}`, { displayName: `Giriş ${i}` }));
  const factions = Array.from({ length: 100 }, (_, i) => F(`f_ordu${String(i).padStart(3, '0')}`, { name: `Ordu ${i}`, order: i, parties: links(...profiles.slice(i * 5, i * 5 + 5).map((p) => p.id)) }));
  const text = Array.from({ length: 100 }, (_, i) => `Yeni taraf ${i}`).join('\n');
  const t0 = performance.now();
  assert.equal(partyCards({ profiles, factions }).length, 600);
  assert.equal(bulkRows(text, { profiles, factions }).length, 100);
  assert.ok(performance.now() - t0 < 4000, `${performance.now() - t0} ms`);
});
