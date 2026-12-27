// SPEC-v14 inceleme duzeltmeleri (docs/denetim/paket1-2026-11-15/v14-duzeltme.md): dort inceleme raporunun (r1-r4)
// bulgularina karsi testler. Kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz bir egitim ve oyun yazilimi.
// Saf islevler dogrudan; tarayiciya ozgu (CSS yerlesim) bulgularin olcumu raporda (Playwright), burada kural sozlesmesi.
// Istemci DOM testleri ilgili dosyalarda: v14-saat-istemci, v14-sunum-bulten, v14-yazdir, v14-bulten-sabit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import {
  normalizeTimer, cleanTimerLabel, TIMER_MAX_MINUTES, TIMER_LABEL_MAX, TIMER_FUTURE_SLACK_MS,
} from '../../shared/schema.js';
import { cleanFileName } from '../../shared/bulletins.js';
import { qrEncode, _penalty } from '../../shared/qr.js';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const MIN = 60000;
const HOUR = 60 * MIN;

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Duzeltme', admin });
  return { s, admin };
}
const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };

// ================================================================ R1-1: yuklemede kalan sure

test('R1-1: normalizeTimer 180 dakikayi asan kalan sureyi ve ileri tarihli baslangici dusurur; sinirdakiler kalir', () => {
  const now = 20 * 24 * HOUR;
  const base = { id: 'tm_abcdefabcdef', label: 'dev' };
  // rapordaki elle bozulmus dosya: endsAt 1e300
  assert.equal(normalizeTimer({ ...base, startedAt: now, endsAt: 1e300, durationMs: 1 }, now), null);
  // kalan sure siniri saat payiyla olculur (kapanis Y-3): payin otesi duser
  assert.equal(normalizeTimer({ ...base, startedAt: now, endsAt: now + TIMER_MAX_MINUTES * MIN + TIMER_FUTURE_SLACK_MS + 1 }, now), null);
  assert.ok(normalizeTimer({ ...base, startedAt: now, endsAt: now + TIMER_MAX_MINUTES * MIN }, now), 'tam 180 dakika kalir');
  // uzatilmis geri sayim: toplam 180'i gecebilir, kalan gecemez (SPEC-v14 2.1, 2.2)
  assert.ok(normalizeTimer({ ...base, startedAt: now - 100 * MIN, endsAt: now + 170 * MIN }, now));
  // bir yil sonrasi baslangic
  assert.equal(normalizeTimer({ ...base, startedAt: now + 365 * 24 * HOUR, endsAt: now + 365 * 24 * HOUR + 10 * MIN }, now), null);
  // saat farki payi icinde ileri baslangic kalir
  assert.ok(normalizeTimer({ ...base, startedAt: now + TIMER_FUTURE_SLACK_MS, endsAt: now + TIMER_FUTURE_SLACK_MS + 10 * MIN }, now));
  assert.equal(normalizeTimer({ ...base, startedAt: now + TIMER_FUTURE_SLACK_MS + 1, endsAt: now + TIMER_FUTURE_SLACK_MS + 10 * MIN }, now), null);
});

test('R1-1: sunucu yuklemesi (upgradeSession) bozuk geri sayimi siler, gecerli olani tutar', () => {
  const { s } = pureSession();
  const now = Date.now();
  s.timer = { id: 'tm_abcdefabcdef', label: 'dev', startedAt: now, endsAt: 1e300, durationMs: 1 };
  const up = upgradeSession(JSON.parse(JSON.stringify(s)));
  assert.equal('timer' in up, false);
  s.timer = { id: 'tm_abcdefabcdef', label: 'ara', startedAt: now, endsAt: now + 10 * MIN, durationMs: 10 * MIN };
  assert.equal(upgradeSession(JSON.parse(JSON.stringify(s))).timer.label, 'ara');
});

// ================================================================ R1-2: etiket temizligi

