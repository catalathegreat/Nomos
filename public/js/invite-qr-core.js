// Davet QR kodunun saf cekirdegi (SPEC-v14 5): DOM'suz, Node testinde yuklenir. Kurgusal Model BM kriz haritasi.
// Tek ice aktarimi /shared/qr.js (test/v14-davet-qr.test.js bunu sart kosar). present.js de bunlari kullanir.
import { qrEncodeBest, qrSvg } from '/shared/qr.js';

// QR'in tasidigi tek metin: katilim adresi + komite kodu. Sifre, kullanici adi ve jeton ASLA girmez.
// Imza bilerek iki parametreli; fazladan arguman yok sayilir. Tabanda sorgu ya da parca varsa atilir (koken disinda
// bir sey QR'a giremez). Temiz tabanda (joinInfo sondaki '/' isaretini zaten siler) sonuc map.js joinUrl ile aynidir.
export function inviteQrText(base, code) {
  const origin = String(base || '').split(/[?#]/)[0].replace(/\/+$/, '');
  return `${origin}/?code=${encodeURIComponent(code || '')}`;
}

// joinInfo().primaryKind icin karar. 'local' (yalniz bu bilgisayar): telefon acamaz, QR cizilmez.
export function qrKindPolicy(kind) {
  return { show: kind !== 'local' };
}

// Doner: '<svg' ile baslayan dizgi ya da (metin bos ya da 271 bayttan uzunsa) bos dizgi. Her temada acik zemin,
// koyu modul; sessiz bolge SVG'nin icinde. Cikti yalniz sayi ve sabit oznitelik tasir, innerHTML ile basilabilir.
export function qrMarkup(text, { quiet = 4 } = {}) {
  if (typeof text !== 'string' || !text) return '';
  const qr = qrEncodeBest(text);
  if (!qr) return '';
  return qrSvg(qr, { quiet, light: '#ffffff', dark: '#000000', className: 'qr-svg' });
}
