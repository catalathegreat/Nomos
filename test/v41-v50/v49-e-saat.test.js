// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E, T-4: bilgisayarin saati ileri ya da geri alininca islem
// sikligi pencereleri, kuyruklar ve butceler oynamaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRateLimiter } from '../../server/auth.js';
import { createEventLimiter } from '../../server/event-limit.js';
import { windowRate } from '../../server/staff.js';
import { clockReply, OP_RATE_MAX, OP_RATE_WINDOW_MS } from '../../server/realtime.js';
import { ROOT, ac, bagla, bekle, giris, komite, op, rest, tmp } from '../yardimcilar/v49-e-ortak.js';

const SAAT = 3600e3;
const gercek = Date.now;
let kayma = 0;
// Duvar saati kaydirilir; gecen sure saati (performance.now) gercek kalir
function kaydir(t) { Date.now = () => gercek() + kayma; t.after(() => { Date.now = gercek; kayma = 0; }); }

// Saat yalniz geri gider: ileri atlamada socket.io istemcisi (ayni surecte) yoklamasi gecmis sayip baglantiyi kapatir, uygulamada yeniden baglanir
test('saat geri: duzenleme izinli delegenin islem penceresi 10 sn sonra acilir', async (t) => {
  kaydir(t);
  const a = await ac(t, tmp(t));
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  const l = (await op(m, 'layer:create', { layer: { name: 'A', visibility: { mode: 'public' } } })).data.layer;
  await op(m, 'profile:create', { username: 'del', password: 'deneme-1234', role: 'delegate', canEdit: true });
  const d = await bagla(t, a.base, (await giris(a.base, k.code, 'del')).j.token);
  const ekle = () => op(d, 'item:create', { item: { type: 'marker', layerId: l.id, geometry: { type: 'Point', coordinates: [30, 39] }, title: 'x' } });
  const doldur = async () => { let n = 0; for (; n <= OP_RATE_MAX; n++) if (!(await ekle()).ok) return n; return n; };
  assert.equal(await doldur(), OP_RATE_MAX, 'sinir isliyor');
  assert.match((await ekle()).error, /Çok hızlı işlem/);
  // gecersiz islem sayaci da ayni pencere
  for (let i = 0; i < 30; i++) await op(d, 'yok:boyle');
  assert.match((await op(d, 'yok:boyle')).error, /geçersiz işlem geldi/);
  kayma = -3 * SAAT;
  await bekle(OP_RATE_WINDOW_MS + 200);
  assert.equal((await ekle()).ok, true, 'geri alinan saat delegeyi kapida birakmaz');
  assert.equal(await doldur(), OP_RATE_MAX - 1, 'sinir yine isler');
});

test('saat geri: basarili giris tavani, komite acma siniri, olay siniri ve sunum penceresi', async (t) => {
  kaydir(t);
  const a = await ac(t, tmp(t), { limits: { loginOkPerMinute: 2 } });
  const k = await komite(a.base);
  for (let i = 0; i < 2; i++) assert.equal((await giris(a.base, k.code)).status, 200);
  kayma = -3 * SAAT;
  const r = await giris(a.base, k.code);
  assert.equal(r.status, 429);
  const sn = Number(r.headers.get('retry-after'));
  assert.ok(sn > 0 && sn <= 60, `bekleme onerisi ${sn} sn`);
  kayma = 0;
  const lim = createRateLimiter({ windowMs: 60, max: 1 });
  t.after(() => lim.stop());
  lim.hit('x');
  kayma = -3 * SAAT;
  assert.equal(lim.blocked('x'), true);
  assert.equal(lim.retryAfterSec('x'), 1);
  await bekle(80);
  assert.equal(lim.blocked('x'), false);
  kayma = 0;
  const data = {};
  for (let i = 0; i < 2; i++) assert.equal(windowRate(data, 'k', 2, 60), true);
  kayma = 5 * SAAT;
  assert.equal(windowRate(data, 'k', 2, 60), false, 'ileri alinan saat siniri kaldirmaz');
  await bekle(80);
  assert.equal(windowRate(data, 'k', 2, 60), true);
  // saat yaniti duvar saatini verir; geri alininca pencere yeniden baslar
  const c = {};
  while (clockReply(c));
  kayma = -3 * SAAT;
  assert.ok(Math.abs(clockReply(c).now - (gercek() - 3 * SAAT)) < 1000);
  const ev = createEventLimiter({ log: () => {} });
  assert.equal(ev.options.now, undefined);
  assert.equal((await rest(a.base, '/api/health')).status, 200);
});

test('saat geri: bostaki komite saatlerce bellekte kalmaz, ileri: kaydedip cikar', async (t) => {
  kaydir(t);
  const a = await ac(t, tmp(t), { idleUnloadMin: 5 });
  const k = await komite(a.base);
  await a.srv.db.flush();
  kayma = -3 * SAAT;
  assert.equal(await a.srv.db.unloadIdle(), 0);
  kayma += 5 * 60000 + 1000;
  assert.equal(await a.srv.db.unloadIdle(), 1, 'geri alindiktan 5 dakika sonra');
  assert.equal(a.srv.db.get(k.sessionId).id, k.sessionId);
});

// Bekci: sunucuda pencere ve bekleme olcumu duvar saatiyle yapilmaz. Duvar saati yalniz zaman damgasi icin
test('kaynak: server/ altinda Date.now() farkiyla sure olculmez', () => {
  const izin = { 'lock.js': 1 }; // dosyanin diskteki zamaniyla karsilastirma
  for (const f of fs.readdirSync(path.join(ROOT, 'server')).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, 'server', f), 'utf8').replace(/\/\/.*$/gm, '');
    const n = (src.match(/Date\.now\(\)\s*(?:-|[<>])|(?<!=)[-<>]=?\s*Date\.now\(\)/g) || []).length;
    assert.equal(n, izin[f] || 0, f);
  }
  const api = fs.readFileSync(path.join(ROOT, 'public/js/api.js'), 'utf8');
  assert.doesNotMatch(api, /Date\.now/, 'yeniden baglanma beklemesi');
});
