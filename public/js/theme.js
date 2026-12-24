// Tema sayfa cizilmeden ayarlanir (yanip sonme olmasin): kayitli secim, yoksa isletim sistemi.
// index.html'in basinda modul olmayan, ertelenmeyen betik olarak yuklenir. Eskiden satir ici betikti; icerik
// guvenlik politikasi (ZORBY_CSP=1, script-src 'self') satir ici betige izin vermedigi icin dosyaya tasindi (gece 16).
// SPEC-v18 K4: kisisel yazi boyutu da burada, ilk boyamadan once (yazi sicramasi yok). Gecerli degerler textsize.js
// UI_SCALES ve LABEL_SCALES ile ayni (test/v18-yazi-boyutu.test.js denetler); 1 ise oznitelik yazilmaz.
(function () {
  var theme = null;
  try { theme = localStorage.getItem('zorby.theme'); } catch (e) { theme = null; }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', theme);
  var scales = [['zorby.uiScale', 'data-ui-scale', ['1', '1.15', '1.3']], ['zorby.labelScale', 'data-label-scale', ['1', '1.25', '1.5']]];
  for (var i = 0; i < scales.length; i++) {
    var v = null;
    try { v = localStorage.getItem(scales[i][0]); } catch (e) { v = null; }
    if (v !== '1' && scales[i][2].indexOf(v) >= 0) document.documentElement.setAttribute(scales[i][1], v);
  }
})();