test('R1-2: cleanTimerLabel yon, gorunmez ve C1 karakterlerini siler (cleanFileName ile ayni sinif); yarim vekil atilir', () => {
  assert.equal(cleanTimerLabel('\u202eRLO-ters\u202c'), 'RLO-ters');
  assert.equal(cleanTimerLabel('zw\u200bsp\u200d'), 'zwsp');
  assert.equal(cleanTimerLabel('a\u007fd\u0085e'), 'ade');
  assert.equal(cleanTimerLabel('\u2066izole\u2069\u2060\ufeff'), 'izole');
  assert.equal(cleanTimerLabel('\u200e\u200fyon'), 'yon');
  // ayni sinif: cleanFileName de bunlari siler
  const zoo = 'x\u0000\u001f\u007f\u009f\u200b\u200f\u202a\u202e\u2060\u2069\ufeffy';
  assert.equal(cleanTimerLabel(zoo), 'xy');
  assert.equal(cleanFileName(zoo), 'xy');
  // NBSP ve Turkce harfler kalir
  assert.equal(cleanTimerLabel('Kriz güncellemesi'), 'Kriz güncellemesi');
  // 80 karakter kesimi vekil ciftin ortasina denk gelirse yarim birim atilir
  const emoji = 'a'.repeat(TIMER_LABEL_MAX - 1) + '\u{1F600}';
  const cut = cleanTimerLabel(emoji);
  assert.equal(cut, 'a'.repeat(TIMER_LABEL_MAX - 1));
  assert.doesNotMatch(cut, /[\ud800-\udbff]$/);
});

test('R1-2: session:timer start ve label islemleri etiketi temiz saklar', () => {
  const { s, admin } = pureSession();
  const r = applyOp(s, admin, { kind: 'session:timer', action: 'start', minutes: 5, label: '\u202eKONU' });
  assert.equal(r.data.timer.label, 'KONU');
  applyOp(s, admin, { kind: 'session:timer', action: 'label', label: 'zw\u200bsp' });
  assert.equal(s.timer.label, 'zwsp');
});

// ================================================================ R1-3: label eylemi eksik alan

test('R1-3: label eylemi govdede label yoksa iki dilli hata verir, etikete dokunmaz; bos etiket icin bos metin gerekir', () => {
  const { s, admin } = pureSession();
  applyOp(s, admin, { kind: 'session:timer', action: 'start', minutes: 5, label: 'Ara' });
  for (const body of [{}, { label: undefined }, { label: null }]) {
    const e = errorOf(() => applyOp(s, admin, { kind: 'session:timer', action: 'label', ...body }));
    assert.ok(e, JSON.stringify(body));
    assert.equal(e.message, 'Etiket metin olmalı');
    assert.equal(e.messageEn, 'Label must be text');
    assert.equal(s.timer.label, 'Ara', 'etiket yerinde');
  }
  const r = applyOp(s, admin, { kind: 'session:timer', action: 'label', label: '' });
  assert.equal(r.data.timer.label, '');
});

// ================================================================ R4-5: QR maske esitligi

test('R4-5: esit cezali maskelerde kucuk numarali maske secilir (bilinen esitlik ornekleri)', () => {
  const cases = [
    ['http://10.0.0.21:3000/?code=XX3KBF', 2],
    ['http://10.0.0.95:3000/?code=XXG4HD', 2],
    ['http://10.0.0.226:3000/?code=X12CXQ', 3],
  ];
  for (const [text, want] of cases) {
    const best = qrEncode(text);
    const scores = [];
    for (let m = 0; m < 8; m++) {
      const q = qrEncode(text, { mask: m, minVersion: best.version, maxVersion: best.version, ecc: best.ecc });
      scores.push(_penalty(q.modules, q.size));
    }
    const min = Math.min(...scores);
    const ties = scores.map((v, i) => (v === min ? i : -1)).filter((i) => i >= 0);
    assert.ok(ties.length > 1, `${text}: esitlik var (${scores})`);
    assert.equal(ties[0], want);
    assert.equal(best.mask, want, `${text}: secilen maske esitlerin en kucugu`);
  }
});

// ================================================================ CSS sozlesmeleri (yerlesim olcumu raporda, Playwright)

test('R3-2: Buyut penceresinde QR kutusu kare ve pencere yuksekligine sigar', () => {
  const css = read('public/css/qr.css');
  const rule = css.slice(css.indexOf('.modal.qr-full .qr-box {'));
  assert.match(rule, /aspect-ratio: 1 \/ 1/);
  assert.match(rule, /flex: none/);
  assert.match(rule, /calc\(100dvh - 300px\)/);
});

