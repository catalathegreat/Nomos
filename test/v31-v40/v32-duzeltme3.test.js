// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v32 duzeltme 3: bagimsiz dogrulama 2 bulgulari.
// R1: son bilinen konum isaretinde (lastseen.js markIcon) saat rozeti sag ustte (map.css: right -6, top -6, 14 x 14). 16 px
//     karargahli ikonda flama o koseye kadar uzanir; saat flamanin sagindan baslar (bayrak %87 gorunuyordu).
// R2: "kim duzenliyor" yongasi (presence.js chipAnchor) ikonun ve seviye rozetinin ustune konur; karargah bayragi ikonun
//     ustune tastigi halde hesaba katilmiyordu (36 px seviyesiz ikonda bayragin %16'si gorunuyordu).
// K2 (arayuz): secici onizlemesinde igne bicimli karargahli ikonun bayragi ve rozeti kutunun ust kenarinin disina tasiyordu.
// K1 (kod): iki kural yalniz kaynak metniyle korunuyordu; burada davranisla sinanir (denetci etiketinin cocuklari, cakisma
//     cozumunun --zm-hq-x okumasi).
// Gercek tarayici olcusu: tmp-v32/duzelt-3 (rapor tmp-v32/duzelt-3.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, I, L } from '../yardimcilar/v32-ortak.js';

const R = await import('../../public/js/render.js');
const P = await import('../../public/js/presence.js');
const LS = await import('../../public/js/lastseen.js');

const src = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');

const SHAPES = [
  ['circle', { key: 'zm:carrier', shape: 'circle' }], ['square', { key: 'zm:carrier', shape: 'square' }],
  ['diamond', { key: 'zm:carrier', shape: 'diamond' }], ['pin', { key: 'zm:carrier', shape: 'pin' }],
  ['none', { key: 'zm:carrier', shape: 'none' }], ['square-small', { key: 'mm:1498' }], ['point', { key: 'mm:1739' }],
  ['pin (mm:1899 Igne)', { key: 'mm:1899' }], ['mmo', { key: 'mmo:1' }],
];
const SIZES = [];
for (let s = 12; s <= 96; s += 1) SIZES.push(s);
const ECHS = ['none', 'army', 'team'];
const shapeOf = (html) => /zm-shape-([\w-]+)/.exec(html)[1];
const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// .zm-lastseen .zm-lastseen-clock { right; top; width; height } (map.css)
function clockCss() {
  const m = /\.zm-lastseen \.zm-lastseen-clock \{([^}]*)\}/.exec(src('public/css/map.css'));
  assert.ok(m, 'saat kurali');
  const num = (k) => Number(new RegExp(`(?:^|[\\s;])${k}:\\s*(-?[\\d.]+)px`).exec(m[1])[1]);
  return { right: num('right'), top: num('top'), width: num('width'), height: num('height') };
}

function markHtml(icon) {
  const prev = globalThis.L;
  globalThis.L = { ...(prev || {}), divIcon: (o) => ({ options: o }) };
  try {
    return LS.markIcon({ id: 'ls_test', view: { icon, title: 'X', status: 'active' } }).options;
  } finally {
    globalThis.L = prev;
  }
}

