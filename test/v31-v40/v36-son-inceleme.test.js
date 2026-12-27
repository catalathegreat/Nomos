// Nomos: kurgusal Model BM kriz haritasi. v36 butunlesik son incelemenin dogrulanmis sekiz bulgusu (C:/wt/tmp-v33/v36/son-bulgular.json):
// README v36 davranisi, oneri cumlesinde artikelsiz kalip, bildirim ve rapor penceresinde Ingilizce tekil/cogul, rozet ipucunda net
// sifir, eski kayittaki economy.state 'damaged' icin "Onar", Ekonomi sekmesinde hesaplanan oranlarin etkin karttan gelmesi ve tarihle
// kasa islemede atlanan kartlarin bildirilmesi. Sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi); sunucu kurali
// gercek (server/ops.js applyOp). Rakamlar komitenin kendi senaryosudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const EI = await import('../../public/js/panels/economy-item.js');
const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const B = await import('../../public/js/battle.js');
const RE = await import('../../public/js/roundend.js');
const GDT = await import('../../public/js/gamedate.js');
const PK = await import('../../public/js/pick.js');
const { op } = await import('../../public/js/api.js');
const { setLang } = await import('../../shared/i18n.js');
const { facilityCondition } = await import('../../shared/economy.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

PK.initPick(ctx());
GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika' }[c] || c), choices: () => [] });

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const inLang = (lang, fn) => { setLang(lang, { reload: false }); try { return fn(); } finally { setLang('tr', { reload: false }); } };
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
let L = '';
let A = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const item = (id) => S.items.find((i) => i.id === id);
const h = {
  fieldRow: (text, node) => { const n = new FakeEl('div'); n.className = 'insp-field'; n.append(`${text}: `, node); return n; },
  readRow: (text, v) => { const n = new FakeEl('div'); n.className = 'insp-field ro'; n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  section: (title, ...kids) => { const n = new FakeEl('section'); n.className = 'insp-sec'; n.append(title, ...kids.filter(Boolean)); return n; },
  selectControl: (name, options, value, onChange) => {
    const n = new FakeEl('select');
    n.dataset.field = name;
    for (const o of options) { const x = new FakeEl('option'); x.value = o.value; x.append(o.label); n.append(x); }
    n.value = value;
    n.addEventListener('change', () => onChange(n.value));
    return n;
  },
  sendItem: (id, patch) => op('item:update', { id, patch }),
  liveItem: (id) => (viewer ? store.view().itemsById.get(id) : store.rawItem(id)),
  focusNext: () => {},
  countries: { countryAt: () => 'BWA', forEachBaseFeature: (fn) => { fn({}, 'BWA'); fn({}, 'ZAF'); }, isCountryRemoved: () => false, getCountryName: () => '' },
};
const model = (id) => {
  const fullAdmin = !viewer && !store.isViewingAs();
  return { kind: 'item', id, item: fullAdmin ? store.rawItem(id) : store.view().itemsById.get(id), fullAdmin };
};
const section = (id) => EI.economySection(model(id), h);
const marker = (more = {}) => act('item:create', {
  item: { type: 'marker', layerId: L, title: 'Kurum', icon: { key: 'zm:government' }, geometry: { type: 'Point', coordinates: [25.9, -24.6] }, ...more },
}).item.id;
const flat = (s) => s.replace(/\s+/g, ' ');
const toastText = () => dom.toasts.textContent;

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try {
      const r = applyOp(S, viewer ? S.profiles.find((p) => p.id === viewer) : masa, { kind, ...data }, { passHash: HASH });
      sync();
      return r.data || {};
    } catch (e) {
      return { error: e.message, errorEn: e.messageEn || e.message };
    }
  };
});

// ---------------------------------------------------------------- 1. README