test('R3-3 ve R3-10: sunum basliginda saat yuvasi kisalabilir; telefonda olcek ve QR dugmeleri 40 px', () => {
  const present = read('public/css/present.css');
  assert.match(present, /#present-head \.present-slot \{[^}]*min-width: 0; max-width: 100%;/);
  assert.match(present, /@media \(max-width: 720px\) \{[\s\S]*\.present-scale-btn \{ min-width: 40px; min-height: 40px;/);
  assert.match(present, /\.present-controls \{ flex-wrap: wrap; max-width: 100%; \}/);
  const shell = read('public/css/shell.css');
  assert.match(shell, /\.tb-clock\.is-present \{ max-width: 100%; \}/);
  assert.match(shell, /\.tb-clock\.is-present \.tb-clock-label \{ flex: 0 1 auto; \}/);
  const panels = read('public/css/panels.css');
  assert.match(panels, /@media \(max-width: 720px\), \(hover: none\) and \(pointer: coarse\) \{ \.upd-bulletin-actions \.icon-btn \{ width: 40px; height: 40px; \} \}/);
});

test('R3-4: secili olcek dugmesinde odak halkasi zeminin tersi; grupta vurgu halkasi', () => {
  const css = read('public/css/present.css');
  assert.match(css, /\.present-scale-btn\[aria-checked="true"\]:focus-visible \{ outline-color: var\(--surface\); \}/);
  assert.match(css, /\.present-scale:has\(\.present-scale-btn:focus-visible\) \{ outline: 2px solid var\(--accent\); outline-offset: 2px; \}/);
});

test('R3-5: baskida renk semasi her temada acik', () => {
  const css = read('public/css/print.css');
  const block = css.slice(css.indexOf('@media print {'));
  assert.match(block, /:root, :root\[data-theme="dark"\], :root\[data-theme="light"\] \{ color-scheme: light !important; \}/);
});

test('R3-6 ve R3-7: QR paneli acikken kart panelin solunda biter; uzun metin kucuk punto ve yapiskan not', () => {
  const css = read('public/css/present.css');
  assert.match(css, /#map-wrap\.zm-sf-qr:not\(#zm-pad\) > \.present-card \{[^}]*width: min\(960px, calc\(100% - 320px\)\)/);
  assert.match(css, /\.present-card-text\.is-long \{ font-size: clamp\(16px, 1\.7vw, 26px\); \}/);
  assert.match(css, /\.present-card \.present-card-more \{[^}]*position: sticky/);
});

// ================================================================ R4-12: artiklar

test('R4-12: main.js kullanilmayan APP_NAME ice aktarmaz; ops.js bicim artigi yok', () => {
  const main = mainAll(read); // v19: butun bolme dosyalari (eski main.js'in tamami)
  assert.doesNotMatch(main, /APP_NAME/);
  const ops = read('server/ops.js');
  assert.doesNotMatch(ops, /s\.snapshots =s\.snapshots/);
});

// ================================================================ v14 kapanis (son dogrulamanin Y-3 ve R1-2 kalani)

test('kapanis Y-3: kalan sure sinirinda da saat payi var; tavana kadar uzatilmis geri sayim saat birkac saniye geri alininca dusmez', () => {
  const now = 20 * 24 * HOUR;
  const base = { id: 'tm_abcdefabcdef', label: 'dev' };
  const cap = TIMER_MAX_MINUTES * MIN;
  assert.ok(normalizeTimer({ ...base, startedAt: now - 10 * MIN, endsAt: now + cap + 3000 }, now), '3 sn geri alinmis saat');
  assert.ok(normalizeTimer({ ...base, startedAt: now - 10 * MIN, endsAt: now + cap + TIMER_FUTURE_SLACK_MS }, now));
  assert.equal(normalizeTimer({ ...base, startedAt: now - 10 * MIN, endsAt: now + cap + TIMER_FUTURE_SLACK_MS + 1 }, now), null);
});

test('kapanis R1-2: essiz vekil (lone surrogate) etikette kalmaz; tam cift (emoji) korunur', () => {
  assert.equal(cleanTimerLabel('\ud800yalniz-vekil'), 'yalniz-vekil');
  assert.equal(cleanTimerLabel('a\udc00b'), 'ab');
  assert.equal(cleanTimerLabel('son\ud83d'), 'son');
  assert.equal(cleanTimerLabel('Ara \u{1F600} bitti'), 'Ara \u{1F600} bitti');
  assert.equal(cleanTimerLabel('\ud83d😀'), '\u{1F600}');
  const { s, admin } = pureSession();
  applyOp(s, admin, { kind: 'session:timer', action: 'start', minutes: 5, label: '\ud800Ara' });
  assert.equal(s.timer.label, 'Ara');
});