test('v32 duzeltme 3 R1 kirmizi: son konum isaretinde saat rozeti karargah bayragini ortmez (butun sekiller, 12-96 px)', () => {
  const c = clockCss();
  const bad = [];
  for (const [name, base] of SHAPES) {
    for (const size of SIZES) {
      for (const echelon of ECHS) {
        const o = markHtml({ ...base, size, echelon, headquarters: true, color: '#2563eb' });
        const [w, h] = o.iconSize;
        const r = I.renderIcon({ ...base, size, echelon, headquarters: true, color: '#2563eb' });
        assert.equal(w, r.w);
        const g = I.hqFlagGeom(shapeOf(r.html), r.w, r.h);
        const span = /<span class="zm-lastseen-clock"([^>]*)>/.exec(o.html);
        assert.ok(span, 'saat rozeti');
        const lm = /style="left:([-\d.]+)px;right:auto"/.exec(span[1]);
        const left = lm ? Number(lm[1]) : w - c.right - c.width;
        const clock = { left, right: left + c.width, top: c.top, bottom: c.top + c.height };
        // saatin golgesi (0 1px 2px) icin 1 px pay
        const flag = { left: g.box.left - 1, right: g.box.right + 1, top: g.box.top - 1, bottom: g.box.bottom + 1 };
        if (meets(clock, flag)) bad.push(`${name} ${size} ${echelon}: saat [${clock.left}, ${clock.right}] bayrak [${g.box.left}, ${g.box.right}] x [${g.box.top}, ${g.box.bottom}] (h ${h})`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 12), []);
});

test('v32 duzeltme 3 R1: karargahsiz son konum isaretinin HTML\'i degismez (saat yeri CSS\'ten)', () => {
  for (const [, base] of SHAPES) {
    for (const size of [12, 16, 36, 96]) {
      for (const hq of [undefined, false]) {
        const icon = { ...base, size, echelon: 'army', color: '#2563eb' };
        if (hq !== undefined) icon.headquarters = hq;
        const o = markHtml(icon);
        assert.ok(o.html.includes('<span class="zm-lastseen-clock" aria-hidden="true"><svg'), o.html.slice(0, 120));
        assert.ok(!o.html.includes('right:auto'));
      }
    }
  }
  // buyuk karargahli ikonda saat zaten flamanin sagindadir: yer degismez
  assert.ok(markHtml({ key: 'zm:carrier', shape: 'circle', size: 36, headquarters: true }).html.includes('<span class="zm-lastseen-clock" aria-hidden="true"><svg'));
});

// Yongaya gore ikon: yonganin alt kenari ciapanin `up` px ustunde; ikonun ust kenari ciapanin ay px ustunde
test('v32 duzeltme 3 R2 kirmizi: "kim duzenliyor" yongasi karargah bayraginin ve seviye rozetinin ustunde durur', () => {
  const bad = [];
  for (const [name, base] of SHAPES) {
    for (const size of SIZES) {
      for (const echelon of ECHS) {
        const icon = { ...base, size, echelon, headquarters: true, color: '#2563eb' };
        const a = P.chipAnchor({ type: 'marker', geometry: { type: 'Point', coordinates: [35, 33] }, icon, status: 'active' });
        const r = I.renderIcon(icon, { status: 'active' });
        const g = I.hqFlagGeom(shapeOf(r.html), r.w, r.h);
        const flagAbove = r.ay - g.box.top; // bayragin ust kenari, ciapanin ustunde (px)
        if (a.up < flagAbove + 2) bad.push(`${name} ${size} ${echelon}: yonga ${a.up} px, bayrak ${flagAbove.toFixed(2)} px`);
        if (r.html.includes('zm-ic-ech') && a.up < r.ay + 14 + 3) bad.push(`${name} ${size} ${echelon}: rozet`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 12), []);
});

test('v32 duzeltme 3 R2: karargahsiz isarette yonga yeri degismez (ay + rozet 14 + 3)', () => {
  for (const [, base] of SHAPES) {
    for (const size of [12, 16, 36, 96]) {
      for (const echelon of ECHS) {
        for (const hq of [undefined, false]) {
          const icon = { ...base, size, echelon, color: '#2563eb' };
          if (hq !== undefined) icon.headquarters = hq;
          const a = P.chipAnchor({ type: 'marker', geometry: { type: 'Point', coordinates: [35, 33] }, icon, status: 'active' });
          const r = I.renderIcon(icon, { status: 'active' });
          assert.equal(a.up, r.ay + (r.html.includes('zm-ic-ech') ? 14 : 0) + 3);
        }
      }
    }
  }
});

// Secici onizlemesi: kutu 64 px yuksek, karargahli ikon sol alta yaslanir (alt ic bosluk 6 px; icons-io.css). Rozet
// ikonun ustunde: bottom 100%, translate 2 px, yukseklik fs + 4 (satir 1, ic bosluk 1 + 1, kenar 1 + 1).
test('v32 duzeltme 3 K2 kirmizi: secici onizlemesinde igne bicimli karargahli ikonun bayragi ve rozeti kutunun icinde', () => {
  const css = src('public/css/icons-io.css');
  assert.match(css, /\.zm-pick-preview-icon \{[^}]*height: 64px;/);
  assert.match(css, /\.zm-pick-preview-icon:has\(\.zm-ic-hq\) \{[^}]*align-items: flex-end;[^}]*padding: 0 0 6px 8px;[^}]*box-sizing: border-box;/);
  const BOX = 64; const PAD = 6;
  const bad = [];
  for (const [name, base] of SHAPES) {
    for (const size of SIZES) {
      for (const echelon of ['none', 'army', 'corps']) {
        const spec = { ...base, size, echelon, headquarters: true, color: '#2563eb' };
        const r = I.previewIcon(spec);
        const top = BOX - PAD - r.h; // ikonun ust kenari, kutunun icinde (px)
        const g = I.hqFlagGeom(shapeOf(r.html), r.w, r.h);
        const fs = Number(/--zm-ech-fs:(\d+)px/.exec(r.html)[1]);
        const flagTop = top + g.box.top;
        const echTop = r.html.includes('zm-ic-ech') ? top - fs - 2 : Infinity;
        if (Math.min(flagTop, echTop) < 2) bad.push(`${name} ${size} ${echelon}: bayrak ${flagTop.toFixed(2)}, rozet ${echTop}`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 12), []);
});

test('v32 duzeltme 3 K2: karargahsiz ve igne olmayan onizleme 40 px tavaniyla ayni', () => {
  for (const [, base] of SHAPES) {
    for (const size of [12, 36, 40, 64, 96]) {
      for (const hq of [false, true]) {
        const spec = { ...base, size, echelon: 'army', headquarters: hq, color: '#2563eb' };
        const r = I.previewIcon(spec);
        const plain = I.renderIcon(spec, { size: Math.min(size, 40) });
        const pin = /zm-shape-pin/.test(plain.html);
        if (!hq || !pin) assert.equal(r.html, plain.html);
      }
    }
  }
  assert.match(src('public/js/icons.js'), /preview\.innerHTML = previewIcon\(cur\)\.html;/);
});

// K1 (kod): denetcinin karargah satiri gercek DOM benzeri dugumlerle kurulur; label'in cocuklari yalniz kutu ve metin
test('v32 duzeltme 3 K1: denetcide karargah etiketine (label) kutu ve metinden baska cocuk eklenmez', () => {
  const b = (() => {
    const s = src('public/js/panels/inspector.js');
    const at = s.indexOf('function styleDetails(');
    return s.slice(at, s.indexOf('\n}\n', at));
  })();
  const lines = b.split('\n').filter((ln) => /\bhq\b/.test(ln.replace(/hqHelp|hqHint|insp-hq-|headquarters/g, '')));
  // izin verilen uc kullanim: kurulus, title, satira kardes olarak eklenme. append/appendChild/prepend/insertAdjacent*,
  // innerHTML, after/before gibi her bicim burada yakalanir.
  assert.deepEqual(lines.map((ln) => ln.trim()), [
    "const hq = checkControl('headquarters', spec.headquarters, t('Karargâh', 'Headquarters'), (on) => sendIcon(id, { headquarters: on }));",
    'hq.title = icons.hqHint();',
    "rows.push(ui.el('div.insp-check-row.insp-hq-row', {}, hq, ui.el('span.insp-hq-hint', { title: icons.hqHint() }, t('Yalnız görünüş', 'Visual only')), hqHelp.button), hqHelp.box);",
  ]);
});

// K1 (kod): cakisma cozumu rozet adaylarini badgeOpts ile kurar; --zm-hq-x stilden okunur (mutasyon N6: hqX hep null)
test('v32 duzeltme 3 K1: cakisma cozumu karargah rozetinin yerini ikonun --zm-hq-x stilinden okur (davranis)', () => {
  const style = (v) => ({ getPropertyValue: (k) => (k === '--zm-hq-x' ? v : '') });
  const ech = (hq) => ({ classList: { contains: (c) => c === 'hq' && hq } });
  const rect = { left: 100, top: 50, right: 145, bottom: 95, width: 45, height: 45 };
  const o = R.badgeOpts(ech(true), { style: style('22.3px'), offsetWidth: 36 }, rect);
  assert.deepEqual(o, { hq: true, hqX: 22.3, s: 1.25 });
  assert.deepEqual(R.badgeOpts(ech(false), { style: style(''), offsetWidth: 45 }, rect), { hq: false, hqX: null, s: 1 });
  assert.deepEqual(R.badgeOpts(ech(true), { style: style(''), offsetWidth: 0 }, rect), { hq: true, hqX: null, s: 1 });
  // igne: gercek hqX ile ust aday kendi bayragina degmez; hqX olmadan (daire geri dusus) aday baska yerde
  const r = I.renderIcon({ key: 'zm:carrier', shape: 'pin', size: 36, headquarters: true, echelon: 'army' });
  const g = I.hqFlagGeom('pin', r.w, r.h);
  const ic = { left: 0, top: 0, right: r.w, bottom: r.h, width: r.w, height: r.h };
  const icEl = { style: style(`${g.badgeX}px`), offsetWidth: r.w };
  const spots = R.badgeSpots(ic, 30, 14, R.badgeOpts(ech(true), icEl, ic));
  assert.equal(spots[0].rect.left, g.badgeX);
  const rr = src('public/js/render.js');
  assert.match(rr, /c\.spots = badgeSpots\(r, bw, bh, badgeOpts\(ech, ic, r\)\);/);
});

// K2 (kod): hqX verilmezse geri dusus igne ikonunda da bayragi ortmez (once 3.304 / 20.060 aday bayraga degiyordu)
test('v32 duzeltme 3 K2 kirmizi: badgeSpots geri dususu (hqX yok) igne dahil kendi bayragina degmez', () => {
  const bad = [];
  for (const [name, base] of SHAPES) {
    for (const size of [12, 16, 24, 36, 48, 64, 96]) {
      const r = I.renderIcon({ ...base, size, headquarters: true, echelon: 'army' });
      const g = I.hqFlagGeom(shapeOf(r.html), r.w, r.h);
      for (const s of [0.5, 1, 2]) {
        const ic = { left: 10, top: 20, right: 10 + r.w * s, bottom: 20 + r.h * s, width: r.w * s, height: r.h * s };
        const flag = { left: 10 + g.box.left * s, right: 10 + g.box.right * s, top: 20 + g.box.top * s, bottom: 20 + g.box.bottom * s };
        for (const bw of [12, 30, 60]) {
          for (const sp of R.badgeSpots(ic, bw, 14, { hq: true, s })) {
            if (meets(sp.rect, flag)) bad.push(`${name} ${size} s${s} ${bw}: ${sp.pos}`);
          }
        }
      }
    }
  }
  assert.deepEqual(bad.slice(0, 12), []);
});