test('1: README iki dilde v36 davranisini anlatir; v35 iddialari (5. adim, Bugunden baslat zorunlulugu, eksi tutar, 12 sekme) yok', () => {
  const src = read('docs/tr/KILAVUZ.md') + '\n' + read('docs/en/MANUAL.md');
  const part = (from, to) => { const i = src.indexOf(from); const j = src.indexOf(to, i); assert.ok(i > 0 && j > i, from); return flat(src.slice(i, j)); };
  const tr = part('### Ülke durumu ve ekonomik tesisler', '### Uzun oturumlar');
  const en = part('### Country status and economic facilities', '### Long sessions');
  const all = flat(src);
  // eskimis iddialar
  for (const re of [/Gelir ve giderleri işle \(bütün ülkeler\)/, /Process income and expenses \(all countries\)/]) assert.doesNotMatch(all, re);
  for (const re of [/İlk basış "Bugünden başlat"/, /Ekonomik tesis yap/, /Tür yalnız etiket/, /delege rozet görmez/, /para da kendiliğinden akmaz/,
    /eksi tutar/, /Refah ve kurumlar/, /Tesisler ve kasa/, /Görünürlük sekmesi/, /Özet sekmesindeki "Excel/]) assert.doesNotMatch(tr, re, `TR ${re}`);
  for (const re of [/The first press is "Start from today"/, /Make it an economic facility/, /The kind is only a label/, /delegates see no badge/,
    /money does not flow by itself/, /negative amount/, /Welfare and institutions/, /Facilities and treasury/, /The Visibility tab/, /on the Summary tab of the sheet window/])
    assert.doesNotMatch(en, re, `EN ${re}`);
  // v36 davranisi
  for (const re of [/Ekonomi ve kasa, Toplum, Siyaset, Olaylar ve Kriz Masasında Ayarlar/, /"Ülkeye etkisi"/, /"Tesis yap"/, /"\+ Etki ekle"/, /"Hazır etkiyi koy"/,
    /"Kapalı"/, /"Onar"/, /yarıya iner/, /\("İmha Edildi"\)/, /ikon silinince de etki kalkar/, /taban/, /etkin değer/, /Kim neyi görür/,
    /"Etki gözü"/, /rozet/, /bildirim/, /Kasa oyun tarihiyle kendiliğinden işlenir/, /Ctrl\+Z tarihi ve kasaları birlikte geri alır/,
    /atlanır ve kısa bir uyarı/, /doğrudan vuruş/, /yan hasar/, /"Tesislere savaş hasarı"/, /"Ekle" ya da "Çıkar"/, /pozitif/,
    /Delege, ülkeye etkisi olan bir ikonun durumunu değiştiremez/]) assert.match(tr, re, `TR ${re}`);
  for (const re of [/Economy and treasury, Society, Politics, Events and, for the Crisis Staff, Settings/, /"Effect on a country"/, /"Make it a facility"/, /"\+ Add an effect"/,
    /"Use the ready effect"/, /"Closed"/, /"Repair"/, /half its income and effects/, /deleting the icon removes the effect/, /base/, /effective value/,
    /Who sees what/, /"Effect lens"/, /badge/, /notification/, /The treasury is processed with the game date by itself/,
    /Ctrl\+Z undoes the date and the treasuries together/, /skipped and a short warning/, /direct hit/, /collateral damage/,
    /"War damage to facilities"/, /"Add" or "Take"/, /positive number/, /A delegate cannot change the status of an icon that affects a country/])
    assert.match(en, re, `EN ${re}`);
  assert.match(all, /"Kasalar tarihle birlikte kendiliğinden güncellenir" bilgisi durur/);
  assert.match(all, /"Treasuries update by themselves with the date"/);
  // README'nin andigi arayuz adlari kodda gercekten var
  const code = ['public/js/panels/economy-item.js', 'public/js/gov-dialog.js', 'public/js/gov-model.js', 'public/js/eco-lens.js', 'public/js/panels/war.js', 'public/js/roundend.js', 'public/js/battle.js']
    .map(read).join('\n');
  for (const s of ['Ülkeye etkisi', 'Tesis yap', '+ Etki ekle', 'Hazır etkiyi koy', 'Onar', 'Tesislere savaş hasarı', 'Kasalar tarihle birlikte kendiliğinden güncellenir',
    'Haritaya koy', 'Tesisler ve etkiler', 'Gelir ve giderleri şimdi işle', 'Tesis hasarı', 'Make it a facility', 'Repair', 'War damage to facilities', 'Effect lens',
    'Treasuries update by themselves with the date', 'Take']) assert.ok(code.includes(`'${s}`), s);
  assert.equal(src.includes('\u2014'), false, 'em dash yok');
  assert.equal(read('README.md').includes('\u2014'), false, 'README em dash yok');
});

// ---------------------------------------------------------------- 2. oneri cumlesi

test('2: oneri cumlesi artikelsiz: "Kind from the icon: Oil field." (a Oil field yok); Turkcede "İkona göre tür"', () => {
  const id = marker({ title: 'Kuyu', icon: { key: 'zm:oil_field' } });
  sync();
  const en = inLang('en', () => section(id).querySelector('.eco-suggest').textContent);
  assert.equal(en, 'Kind from the icon: Oil field. Make it a facility of Botsvana?');
  assert.doesNotMatch(en, /\ba [AEIOU]/);
  const farm = marker({ title: 'Silo', icon: { key: 'zm:grain_silo' } });
  sync();
  assert.equal(inLang('en', () => section(farm).querySelector('.eco-suggest').textContent), 'Kind from the icon: Agriculture. Make it a facility of Botsvana?');
  assert.equal(section(id).querySelector('.eco-suggest').textContent, 'İkona göre tür: Petrol sahası. Botsvana ülkesine bağlı tesis yapılsın mı?');
});

// ---------------------------------------------------------------- 3. bildirim cogulu

test('3: etki bildirimi Ingilizce tekil/cogul: dort farkta "and 1 more change", bes farkta "and 2 more changes"', () => {
  const d = (owner) => ({ owner, itemId: '', cause: 'changed', title: '', changes: [{ field: 'welfare.stability', from: 'high', to: 'low' }] });
  const four = ['A', 'B', 'C', 'D'].map(d);
  assert.match(inLang('en', () => M.ecoNotifyText(four)), / and 1 more change$/);
  assert.match(inLang('en', () => M.ecoNotifyText([...four, d('E')])), / and 2 more changes$/);
  assert.match(M.ecoNotifyText(four), / ve 1 değişiklik daha$/);
});

// ---------------------------------------------------------------- 4. rapor penceresi cogulu

test('4: rapor penceresi Tesis hasari: 1 puanda "+1 damage point", 2 puanda "+2 damage points"', () => {
  const id = marker({ title: 'Rafineri', status: 'damaged', economy: { kind: 'refinery', owner: 'BWA' } });
  sync();
  const row = (damage) => inLang('en', () => B.facilityRowText({ applied: true }, { itemId: id, damage }).damage);
  assert.equal(row(1), '+1 damage point (collateral damage)');
  assert.equal(row(2), '+2 damage points (collateral damage)');
  assert.equal(B.facilityRowText({ applied: true }, { itemId: id, damage: 1, direct: true }).damage, '+1 hasar puanı (doğrudan vuruş)');
});

// ---------------------------------------------------------------- 5. rozet ipucu net sifir

test('5: geliri gidere esit tesisin rozet ipucu "ayda net 0" der; rakam girilmemiste "rakam girilmedi" kalir', () => {
  const even = M.ecoBadgeModel({ type: 'marker', economy: { kind: 'mine', owner: 'BWA', income: 5e6, upkeep: 5e6 } });
  assert.equal(even.money, 'flat');
  assert.equal(M.ecoTipText(even, { name: 'Botsvana' }), 'Botsvana · ayda net 0');
  assert.equal(inLang('en', () => M.ecoTipText(even, { name: 'Botswana' })), 'Botswana · net 0 a month');
  const bare = M.ecoBadgeModel({ type: 'marker', economy: { kind: 'mine', owner: 'BWA' } });
  assert.equal(M.ecoTipText(bare, { name: 'Botsvana' }), 'Botsvana · rakam girilmedi');
});

// ---------------------------------------------------------------- 6. Onar

test('6: eski kayittaki economy.state "damaged": not bunu soyler, "Onar" tek item:update ile Aktif yapar ve state siler; Kapali korunur; delegede yok', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', delegation: { profiles: [A.profile.id], groups: [] } } });
  const id = marker({ title: 'Eski Maden', economy: { kind: 'mine', owner: 'BWA', income: 100, state: 'damaged' } });
  delete item(id).status; // v35 kaydi: ikonun durumu yok, hasar economy.state'te
  sync();
  assert.equal(item(id).status ?? '', '', 'eski kayit: ikonun durumu bos');
  assert.equal(facilityCondition(item(id)), 'damaged');
  let sec = section(id);
  assert.match(sec.querySelector('.eco-cond').textContent, /^Hasarlı \(eski kayıttan kalan tesis hasarı\): gelir ve etkiler yarıda\. İkonun durum yongası bu hasarı göstermez; Onar düğmesi düzeltir\.$/);
  net.sent.length = 0;
  click(field(sec, 'economy.repair'));
  await wait(5);
  assert.deepEqual(net.sent.map((x) => x.kind), ['item:update'], 'tek islem');
  assert.equal(item(id).status, 'active');
  assert.equal(item(id).economy.state, undefined, 'economy.state silindi');
  assert.equal(item(id).economy.income, 100, 'oteki alanlar durur');
  assert.equal(facilityCondition(item(id)), 'ok');
  sec = section(id);
  assert.equal(field(sec, 'economy.repair'), null, 'calisan tesiste Onar yok');
  // yok edilmis ve Kapali: Onar durumu Aktif yapar, Kapali'ya dokunmaz
  const shut = marker({ title: 'Kapalı Fabrika', status: 'destroyed', economy: { kind: 'factory', owner: 'BWA', state: 'closed' } });
  sync();
  click(field(section(shut), 'economy.repair'));
  await wait(5);
  assert.equal(item(shut).status, 'active');
  assert.equal(item(shut).economy.state, 'closed', 'Kapali korunur');
  assert.equal(EI.repairPatch({ status: 'damaged', economy: { kind: 'mine', state: 'closed' } }).economy, undefined, 'Kapali yamaya girmez');
  // delegasyon: salt okunur bolum, Onar yok
  const old = marker({ title: 'Eski Liman', economy: { kind: 'port', owner: 'BWA', state: 'damaged' } });
  delete item(old).status;
  viewer = A.profile.id;
  sync();
  sec = section(old);
  assert.ok(sec.classList.contains('eco-ro'));
  assert.equal(field(sec, 'economy.repair'), null);
  assert.equal(sec.querySelectorAll('button').filter((b) => b.dataset.field !== 'economy.card').length, 0, 'delegeye yazma yolu yok');
});

// ---------------------------------------------------------------- 7. Ekonomi sekmesi hesaplanan oranlar

test('7: Kriz Masasi Ekonomi sekmesinde issizlik orani ve dis ticaret dengesi etkin karttan (Ozet ve delegasyonla ayni); taban kutulari taban', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { laborForce: 1000, unemployed: 100, exports: 500, imports: 200 } } });
  marker({ title: 'Kapanan Fabrika', status: 'damaged', economy: { kind: 'custom', owner: 'BWA', effects: [
    { section: 'econ', key: 'unemployed', amount: 100 }, { section: 'econ', key: 'imports', amount: 100 },
  ] } });
  sync();
  const sum = M.summaryOf(S.govs.BWA, { state: store.raw, owner: 'BWA', desk: true });
  assert.equal(sum.unemploymentRate, 15, 'Ozet etkin karttan: 100 + 100 x 0,5');
  GD.openGovDialog('BWA', { tab: 'econ' });
  await wait(5);
  const calc = modalBox().querySelectorAll('.gov-field.calc').map((n) => flat(n.textContent));
  assert.equal(calc.length, 2, calc.join(' | '));
  assert.match(calc.find((x) => /İşsizlik oranı/.test(x)), /%15\b/);
  assert.match(calc.find((x) => /Dış ticaret dengesi/.test(x)), /\+250 Pula/, '500 - (200 + 50)');
  // SPEC-v39 Asama 4 (bilincli degisiklik): gorulen deger etkin degerdir (Durum ile ayni), taban altinda yazar
  assert.equal(field(modalBox(), 'gov.val.econ.unemployed').querySelector('.gov-sv-num').textContent, '150');
  assert.equal(modalBox().querySelector('[data-row="econ.unemployed"] .gov-base-note').textContent, 'taban 100');
});

