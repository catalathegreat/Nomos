// SPEC-v10 asama 2 duzeltme turu (docs/denetim/arayuz-2026-11-09/asama2-duzeltme.md). Kurgusal Model BM kriz haritasi
// oyunu; zararsiz arayuz duzeni. Saf yardimcilar (store.onlinePartyCount, ui.coordDigits, ui.fmtWhen) davranisla;
// ortak "?" ipucu ve bos durum kucuk bir sahte DOM ile; panellerdeki kullanim kaynak sozlesmesiyle sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const memory = new Map([['nomos.lang', 'tr']]);
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;

// ---------------------------------------------------------------- en kucuk sahte DOM (ui.el icin)
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.textContent = String(text); }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.className = '';
    this.hidden = false;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  fire(ev, extra = {}) {
    const e = { target: this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
    for (const fn of this.listeners[ev] || []) fn(e);
    return e;
  }
  append(...nodes) { for (const n of nodes) this.childNodes.push(n); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  get classes() { return this.className.split(' ').filter(Boolean); }
}
globalThis.Node = FakeNode;
globalThis.document = {
  documentElement: new FakeEl('html'),
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: () => null,
};

const ui = await import('../../public/js/ui.js');
const { onlinePartyCount } = await import('../../public/js/store.js');

// ================================================================ G2-1, K-1: cevrimici sayisi tek tanim

test('G2-1/K-1: cevrimici taraf sayisi Kriz Masasini saymaz; ust cubuk ve Taraflar ayni yardimciyi kullanir', () => {
  const raw = {
    profiles: [{ id: 'a', role: 'admin' }, { id: 'd1', role: 'delegate' }, { id: 'd2', role: 'delegate' }, { id: 'o1', role: 'observer' }],
    online: ['a'],
  };
  assert.deepEqual(onlinePartyCount(raw), { total: 3, online: 0 }, 'yalniz Kriz Masasi bagli: 0/3');
  raw.online = ['a', 'd2', 'o1'];
  assert.deepEqual(onlinePartyCount(raw), { total: 3, online: 2 });
  assert.deepEqual(onlinePartyCount({ profiles: [], online: [] }), { total: 0, online: 0 });
  assert.deepEqual(onlinePartyCount(null), { total: 0, online: 0 });
  const main = read('public/js/main-topbar.js');
  const prof = read('public/js/panels/profiles.js');
  assert.match(main, /const \{ total, online: on \} = onlinePartyCount\(raw\);/);
  assert.match(prof, /const onlineCount = onlinePartyCount\(raw\)\.online;/);
  assert.ok(!prof.includes('profiles.filter((p) => online.has(p.id)).length'), 'eski "herkesi say" tanimi kalmadi');
});

// ================================================================ K-14: durum cubugu koordinat basamagi

test('K-14: coordDigits yakinlik 10 ve altinda 3, ustunde 4 basamak', () => {
  assert.equal(ui.coordDigits(9), 3);
  assert.equal(ui.coordDigits(10), 3);
  assert.equal(ui.coordDigits(11), 4);
  assert.equal(ui.coordDigits(NaN), 3);
});

// ================================================================ G2-13: ozetlerin tek kisa zaman bicimi

test('G2-13: fmtWhen bugunse yalniz saat, degilse gun ve saat; bos ya da gecersiz damga bos metin', () => {
  const now = new Date(2026, 10, 9, 18, 0).getTime();
  const today = new Date(2026, 10, 9, 17, 28).getTime();
  const yesterday = new Date(2026, 10, 8, 17, 28).getTime();
  assert.equal(ui.fmtWhen(today, now), '17:28');
  assert.equal(ui.fmtWhen(yesterday, now), ui.fmtTime(yesterday));
  assert.ok(ui.fmtWhen(yesterday, now).includes('17:28'));
  assert.equal(ui.fmtWhen(0, now), '');
  assert.equal(ui.fmtWhen('x', now), '');
  // Savas, Istihbarat ve Gecmis ozetleri ayni yardimciyi ve "son:" yazimini kullanir
  const war = read('public/js/panels/war.js');
  const log = read('public/js/panels/log.js');
  assert.match(war, /t\('son: \{title\} · \{time\}', 'last: \{title\} · \{time\}'[^\n]*fmtWhen\(last\.createdAt\)/);
  assert.match(war, /t\('son tarama: \{time\} · \{n\} temas'/);
  assert.match(log, /const shortWhen = \(ts\) => fmtWhen\(ts\);/);
  assert.match(log, /t\('son: \{time\}', 'last: \{time\}', \{ time \}\)/);
});

// ================================================================ G2-3, K-3, G2-15: ortak "?" ipucu

test('K-3: ipucu kutusu span (summary icinde gecerli); summary icindeyken ozetin adina girmez, dugme aciklamayla baglanir', () => {
  const open = new Set();
  const h = ui.helpHint('sec:intel', 'İstihbarat', 'Kısa açıklama', { open, inSummary: true, buttonClass: 'war-help', boxClass: 'war-hint' });
  assert.equal(h.box.tagName, 'SPAN');
  assert.deepEqual(h.box.classes, ['zm-hint', 'war-hint']);
  assert.deepEqual(h.button.classes, ['zm-help', 'war-help']);
  assert.equal(h.box.getAttribute('aria-hidden'), 'true');
  const boxId = h.box.id || h.box.getAttribute('id');
  assert.equal(boxId, 'zm-hint-sec_intel');
  assert.equal(h.button.getAttribute('aria-describedby'), boxId);
  assert.equal(h.button.getAttribute('aria-controls'), boxId);
  assert.equal(h.button.getAttribute('aria-label'), 'Açıklama: İstihbarat');
  assert.equal(h.box.hidden, true);
  // tikla: acilir, kume hatirlar; Esc kapatir
  h.button.fire('click');
  assert.equal(h.box.hidden, false);
  assert.equal(h.button.getAttribute('aria-expanded'), 'true');
  assert.ok(open.has('sec:intel'));
  const again = ui.helpHint('sec:intel', 'İstihbarat', 'Kısa açıklama', { open });
  assert.equal(again.box.hidden, false, 'yeniden cizimde acik kalir');
  assert.equal(again.box.getAttribute('aria-hidden'), null, 'summary disinda okunur');
  const esc = h.button.fire('keydown', { key: 'Escape' });
  assert.ok(esc.defaultPrevented);
  assert.equal(h.box.hidden, true);
  assert.ok(!open.has('sec:intel'));
});

test('G2-3: birden cok parcali ipucu her parcayi ayri satirda tasir; title duz metin', () => {
  const h = ui.helpHint('hist:how', 'Geçmiş', ['Bir.', 'İki.', 'Üç.'], { open: new Set() });
  assert.equal(h.box.childNodes.length, 3);
  assert.ok(h.box.childNodes.every((c) => c.className === 'zm-hint-par'));
  assert.equal(h.button.getAttribute('title'), 'Bir. İki. Üç.');
  // kaliptaki kullanim yerleri: Savas, Ozellikler (Birlikler), Gecmis
  assert.match(read('public/js/panels/forces.js'), /helpHint\(`forces:\$\{key\}`, about, text, \{ boxClass \}\)/);
  assert.match(read('public/js/panels/log.js'), /const howTo = helpHint\('hist:how', t\('Geçmiş', 'History'\), \[/);
  const base = read('public/css/base.css');
  // gorunur daire 18 px, tiklama alani 24 px (G2-15, K-9)
  assert.match(base, /\.zm-help \{[^}]*width: 18px; height: 18px;/);
  assert.match(base, /\.zm-help::after \{ content: ""; position: absolute; inset: -4px;/);
  assert.ok(!read('public/css/war.css').includes('.war-help {'), 'war.css kopyasi silindi');
});

// ================================================================ G2-16, K-4: tek bos durum kalibi

test('K-4: bos durum tek yardimci: yatay kalip, ikon solda, baslik h4, eylem metnin altinda', () => {
  const icon = new FakeEl('svg');
  const action = new FakeEl('button');
  const node = ui.emptyState(icon, 'Henüz çatışma yok', 'Açıklama', action, 'war-empty');
  assert.deepEqual(node.classes, ['empty-state', 'compact', 'pnl-empty', 'war-empty']);
  const [ico, text] = node.childNodes;
  assert.equal(ico.getAttribute('aria-hidden'), 'true');
  assert.equal(ico.childNodes[0], icon);
  assert.equal(text.childNodes[0].tagName, 'H4');
  assert.equal(text.childNodes[1].tagName, 'P');
  assert.equal(text.childNodes[2], action);
  const bare = ui.emptyState(icon, 'Başlık');
  assert.equal(bare.childNodes[1].childNodes.length, 1, 'metin ve eylem yoksa yalniz baslik');
  for (const f of ['public/js/panels/updates.js', 'public/js/panels/log.js', 'public/js/panels/profiles.js', 'public/js/panels/war.js']) {
    assert.ok(!read(f).includes("el('div.empty-state.compact"), `${f}: satir ici kopya kalmadi`);
  }
  assert.ok(!read('public/css/panels.css').includes('.pnl-empty .empty-ico'), 'panels.css kopyasi tabana tasindi');
});

// ================================================================ panel basliklari, sayilar, metinler

test('G2-2/K-15: Savas sekmesi panel basligiyla baslar; Harita da (v24, docs/tasarim-v24/yonler.md 4)', () => {
  const war = read('public/js/panels/war.js');
  assert.match(war, /root\.append\(paneHead\(\)\);\n  root\.append\(\.\.\.\(setupStage\(\)/);
  assert.match(war, /el\('div\.pane-head\.zm-pane-head\.war-pane-head', \{\},\n    el\('h3\.pane-title', \{\}, t\('Savaş', 'War'\)\),/);
  assert.match(war, /el\('span\.war-sec-title', \{ role: 'heading', 'aria-level': '4' \}, title\)/);
  // v24: Harita sekmesi de bolum bandiyla baslar; eski "bilerek basliksiz" karari gecersiz
  assert.ok(read('public/js/panels/layers.js').includes("el('div.pane-head.zm-pane-head.layers-head', {},"));
  assert.ok(!read('public/css/base.css').includes('bilerek basliksiz'));
});

test('K-10/K-11: Harita ozetinde herkese acik katman parantezde; Birlikler seridinde tur ve birim ayri cogul', () => {
  const layers = read('public/js/panels/layers.js');
  assert.match(layers, /t\('\{n\} katman \(\{p\} herkese açık\)', layers === 1 \? '\{n\} layer \(\{p\} public\)' : '\{n\} layers \(\{p\} public\)'/);
  assert.ok(!layers.includes("parts.push(t('{n} herkese açık'"));
  const forces = read('public/js/panels/forces.js');
  // SPEC-v28 6: birim sayisi EN'de "troops"
  assert.match(forces, /t\('\{k\} tür', kinds === 1 \? '1 type' : '\{k\} types', \{ k: kinds \}\),\n        t\('\{n\} birim', stats\.count === 1 \? '1 troop' : '\{n\} troops'/);
});

test('K-2/K-8/K-12/G2-10: bulten tostu dugme adina baglanmaz; odak Bulten etiketine doner; anahtarlar role=switch; goz menusu grup basligi', () => {
  const upd = read('public/js/panels/updates.js');
  assert.ok(!upd.includes('"Yayınla" deyin'));
  assert.match(upd, /t\('Metin bülten kutusuna kondu: kimlerin göreceğini seçip gönderin\.', 'The text is in the bulletin box: choose who can see it and send it\.'\)/);
  assert.match(upd, /bulletinLabel\.focus\(\{ preventScroll: true \}\)/);
  assert.match(upd, /bulletinLabel = el\('h4\.pane-title\.zm-sec-label', \{ tabindex: '-1' \}/);
  assert.match(read('public/js/panels/war.js'), /type: 'checkbox', role: 'switch', dataset: \{ field \}/);
  assert.match(read('public/js/panels/profiles.js'), /type: 'checkbox', role: 'switch', checked: !!p\.canEdit/);
  // v38: renk etiketi bolumu (panels/palette.js) kalkti; anahtari da onunla gitti
  assert.match(read('public/js/main-topbar.js'), /items\.push\(\{ section: groupLabel, group: true \}\);/);
});

test('K-6/K-7: olu ve ezilen CSS kalkti; gorunmez metin tek kural', () => {
  const base = read('public/css/base.css');
  assert.ok(!/\.log-entry\.cat-(item|layer|country|profile|snapshot) \{ border-left-color/.test(base));
  assert.ok(!base.includes('.hist-status {'));
  assert.ok(!base.includes('.vis-badge.public { background: var(--ok-soft)'));
  assert.ok(!read('public/css/war.css').includes('.log-entry.cat-war'));
  assert.ok(!read('public/css/panels.css').includes('#panel-log .log-entry { border-left: 0'));
  assert.ok(!read('public/css/shell.css').includes('.vis-badge.public, .vis-badge.admin, .vis-badge.custom'));
  assert.match(base, /\.sr-only, \.pnl-sr, \.basemap-opt \.bm-sub \{/);
  assert.ok(!read('public/css/panels.css').includes('.pnl-sr {'));
});
