// Zorby Map: Node.js surumu denetimi (v19 paket). Baslaticilar (Zorby Map Başlat.bat, .command, .sh) ve sunucu
// kurulum adimlari sunucuyu acmadan once bunu calistirir. Kural package.json "engines" ile ayni (test/v19-paket).
// Cikis kodu: 0 uygun, 1 eski. Dosya bilerek ES5: cok eski bir Node da ayristirip anlasilir bir ileti yazabilsin.
// Kullanim: node tools/node-surumu.cjs
'use strict';

var ENGINES = '^22.15.0 || >=23.5.0';

// "v24.1.0" ya da "24.1.0" -> true/false
function uygunMu(surum) {
  var m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(surum == null ? '' : surum));
  if (!m) return false;
  var ana = Number(m[1]);
  var ara = Number(m[2]);
  if (ana === 22) return ara >= 15;
  if (ana === 23) return ara >= 5;
  return ana >= 24;
}

module.exports = { uygunMu: uygunMu, ENGINES: ENGINES };

if (require.main === module) {
  var v = process.versions && process.versions.node;
  if (!uygunMu(v)) {
    console.log('');
    console.log('  Bu bilgisayardaki Node.js sürümü v' + v + '; Zorby Map için en az 22.15 gerekiyor (LTS sürümü yeter).');
    console.log('  The Node.js on this computer is v' + v + '; Zorby Map needs 22.15 or later (the LTS version is fine).');
    process.exit(1);
  }
}