// ---------------------------------------------------------------- 8. atlanan kartlar

test('8a: tarih yongasi yolu (setGameDate): atlanan kart iki dilli uyariyla bildirilir; atlanmayinca uyari yok', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } });
  sync();
  await GDT.setGameDate('2027-01-05');
  await wait(5);
  assert.doesNotMatch(toastText(), /işlenemedi/, 'atlanan yok');
  assert.equal(S.govs.BWA.settledThrough, '2027-01-05');
  S.govs.BWA = { ...S.govs.BWA, settledThrough: '2010-01-01' }; // aralik 3660 gunu asar
  sync();
  await GDT.setGameDate('2027-01-11');
  await wait(5);
  assert.match(flat(toastText()), /Kasa tarihle işlenemedi: Botsvana\. Neden: aralık 3660 günden uzun ya da kasa sınırı aşılıyor\. Elle işlemek için ülke durumunun "\.\.\." menüsündeki "Gelir ve giderleri şimdi işle"\./);
  assert.doesNotMatch(toastText(), /Güney Afrika/, 'islenen kart uyarida yok');
  assert.equal(S.govs.BWA.settledThrough, '2010-01-01');
  assert.equal(S.govs.ZAF.settledThrough, '2027-01-11');
  // metin: Ingilizce tekil/cogul ve en cok bes ad
  assert.match(inLang('en', () => M.settleSkippedText(['BWA'], () => 'Botswana')), /^The treasury was not updated with the date: Botswana\. .*in the "\.\.\." menu of the country status\.$/);
  assert.match(inLang('en', () => M.settleSkippedText(['A', 'B', 'C', 'D', 'E', 'F', 'G'])), /^The treasuries were not updated with the date: A, B, C, D, E and 2 more countries\./);
  assert.equal(M.settleSkippedText([]), '');
});

