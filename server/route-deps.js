// Zorby Map: kurgusal Model BM kriz haritasi. Rota modullerinin ortak yardimcilari (SPEC-v17 2.1, U-10, U-11).
// Yeni sunucu modulleri (server/template.js, server/round-read.js, server/chronicle.js) routes.js'i ice aktarmaz;
// ihtiyaclarini createRoutes kapanisindaki deps nesnesinden alir. Bu dosya da routes.js'i ice aktarmaz: HttpError
// cagirandan gelir (dongu olmasin).

// Disa aktarma yuvasinin durumu: { running, sessions }. Proje dosyasi (/export) ve sablon (SPEC-v17 A) ayni yuvayi
// paylasir: oturum basina ayni anda tek indirme, sunucu genelinde en fazla `parallel`.
export function createExportState() {
  return { running: 0, sessions: new Set() };
}

// 503 metinleri cagirana gore (v17 acik nokta R1-3): yuva ortaktir ama sablon isteyen "proje dosyasi" metnini gormez.
// Her kayit: { same: [tr, en] (ayni komitede bir indirme suruyor), busy: [tr, en] (sunucu geneli sinir) }
export const EXPORT_SLOT_TEXT = Object.freeze({
  project: Object.freeze({
    same: ['Bu komitenin proje dosyası şu anda hazırlanıyor. İndirme bitince yeniden deneyin.',
      "This committee's project file is being prepared right now. Try again when the download finishes."],
    busy: ['Sunucu başka proje dosyaları hazırlıyor. Biraz sonra yeniden deneyin.',
      'The server is preparing other project files. Try again shortly.'],
  }),
  template: Object.freeze({
    same: ['Bu komiteden bir dosya şu anda hazırlanıyor; bitince yeniden deneyin.',
      'A file from this committee is being prepared right now; try again when it finishes.'],
    busy: ['Sunucu başka dosyalar hazırlıyor; biraz sonra yeniden deneyin.',
      'The server is preparing other files; try again shortly.'],
  }),
});

// Yuvayi alir. Doluysa iki dilli 503 HttpError atar, degilse release() doner (birden cok cagri zararsiz).
//   state    createExportState() nesnesi
//   sid      oturum kimligi
//   opts     { parallel, HttpError, what } (routes.js lim.exportParallel ve kendi HttpError sinifini verir). what:
//            'project' (varsayilan, /export'un bugunku metinleri) ya da 'template' (sablon indirme); bilinmeyen deger
//            varsayilana duser
export function exportSlot(state, sid, { parallel = 2, HttpError, what = 'project' } = {}) {
  const Err = HttpError || DefaultHttpError;
  const text = Object.prototype.hasOwnProperty.call(EXPORT_SLOT_TEXT, what) ? EXPORT_SLOT_TEXT[what] : EXPORT_SLOT_TEXT.project;
  if (state.sessions.has(sid)) {
    throw new Err(503, text.same[0], text.same[1], { 'Retry-After': '10' });
  }
  if (state.running >= parallel) {
    throw new Err(503, text.busy[0], text.busy[1], { 'Retry-After': '10' });
  }
  state.running++;
  state.sessions.add(sid);
  let done = false;
  return function release() {
    if (done) return;
    done = true;
    state.running--;
    state.sessions.delete(sid);
  };
}

// HttpError verilmezse (yalniz testler) ayni alanlari tasiyan sade hata
class DefaultHttpError extends Error {
  constructor(status, message, messageEn, headers) {
    super(message);
    this.status = status;
    this.messageEn = messageEn || message;
    this.headers = headers;
  }
}
