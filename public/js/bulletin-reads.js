// Bulten okundu bilgisi, istemci (v19 okundu kolu; kayit bicimi shared/bulletin-reads.js). Kurgusal Model BM kriz
// haritasi; zararsiz arayuz kodu. DOM yok: Gelismeler paneli (panels/updates.js) gozlemciyi kurar, bu dosya karar verir.
//
// Okundu olcutu (delege): bulten karti Gelismeler panelinde ekranda gorunur ve en az READ_TIMING.dwellMs boyunca
// gorunur kalir; sekme o sirada one acik olmalidir (document.visibilityState). Gorunur sayilmak icin kartin en az
// yarisi ekranda olmali; ekrandan uzun kartta gorunen parca ekran yuksekliginin en az READ_TALL_FRACTION'i olmali.
// Gerekce: paneli acmak 300 karti birden "okundu" yapardi; tiklama istemek ise kimsenin yapmayacagi bir ek adimdir ve
// okumayi oldugundan az gosterirdi. Kart ekranda birkac saniye durunca okunmus saymak ikisinin arasidir. Kayan yazi
// gibi hizla gecilen kart sayilmaz. Bildirim balonu (ilk 90 karakter, kendiliginden kapanir) okuma sayilmaz.
// Sabit bulten listenin basindadir: panel acilinca ekrandadir ve ayni olcutle okunur. Sunum kipi, taraf gozuyle bakma
// ve kayit onizlemesi yalniz Kriz Masasinindir; Kriz Masasi ve gozlemci hicbir zaman okundu yollamaz.
//
// Kriz Masasi icin kartin altindaki "3/4 taraf okudu" satiri ve ayrintisi buradaki metinlerle kurulur.
import { t, pick } from '/shared/i18n.js';
import { READS_BATCH_MAX } from '/shared/bulletin-reads.js';

export const READ_TIMING = { dwellMs: 1500, tickMs: 500 };
export const READ_RATIO = 0.5;
export const READ_TALL_FRACTION = 0.4;

// IntersectionObserver girdisi okuma icin yeterince gorunur mu
export function entryCountsVisible(entry) {
  if (!entry || !entry.isIntersecting) return false;
  if (Number(entry.intersectionRatio) >= READ_RATIO) return true;
  const root = entry.rootBounds;
  const h = entry.intersectionRect ? Number(entry.intersectionRect.height) || 0 : 0;
  return !!root && root.height > 0 && h >= root.height * READ_TALL_FRACTION;
}

// send(ids): Promise; basarisiz (cevrimdisi, zaman asimi) olursa firlatir ve kimlikler siraya geri doner.
// version: bultenin updatedAt'i; ayni surum bir kez gonderilir, duzenlenen bulten yeniden okunabilir.
// onRead(ids) (SPEC-v40 5): olcut doldu; bu tarayicinin kendi okundu kaydi icin (baglanti beklemez, surum basina bir kez).
export function createReadTracker({ send, onRead = null, now = () => Date.now(), dwellMs = READ_TIMING.dwellMs } = {}) {
  const shown = new Map(); // id -> { version, since } (since null: sekme arkada)
  const sent = new Map(); // id -> gonderilen (ya da yoldaki) surum
  const queue = new Map(); // id -> surum
  let active = true;
  let busy = false;

  async function flush() {
    if (busy || !queue.size || typeof send !== 'function') return;
    const batch = [...queue].slice(0, READS_BATCH_MAX);
    for (const [id, v] of batch) { queue.delete(id); sent.set(id, v); }
    busy = true;
    let ok = true;
    try {
      await send(batch.map(([id]) => id));
    } catch {
      ok = false;
      for (const [id, v] of batch) {
        if (sent.get(id) === v) sent.delete(id);
        if (!queue.has(id)) queue.set(id, v);
      }
    } finally {
      busy = false;
    }
    if (ok && queue.size) await flush();
  }

  return {
    show(id, version) {
      const cur = shown.get(id);
      if (cur && cur.version === version) return;
      shown.set(id, { version, since: active ? now() : null });
    },
    hide(id) { shown.delete(id); },
    // Akista artik olmayan kartlar unutulur (bulten silindi ya da gorunmez oldu)
    retain(ids) {
      const keep = new Set(ids);
      for (const id of [...shown.keys()]) if (!keep.has(id)) shown.delete(id);
    },
    setActive(on) {
      const next = !!on;
      if (next === active) return;
      active = next;
      const at = now();
      for (const v of shown.values()) v.since = next ? at : null;
    },
    // Suresini dolduran kartlari siraya alir ve gonderir
    tick() {
      const at = now();
      const fresh = [];
      for (const [id, v] of shown) {
        if (v.since === null || at - v.since < dwellMs) continue;
        if (sent.get(id) === v.version || queue.get(id) === v.version) continue;
        queue.set(id, v.version);
        fresh.push(id);
      }
      if (fresh.length && typeof onRead === 'function') onRead(fresh);
      return flush();
    },
    flush,
    reset() { shown.clear(); sent.clear(); queue.clear(); active = true; },
    queued() { return [...queue.keys()]; },
    isSent(id, version) { return sent.get(id) === version; },
  };
}

// Kriz Masasi karti: ozet satiri. sum: shared/bulletin-reads.js readSummary
export function readSummaryText(sum) {
  const base = t('{read}/{total} taraf okudu', '{read} of {total} parties have read it', { read: sum.read, total: sum.total });
  if (!sum.stale) return base;
  return `${base} · ${t('{n} taraf önceki sürümü okudu', sum.stale === 1 ? '{n} party read an earlier version' : '{n} parties read an earlier version', { n: sum.stale })}`;
}

// Ayrinti satiri: taraf adi ve durumu. fmt: zaman bicimleyici (ui.js fmtTime)
export function readRowName(row) {
  const p = row && row.profile ? row.profile : {};
  return pick(p, 'displayName') || p.username || '';
}

export function readRowStatus(row, fmt) {
  if (!row || row.state === 'unread') return t('okumadı', 'not read');
  const when = typeof fmt === 'function' ? fmt(row.at) : String(row.at);
  return row.state === 'stale'
    ? t('önceki sürümü okudu · {time}', 'read an earlier version · {time}', { time: when })
    : t('okudu · {time}', 'read · {time}', { time: when });
}

// "Ben kimim" penceresindeki tek satir (yalniz delege; gozlemci ve Kriz Masasi sayilmaz)
export function whoAmIReadsLine(role) {
  if (role !== 'delegate') return null;
  return t('Kriz Masası bültenleri hangi tarafın okuduğunu görür. Bir bülten Gelişmeler panelinde ekranınızda birkaç saniye görününce tarafınız okumuş sayılır; diğer taraflar bunu görmez.',
    'The Crisis Staff sees which parties have read each bulletin. A bulletin counts as read for your party once it has been on your screen in the Updates panel for a few seconds; other parties do not see this.');
}
