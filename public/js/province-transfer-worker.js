// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Il aktarma hesabinin modul iscisi (v34): hesap
// ana is parcacigini dondurmez. province-transfer-client.js kurar ve konusur; isci acilamazsa hesap eskisi gibi ana iste
// yapilir. turf.min.js UMD'dir: modul olarak yuklenince (exports ve define yok) globalThis.turf kurar; province-transfer.js
// de globalThis.turf bekler. Sonuc dogrudan cagriyla birebir aynidir (ayni kod, ayni girdi).
import '/vendor/turf/turf.min.js';
import { transferProvinces } from './province-transfer.js';

self.onmessage = (e) => {
  const { id, args } = e.data || {};
  let out;
  try {
    out = { id, ok: true, res: transferProvinces(args) };
  } catch (err) {
    out = { id, ok: false, message: String((err && err.message) || err) };
  }
  self.postMessage(out);
};

self.postMessage({ ready: !!(globalThis.turf && typeof globalThis.turf.union === 'function') });
