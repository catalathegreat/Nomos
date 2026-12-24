// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v44 3.4: giristen sonra inen parcalar (delegenin ozellikler paneli, ulke penceresi, kur tahtasi).
// Tarayicilar inemeyen modulu bir daha istemez (Chrome, Firefox ve Safari'de denendi): baglanti koptugu anda yapilan ilk dokunus o parcayi
// sayfa yenilenene kadar oldururdu. Bu yuzden once sunucuya ulasilir, modul sonra istenir. Zararsiz arayuz kodu.
import { store } from './store.js';
import { toast, dropToast } from './ui.js';
import { asset } from './asset.js';
import { markLeaving, pageLeaving } from './leaving.js';
import { t } from '/shared/i18n.js';

const RETRY_MS = 3000;
const SLOT = 'late';

export const reloadAction = () => ({ label: t('Sayfayı yenile', 'Reload the page'), onClick: () => { markLeaving(); location.reload(); } });

// Sunucu yanit verene kadar bekler; bekleniyorsa bir kez soyler
export async function reach() {
  let told = false;
  for (;;) {
    try { if ((await fetch(asset('/img/favicon.svg'), { method: 'HEAD', cache: 'no-store' })).status < 500) break; } catch { /* baglanti yok */ }
    if (!told) {
      told = true;
      toast(t('Bağlantı yok: burası bağlantı gelince açılacak.', 'No connection: this will open when the connection is back.'), 'info', undefined, { slot: SLOT });
    }
    let off = null;
    await new Promise((done) => { off = store.on('connection', (on) => { if (on) done(); }); setTimeout(done, RETRY_MS); });
    off();
  }
  if (told) dropToast(SLOT);
}

// load: () => import(...). Yine de inemediyse (baglanti tam o anda koptu, guncelleme araya girdi) yenileme onerilir ve hata atilir
export async function bring(load) {
  await reach();
  try { return await load(); } catch (e) {
    if (!pageLeaving()) toast(t('Bu bölüm yüklenemedi.', 'This part could not be loaded.'), 'error', 15000, { slot: SLOT, action: reloadAction() });
    throw e;
  }
}
