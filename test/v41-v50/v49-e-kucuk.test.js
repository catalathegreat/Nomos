// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E: T-6 (dil degisimi iptali), T-7 (sikistirilmis ice
// aktarma ve 4xx hatalari), T-8 (belge ve kullanilmayan kod), T-9 (en yeni 10 yedek).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { backupsToKeep, backupIdOf, BACKUP_KEEP_MIN } from '../../server/backup.js';
import { ROOT, ac, bagla, komite, op, rest, tmp } from '../yardimcilar/v49-e-ortak.js';

const DK = 60000;
const GUN = 24 * 3600e3;

// ---------------------------------------------------------------- T-9

test('yedekler: uzun aradan sonra en yeni 10 tanesi kalir, eski kural geri kalanda ayni, toplam sinirli', () => {
  const now = Date.UTC(2026, 11, 20, 12);
  const seri = (n, son, adim = 10 * DK) => Array.from({ length: n }, (_, i) => backupIdOf(son - i * adim));
  const eski = seri(30, now - 11 * GUN);
  const kalan = backupsToKeep([backupIdOf(now), ...eski], now);
  assert.deepEqual([...kalan], [backupIdOf(now), ...eski.slice(0, BACKUP_KEEP_MIN - 1)], 'yeni yedek ve aradan onceki 9 hal');
  // 3 gunluk ara: son yarim saat saatte bire inmez
  assert.ok(seri(4, now - 3 * GUN).every((id) => backupsToKeep([backupIdOf(now), ...seri(40, now - 3 * GUN)], now).has(id)));
  // saat bir ay ileri gidip donunce: ileri tarihli yedekler de, bugunkuler de kurala uyar
  assert.ok(backupsToKeep([...seri(3, now + 30 * GUN), ...seri(20, now)], now).size >= 23);
  // sinir: haftalarca aralıksiz yedekte kalan sayi eski kuraldan en cok 10 fazla
  const uzun = seri(6 * 24 * 40, now);
  const n = backupsToKeep(uzun, now).size;
  assert.ok(n <= 6 * 24 + 1 + 24 * 6 + 1 + BACKUP_KEEP_MIN, `${n}`);
  assert.ok(backupsToKeep(seri(6 * 24 * 40, now - 60 * GUN), now).size === BACKUP_KEEP_MIN, 'cok eski seride yalniz 10');
});

test('gercek klasor: 11 gun kapali duran komitede ilk degisiklik eski halleri silmez', async (t) => {
  const dir = tmp(t);
  const a = await ac(t, dir);
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  await op(m, 'layer:create', { layer: { name: 'silinecek' } });
  await a.srv.backups.runOnce();
  const yd = path.join(dir, 'backups', k.sessionId);
  const [ilk] = fs.readdirSync(yd);
  const son = Date.now() - 11 * GUN;
  for (let i = 0; i < 30; i++) fs.copyFileSync(path.join(yd, ilk), path.join(yd, `${backupIdOf(son - i * 10 * DK)}.json`));
  fs.rmSync(path.join(yd, ilk));
  const layer = m.state.layers[0] || a.srv.db.get(k.sessionId).layers[0];
  await op(m, 'layer:delete', { id: layer.id });
  await a.srv.backups.runOnce();
  const list = await a.srv.backups.list(k.sessionId);
  assert.equal(list.length, BACKUP_KEEP_MIN);
  assert.ok((await a.srv.backups.read(k.sessionId, list.at(-1).id)).data.layers.some((l) => l.name === 'silinecek'));
});

// ---------------------------------------------------------------- T-7

test('ice aktarma: sikistirilmis govde 415, butce yenmez; sikistirilmamis dosya eskisi gibi', async (t) => {
  const a = await ac(t, tmp(t), { limits: { importIpBytesPerHour: 60000 } });
  const k = await komite(a.base);
  const proje = (await rest(a.base, `/api/sessions/${k.sessionId}/export`, { token: k.token })).j;
  const govde = JSON.stringify({ project: proje });
  for (const [enc, fn] of [['gzip', zlib.gzipSync], ['br', zlib.brotliCompressSync], ['deflate', zlib.deflateSync]]) {
    for (let i = 0; i < 3; i++) {
      const r = await rest(a.base, '/api/sessions/import', { method: 'POST', raw: fn(govde), headers: { 'Content-Encoding': enc } });
      assert.equal(r.status, 415, r.text);
      assert.match(r.j.error, /Sıkıştırılmış gövde kabul edilmez/);
      assert.match(r.j.errorEn, /compressed body is not accepted/);
    }
  }
  assert.equal(a.srv.db.count(), 1);
  const ok = await rest(a.base, '/api/sessions/import', { method: 'POST', raw: govde, headers: { 'Content-Encoding': 'identity' } });
  assert.equal(ok.status, 201, ok.text);
});

