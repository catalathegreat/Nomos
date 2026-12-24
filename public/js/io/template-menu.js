// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 A: "Sablon dosyasi indir" menu kaydi (istemci girisi).
// registerAccountMenuRows('file', fn) ile hesap menusunun Dosya grubuna "Proje dosyasini indir" satirindan hemen sonra
// satir ekler. Gorunurluk: info.admin && !info.viewing (U-9; viewing = store.isViewingAs(): taraf gozu, sunum, tur
// onizlemesi). Agir pencere kodu (io/template.js) yalniz tiklaninca import() ile yuklenir.
// Init islevi her durumda hata atmamali (MODULES sozlesmesi); iki kez cagrilsa da satir bir kez kaydedilir.
import { registerAccountMenuRows } from '../account-menu.js';
import { t } from '/shared/i18n.js';

let ctxRef = null;
let registered = false;

// Saf: menu satirlari (popupMenu bicimi). open: tiklaninca cagrilan islev
// v17 duzeltme R2-4: baglanti yokken pasif ve nedeni yazili (Kronoloji satiri gibi); connected verilmezse acik sayilir
export function templateMenuRows(info, open) {
  const i = info || {};
  const offline = i.connected === false;
  return [i.admin === true && !i.viewing && {
    label: t('Şablon dosyası indir (.zorby)…', 'Download template file (.zorby)…'),
    icon: 'save',
    hint: t('girişler hariç', 'no sign-ins'),
    disabled: offline,
    title: offline
      ? t('Bağlantı yokken şablon hazırlanamaz', 'The template cannot be prepared while offline')
      : t('Bu komitenin haritasından yeni komite açmak için; girişler, günlük ve kayıt noktaları gelmez.',
        "For opening a new committee from this committee's map; sign-ins, log and save points are not included."),
    onClick: () => setTimeout(open, 0),
  }];
}

export function openTemplateExport() {
  return import('./template.js')
    .then((m) => m.exportTemplateDialog(ctxRef))
    .catch((e) => {
      console.error('[sablon] pencere acilamadi', e);
      import('../ui.js').then((ui) => ui.toast(t('Şablon penceresi açılamadı', 'The template window could not be opened'), 'error')).catch(() => {});
    });
}

export function initTemplateMenu(c) {
  if (!c || !c.store) return;
  ctxRef = c;
  if (registered) return;
  registered = true;
  registerAccountMenuRows('file', (info) => templateMenuRows(info, openTemplateExport));
}
