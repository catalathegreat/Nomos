// Sunum kipi basligindaki yuvalar (SPEC-v14 3.2). Kurgusal Model BM kriz haritasi; zararsiz arayuz kodu.
// Sunum ekraninin sahibi present.js'tir; baska moduller (oturum saati gibi) sunuma kendi kutusunu koymaz, buraya bir
// saglayici kaydeder. present.js sunum acilinca yuvanin ogesiyle mount(el), kapaninca unmount() cagirir.
// Bu dosyanin ice aktarimi yoktur: present.js ve sessionclock.js birbirini ice aktarmadan anlasir.
const slots = new Map();
const listeners = new Set();

// name: 'clock' gibi kisa ad. provider: { mount(el), unmount() }. Ayni ada ikinci kayit oncekinin yerini alir.
export function registerPresentSlot(name, provider) {
  if (!name || !provider || typeof provider.mount !== 'function') return;
  slots.set(String(name), { mount: provider.mount, unmount: typeof provider.unmount === 'function' ? provider.unmount : () => {} });
  for (const fn of [...listeners]) { try { fn(String(name)); } catch (e) { console.error('[present-slots]', e); } }
}

export function presentSlot(name) {
  return slots.get(String(name)) || null;
}

// Yuva sonradan kaydedilirse (modul yukleme sirasi) haber verir. Doner: aboneligi kaldiran islev.
export function onPresentSlots(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}
