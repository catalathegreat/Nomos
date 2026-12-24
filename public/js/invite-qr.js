// Davet penceresinde QR kodu (SPEC-v14 5.2). Kurgusal Model BM kriz haritasi; zararsiz arayuz kodu.
// QR'a yalniz katilim adresi + komite kodu girer (inviteQrText). Sunum kipindeki QR dugmesi ve paneli present.js'te.
import { t, pick, getLang } from '/shared/i18n.js';
import { el, clear, modal, toast, escapeHtml } from './ui.js';
import { svgIcon } from './map.js';
import { store } from './store.js';
import { inviteQrText, qrKindPolicy, qrMarkup } from './invite-qr-core.js';

// figure.qr-fig: acik zeminli QR kutusu (role="img"), altinda yazili adres ve not; istenirse "Büyüt" dugmesi.
// Adres QR'a sigmazsa (271 bayttan uzun) kutu yerine not.
export function qrFigure(url, { size = 'md', zoom = true } = {}) {
  const fig = el(`figure.qr-fig${size === 'full' ? '.qr-fig-full' : ''}`);
  const svg = qrMarkup(url);
  if (!svg) {
    fig.append(el('p.qr-note', {}, t('Adres QR kodu için çok uzun; adresi elle paylaşın.', 'The address is too long for a QR code; share it by hand.')));
    return fig;
  }
  fig.append(
    el('div.qr-box', {
      role: 'img',
      'aria-label': t('Katılım adresinin QR kodu: {url}. Şifre koda girmez.', 'QR code of the join address: {url}. The password is not in the code.', { url }),
      html: svg,
    }),
    el('figcaption.qr-cap', {}, el('span.mono', { lang: 'en', dir: 'ltr' }, url)),
    el('p.qr-note', {}, t('QR yalnız adresi ve katılım kodunu taşır; kullanıcı adı ve şifre koda girmez.',
      'The QR holds only the address and the join code; the username and password are not in it.')));
  if (zoom) {
    fig.append(el('button.btn.sm.qr-zoom', { type: 'button', onclick: () => { openQrFull(url); } },
      svgIcon('expand'), ` ${t('Büyüt', 'Enlarge')}`));
  }
  return fig;
}

const holders = new WeakMap(); // adres kutusu -> ardindaki QR tutucusu

// joinAddressBlock'un doldurdugu kutuya QR ekler. Figur aria-live kutusunun ICINE degil hemen ARDINA girer
// (SPEC-v14 5.2, elestiri K-10): yoksa ekran okuyucu adresi iki kez okur. Oteki ag adresi satirlarina "QR" gecis
// dugmesi gelir. Yalniz localhost ise QR cizilmez, iki dilli not cikar.
export function attachInviteQr(box, info, code) {
  if (!box || !info) return;
  const old = holders.get(box);
  if (old) old.remove();
  for (const b of [...box.querySelectorAll('button.qr-pick')]) b.remove();
  if (!box.parentNode) return;
  if (!qrKindPolicy(info.primaryKind).show) {
    const note = el('p.qr-note.qr-local', {}, t('Bu adres yalnız bu bilgisayarda açılır; telefonlar okuyamayacağı için QR gösterilmiyor.',
      'This address opens only on this computer; no QR is shown because phones cannot open it.'));
    box.after(note);
    holders.set(box, note);
    return;
  }
  const holder = el('div.qr-holder');
  box.after(holder);
  holders.set(box, holder);
  const show = (url) => { clear(holder); holder.append(qrFigure(url)); };
  const primary = inviteQrText(info.primary, code);
  show(primary);
  const others = Array.isArray(info.others) ? info.others : [];
  if (!others.length) return;
  const rows = [
    [box.querySelector('.join-addr-main'), primary],
    ...[...box.querySelectorAll('.join-addr-alt')].map((row, i) => [row, others[i] ? inviteQrText(others[i], code) : null]),
  ].filter(([row, url]) => row && url);
  const picks = [];
  for (const [row, url] of rows) {
    const b = el('button.btn.sm.qr-pick', {
      type: 'button',
      'aria-pressed': url === primary ? 'true' : 'false',
      title: t('QR kodu bu adresi göstersin', 'Show this address in the QR code'),
      'aria-label': t('Bu adresin QR kodunu göster', 'Show the QR code of this address'),
      onclick: () => {
        for (const p of picks) p.setAttribute('aria-pressed', p === b ? 'true' : 'false');
        show(url);
      },
    }, 'QR');
    picks.push(b);
    row.append(b);
  }
}

// Tam ekran QR (ui.modal + extraClass): Esc, odak tuzagi ve acan ogeye donus modal'dan gelir.
export function openQrFull(url) {
  return modal({
    title: t('Katılım adresi', 'Join address'),
    body: qrFigure(url, { size: 'full', zoom: false }),
    extraClass: 'qr-full',
    actions: [
      { label: t('Kapat', 'Close'), value: null },
      { label: t('Yazdır', 'Print'), kind: 'primary', onClick: () => { printQr(url); return false; } },
    ],
  });
}

// Tek sayfa yazdirma: printCreds'teki gizli iframe kalibi. Yeni pencere acilmaz, iframe'e betik yazilmaz.
export function printQr(url) {
  const svg = qrMarkup(url);
  if (!svg) { toast(t('Adres QR kodu için çok uzun; adresi elle paylaşın.', 'The address is too long for a QR code; share it by hand.'), 'error'); return; }
  const s = store.raw && store.raw.session;
  const sname = s ? pick(s, 'name') : '';
  let joinCode = '';
  try { joinCode = new URL(url).searchParams.get('code') || ''; } catch { joinCode = ''; }
  const docTitle = t('Katılım adresi · {name}', 'Join address · {name}', { name: sname || 'Zorby Map' });
  const html = `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><title>${escapeHtml(docTitle)}</title>
<style>
  body{font-family:system-ui,sans-serif;margin:15mm;color:#000;background:#fff;text-align:center}
  .brand{font:700 10pt ui-monospace,Consolas,monospace;letter-spacing:.2em}
  h1{font-size:18pt;margin:2mm 0 6mm}
  .qr{width:90mm;margin:0 auto 6mm}
  .qr svg{display:block;width:100%;height:auto}
  .url{font:700 13pt ui-monospace,Consolas,monospace;word-break:break-all;margin:0 0 4mm}
  .code{font:700 26pt ui-monospace,Consolas,monospace;letter-spacing:.2em;margin:0 0 6mm}
  .note{font-size:10pt;color:#333;margin:0}
</style></head><body>
<div class="brand">ZORBY MAP</div>
<h1>${escapeHtml(sname)}</h1>
<div class="qr">${svg}</div>
<p class="url">${escapeHtml(url)}</p>
${joinCode ? `<p class="code">${escapeHtml(joinCode)}</p>` : ''}
<p class="note">${escapeHtml(t('Kullanıcı adı ve şifre Kriz Masasından alınır; QR koda girmez.', 'The username and password come from the Crisis Staff; they are not in the QR code.'))}</p>
</body></html>`;
  const frame = el('iframe', { style: { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' }, 'aria-hidden': 'true', class: 'qr-print-frame' });
  document.body.append(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    // odak burada okunur: pencere dugmesi islem surerken kilitliydi, modal odagi ona simdi geri vermis olur
    const back = document.activeElement;
    try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { toast(t('Yazdırma açılamadı', 'Printing could not be opened'), 'error'); }
    // odak cercevede kalirsa Esc pencereye ulasmaz: yazdirma penceresi kapaninca odak basilan dugmeye doner
    try { if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
    setTimeout(() => frame.remove(), 60000);
  }, 250);
}
