// Zorby Map: kurgusal Model BM kriz haritasi. Kriz turu iceriginin tek okuyucusu (SPEC-v17 2.1, K-8, U-1).
// Proje dosyasi (routes.js exportRound), sablon (A, deps.loadRound) ve tur oynaticisi (B) ayni kurali kullanir:
// - Tur basligi oturumun snapshots listesinde kimlikle bulunur. Yoksa { missing: true }.
// - Eski bicimdeki tur icerigi baslikta (data) tasir; yeni bicimde icerik tur dosyasindadir (server/snapshots.js).
//   Dosya okunamazsa .bak kopyasi denenir (db.snapshots.read zaten yapar). Icerik yoksa { missing: true }.
// - maxBytes verilmisse boyut dosya ACILMADAN baslikdaki bytes ile denetlenir; asarsa { tooLarge: true, bytes }.
//   Baslikta bytes yoksa (eski bicim, icerik baslikta) boyut icerigin JSON uzunlugudur.
// - rawKeys: ham data'da gercekten bulunan ust anahtarlar (temizlikten ONCE). Temizlik eksik listeleri doldurdugu
//   icin (palette, factions, ...) "turda yoktu" bilgisi yalniz buradan okunur (U-1).
// - sanitize: true ise geri yuklemedeki temizlik (ops.js restoreContent: sanitizeContent, checkLayers kapali,
//   zamanlar korunur) bir kopyaya uygulanir; ham nesne degismez.
import { sanitizeContent } from './ops.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Doner: { head, data, rawKeys } | { missing: true } | { tooLarge: true, bytes }
//   head    oturumdaki tur basligi (oldugu gibi; by alani dahil, yanita koyan karar verir)
//   data    tur icerigi (sanitize false ise ham nesnenin kendisi)
//   rawKeys ham data'nin ust anahtarlari (dizi)
export async function loadRoundData(db, session, roundId, { sanitize = false, maxBytes } = {}) {
  if (!isObj(session) || typeof roundId !== 'string' || !roundId) return { missing: true };
  const list = Array.isArray(session.snapshots) ? session.snapshots : [];
  const head = list.find((n) => isObj(n) && n.id === roundId);
  if (!head) return { missing: true };
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : null;
  let raw = isObj(head.data) ? head.data : null;
  if (raw) {
    if (limit !== null) {
      const bytes = Number.isFinite(head.bytes) && head.bytes > 0 ? head.bytes : Buffer.byteLength(JSON.stringify(raw));
      if (bytes > limit) return { tooLarge: true, bytes };
    }
  } else {
    if (limit !== null && Number.isFinite(head.bytes) && head.bytes > limit) return { tooLarge: true, bytes: head.bytes };
    if (!db || !db.snapshots || typeof db.snapshots.read !== 'function') return { missing: true };
    const doc = await db.snapshots.read(session.id, roundId);
    raw = doc && isObj(doc.data) ? doc.data : null;
    if (!raw) return { missing: true };
  }
  const rawKeys = Object.keys(raw);
  const data = sanitize ? sanitizeContent(structuredClone(raw), { checkLayers: false, keepTimes: true }) : raw;
  return { head, data, rawKeys };
}
