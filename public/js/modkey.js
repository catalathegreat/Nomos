// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Degistirici tusun gorunen adi (docs/SPEC-v25.md 8.4,
// 8.5): butun ipuclari ve bildirimler bunu kullanir. Yaprak modul (ice aktarmasi yok); shortcuts.js yeniden disa aktarir.

export function isMac() {
  const nav = globalThis.navigator || {};
  return /Mac|iPhone|iPad/.test((nav.userAgentData && nav.userAgentData.platform) || nav.platform || nav.userAgent || '');
}

// "Ctrl+" ya da Mac'te "⌘"
export function modLabel() {
  return isMac() ? '⌘' : 'Ctrl+';
}

// SPEC-v25 8.3 "Tek tuslu kisayollar": tarayici basina; kapaliyken harf, rakam, / + - ? ve okla kaydirma calismaz (WCAG 2.1.4)
const SINGLE_KEY = 'zorby.singleKeys';
export function singleKeysOn() {
  try { return localStorage.getItem(SINGLE_KEY) !== 'off'; } catch { return true; }
}
export function setSingleKeys(on) {
  try { if (on) localStorage.removeItem(SINGLE_KEY); else localStorage.setItem(SINGLE_KEY, 'off'); } catch { /* yerel depo kapali */ }
}
