// Zorby Map: kurgusal Model BM kriz haritasi. Hesap menusunun kayit noktalari (SPEC-v17 2.2, K-9).
// Kollar main.js'e yazmadan hesap menusune satir ekler: sablon (A) ve kronoloji (C) 'file' grubuna. main.js iki yerde
// yayar: Dosya grubunda "Proje dosyasini indir" satirindan sonra 'file', "Geri sayim" satirindan sonra 'committee'.
// SPEC-v18 K4: 'view' Gorunum grubunda "Altlik ayarlari" satirindan once (yazi boyutu; herkes gorur).
// Saglayici fn(info) popupMenu satir nesnelerinin dizisini doner; yanlis degerleri popupMenu zaten atlar.
//   info = { admin, viewing, presenting, connected }
// Hata atan ya da dizi donmeyen saglayici yok sayilir (public/js/contextmenu.js registerMenuRows kalibi).

const SECTIONS = ['file', 'committee', 'view'];
const providers = new Map(SECTIONS.map((s) => [s, []]));

// v23: kollar tembel yuklenir; hesap menusu bir kayittan once acildiysa acik menu yeni satiri gormezdi (Firefox
// duman s10). Kayit degisimi dinleyicilere duyurulur; main-account.js acik menuyu yeni satirlarla yeniden acar.
const listeners = new Set();

export function onAccountMenuRowsChange(cb) {
  if (typeof cb !== 'function') return () => {};
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function registerAccountMenuRows(section, fn) {
  if (!providers.has(section) || typeof fn !== 'function') return;
  providers.get(section).push(fn);
  for (const cb of [...listeners]) {
    try { cb(section); } catch (e) { console.error('[menu] hesap menusu dinleyicisi hata verdi', e); }
  }
}

export function accountMenuRows(section, info) {
  const list = providers.get(section);
  if (!list) return [];
  const out = [];
  for (const fn of list) {
    try {
      const rows = fn(info || {});
      if (Array.isArray(rows)) out.push(...rows);
    } catch (e) {
      console.error('[menu] hesap menusu saglayicisi hata verdi', e);
    }
  }
  return out;
}

// Acik hesap menusunun yeniden acilmasi. Iki durumda: tembel yuklenen bir kol satir kaydeder (onAccountMenuRowsChange) ya
// da ust cubuk hesap dugmesini yeniden cizer (main-topbar.js updateTopbar -> renderUserMenu; tam durum, profil ya da grup
// yamasi). Menu hep SON cizilen dugmenin acicisiyla acilir. Eskiden yeniden acma eski dugmeye bagliydi: girisin hemen
// ardindan dugme yeniden cizilip sonra bir satir kaydi gelince menu kapaniyor, eski dugme belgede olmadigi icin geri
// gelmiyordu (Firefox duman s10/s11 kararsizligi, v33 sonrasi duzeltme).
//   setOpener(fn): son cizimin acicisi; open(): onu cagirir (dugme tiki); opened(handle): popupMenu tutamagi ({ close, node }) ya da null
//   refresh(): menu aciksa kapatip guncel aciciyla yeniden acar; kapaliysa bir sey yapmaz. Doner: yeniden acildi mi.
export function menuReopener() {
  let cur = null;
  let opener = null;
  const isOpen = () => !!(cur && cur.node && cur.node.isConnected);
  return {
    setOpener(fn) { opener = typeof fn === 'function' ? fn : null; },
    open() { if (opener) opener(); }, // dugmenin tiki: hep son cizimin acicisi
    opened(handle) { cur = handle && handle.node ? handle : null; },
    isOpen,
    refresh() {
      if (!isOpen()) { cur = null; return false; }
      const h = cur;
      cur = null;
      h.close();
      if (opener) opener();
      return true;
    },
  };
}