test('8b: Tarihi ilerlet: atlanan kart bildirilir; ozet "kasalar güncellendi" yalniz gercekten islenen kart varsa', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  S.govs.BWA = { ...S.govs.BWA, settledThrough: '2010-01-01' };
  sync();
  const run = async () => {
    dom.toasts.replaceChildren();
    const done = RE.openRoundEnd({ op: async (kind, payload) => { const r = act(kind, payload); sync(); return r; }, listRounds: async () => [] });
    await wait(30);
    const dlg = modalBox().querySelector('.modal');
    const save = dlg.querySelector('fieldset.re-step[data-step="1"] input.re-cb');
    save.checked = false;
    fire(save, 'change');
    const days = dlg.querySelector('input.re-days');
    days.value = '10';
    fire(days, 'input');
    click(dlg.querySelectorAll('button.btn').find((b) => b.classList.contains('primary')));
    const st = await done;
    await wait(10);
    modalRoot.replaceChildren();
    return st;
  };
  let st = await run();
  assert.deepEqual(st.settle.skipped, ['BWA']);
  assert.match(toastText(), /Tamamlandı: tarih 11\/01\/2027\./);
  assert.doesNotMatch(toastText(), /kasalar güncellendi/, 'hicbir kart islenmedi');
  assert.match(toastText(), /Kasa tarihle işlenemedi: Botsvana/);
  // ikinci kart islenir: ozet kasalari sayar, uyari yalniz atlanani adlandirir
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } });
  sync();
  st = await run();
  assert.deepEqual(st.settle.settled.map((x) => x.id), ['ZAF']);
  assert.match(toastText(), /kasalar güncellendi/);
  assert.match(toastText(), /Kasa tarihle işlenemedi: Botsvana\./);
  assert.equal(RE.settledAny({ skipped: ['BWA'] }), false);
  assert.equal(RE.settledAny({ started: ['ZAF'] }), true);
  assert.equal(RE.settledAny(undefined), false);
});

test('kaynak: degisen dosyalarda em dash yok, LF, her t( iki argumanli', () => {
  for (const f of ['public/js/panels/economy-item.js', 'public/js/gov-model.js', 'public/js/battle.js', 'public/js/gov-dialog.js', 'public/js/gamedate.js', 'public/js/roundend.js']) {
    const src = read(f);
    assert.equal(src.includes('\u2014'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
  }
});