test('taninmayan karakter kumesi ve sikistirma 415, yarim govde 400; yigin izi yazilmaz', async (t) => {
  const a = await ac(t, tmp(t));
  const out = [];
  const eski = console.error;
  console.error = (...x) => out.push(x.join(' '));
  t.after(() => { console.error = eski; });
  for (const p of ['/api/login', '/api/sessions', '/api/sessions/import']) {
    const r = await rest(a.base, p, { method: 'POST', raw: '{}', headers: { 'Content-Type': 'application/json; charset=xx-yy' } });
    assert.equal(r.status, 415, p);
    assert.deepEqual(r.j, { error: 'İstek gövdesinin biçimi desteklenmiyor', errorEn: 'The format of the request body is not supported' });
  }
  assert.equal((await rest(a.base, '/api/login', { method: 'POST', raw: '{}', headers: { 'Content-Encoding': 'xyz' } })).status, 415);
  assert.equal((await rest(a.base, '/api/login', { method: 'POST', raw: 'gzip degil', headers: { 'Content-Encoding': 'gzip' } })).status, 400);
  assert.equal((await rest(a.base, '/api/login', { method: 'POST', raw: '{ bozuk' })).status, 400);
  assert.equal((await rest(a.base, '/api/login', { method: 'POST', raw: JSON.stringify({ x: 'a'.repeat(3e6) }) })).status, 413);
  // govde yarida kesilir: sunucu ayakta, yigin izi yok
  await new Promise((r) => { const q = http.request(`${a.base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': 100 } }); q.on('error', r); q.write('{'); setTimeout(() => q.destroy(), 100); });
  assert.equal((await rest(a.base, '/api/health')).status, 200);
  assert.deepEqual(out.filter((l) => /beklenmeyen|at /.test(l)), []);
});

// ---------------------------------------------------------------- T-6

// shared/i18n.js'in taze kopyasi, sahte sayfa: soru sorulursa (kaydedilmemis is) yenileme gecikir
let sira = 0;
async function sayfa(t, { soru }) {
  const eski = {};
  const depo = new Map([['nomos.lang', 'tr']]);
  const hedef = new EventTarget();
  const yol = [];
  const yeni = {
    localStorage: { getItem: (k) => (depo.has(k) ? depo.get(k) : null), setItem: (k, v) => depo.set(k, String(v)), removeItem: (k) => depo.delete(k) },
    document: { documentElement: { lang: 'tr' } },
    // Firefox: soruya hayir denen sayfada reload() bir daha calismaz, replace() calisir
    location: { pathname: '/', search: '?a=1', reload() { yol.push('reload'); hedef.dispatchEvent(new Event('beforeunload', { cancelable: true })); },
      replace(u) { yol.push(u); hedef.dispatchEvent(new Event('beforeunload', { cancelable: true })); } },
    addEventListener: hedef.addEventListener.bind(hedef), removeEventListener: hedef.removeEventListener.bind(hedef), __nomosLeaving: false,
  };
  for (const [k, v] of Object.entries(yeni)) { eski[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
  t.after(() => { for (const [k, d] of Object.entries(eski)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; });
  if (soru) hedef.addEventListener('beforeunload', (e) => e.preventDefault());
  const m = await import(`${pathToFileURL(path.join(ROOT, 'shared/i18n.js')).href}?sayfa=${++sira}`);
  return { m, depo, yol, olay: (tip) => hedef.dispatchEvent(new Event(tip)) };
}

test('dil degisimi: yenilenen sayfa eski dilinde kalir, yeni dil depoda', async (t) => {
  const { m, depo, olay } = await sayfa(t, { soru: false });
  m.setLang('en');
  assert.deepEqual([m.getLang(), document.documentElement.lang, depo.get('nomos.lang'), globalThis.__nomosLeaving], ['tr', 'tr', 'en', true]);
  olay('pointerdown'); // yavas agda yenileme beklenirken dokunus: dil geri alinmaz
  assert.deepEqual([depo.get('nomos.lang'), globalThis.__nomosLeaving], ['en', true]);
  m.setLang('en', { reload: false });
  assert.deepEqual([m.getLang(), document.documentElement.lang], ['en', 'en']);
});

test('dil degisimi: "sayfadan cik" sorusuna hayir denirse ekran tek dilde, depo ve isaret geri; dugme yeniden calisir', async (t) => {
  const { m, depo, yol, olay } = await sayfa(t, { soru: true });
  for (let i = 0; i < 2; i++) {
    m.setLang('en');
    assert.equal(m.t('Dünya', 'World'), 'Dünya');
    assert.equal(depo.get('nomos.lang'), 'en', 'evet denirse yeni dil hazir');
    olay(i ? 'keydown' : 'pointerdown');
    assert.deepEqual([m.getLang(), depo.get('nomos.lang'), globalThis.__nomosLeaving], ['tr', 'tr', false]);
  }
  assert.deepEqual(yol, ['reload', '/?a=1']);
});

// ---------------------------------------------------------------- T-8

test('ortam degiskenleri: kodun okudugu her NOMOS_ ayari iki dilde tabloda', () => {
  const md = ['docs/tr/ORTAM-DEGISKENLERI.md', 'docs/en/ENVIRONMENT.md'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const ad = new Set();
  for (const d of ['server', 'tools', 'shared']) {
    for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => /\.(js|mjs|cjs)$/.test(x))) {
      for (const x of fs.readFileSync(path.join(ROOT, d, f), 'utf8').matchAll(/env\??\.(NOMOS_[A-Z_]+)/g)) ad.add(x[1]);
    }
  }
  assert.ok(ad.size > 15, `${ad.size}`);
  for (const x of ad) assert.ok((md.match(new RegExp(`^\\| \`${x}\` \\|`, 'gm')) || []).length === 2, `${x} README tablosunda TR ve EN`);
});
