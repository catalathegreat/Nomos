// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 2.5 (D-21): hesap menusu > Yardım > "Nasıl yapılır?".
// Her kart bir is: uc kisa adim ve "Göster". "Göster" yalniz ilgili yeri acar ya da isaretler; hicbir sey yazmaz. Masada 10, delegede 4 kart
// (gozlemcide ulkesi olmadigi icin 3). Telefonda kartlar kapali baslar. Pencere hesap menusunden gec yuklenir (main-account.js).
import { store } from './store.js';
import { el, modal } from './ui.js';
import { svgIcon } from './map.js';
import { t } from '/shared/i18n.js';

const narrow = () => !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
const tab = (key) => store.emit('openLeftTab', key);
// Aranan dugme panel cizilince gelir: kisa sure beklenir, ortaya kaydirilir ve bir sure cerceveyle isaretlenir
export async function pointAt(selector, { tries = 20, focus = true } = {}) {
  for (let i = 0; i < tries; i++) {
    const n = document.querySelector(selector);
    if (n && n.getClientRects().length) {
      n.scrollIntoView({ block: 'center' });
      if (focus) n.focus({ preventScroll: true });
      document.querySelectorAll('.hw-here').forEach((x) => x.classList.remove('hw-here')); // onceki kartin isareti
      mark(selector, n);
      return true;
    }
    await new Promise((r) => { setTimeout(r, 60); });
  }
  return false;
}
// Isaret 3 sn durur. Panel bu arada yeniden cizilirse (sekme yeni acildi, katman listesi gec geldi) isaretli dugum DOM'dan duser:
// isaret yeni dugume tasinir (v51: "Katmanlari sirala" kartinin isareti tutamak yeniden kurulunca kayboluyordu)
const MARK_MS = 3000;
let marking = null; // onceki kartin izleyicisi: yeni kart onu durdurur
function mark(selector, first) {
  if (marking) clearInterval(marking);
  let n = first;
  n.classList.add('hw-here');
  const t0 = Date.now();
  const iv = setInterval(() => {
    if (Date.now() - t0 >= MARK_MS) { clearInterval(iv); if (marking === iv) marking = null; n.classList.remove('hw-here'); return; }
    if (n.isConnected) return;
    const next = document.querySelector(selector);
    if (next && next.getClientRects().length) { n = next; n.classList.add('hw-here'); }
  }, 50);
  marking = iv;
}
async function world() {
  tab('updates');
  (await import('./world-panel.js')).openWorld();
  return pointAt('.wld-section .hist-toggle');
}
const inTab = (key, selector) => () => { tab(key); return pointAt(selector); };
const PRIMARY = '.zm-pane-actions .btn.primary';

export function deskCards() {
  return [
    { key: 'countries', icon: 'flag', title: t('Ülkeleri kur', 'Set up the countries'), run: async () => (await import('./gov-dialog.js')).openSetupMany(), steps: [
      t('"Ülkeleri kur" penceresinde ülkeleri işaretleyin.', 'Tick the countries in the "Set up the countries" window.'),
      t('"Gerçek veri"yi ya da hazır bir tipi seçin.', 'Choose "Real data" or a ready type.'),
      t('Kurun: nüfus, ekonomi ve istikrar hazır gelir.', 'Set them up: population, economy and stability come ready.')] },
    { key: 'party', icon: 'users', title: t('Taraf ekle, delegeyi çağır', 'Add a party, invite the delegate'), run: inTab('profiles', `#panel-profiles ${PRIMARY}`), steps: [
      t('Taraflar sekmesinde "Taraf ekle"ye basıp adını yazın.', 'In the Parties tab press "Add party" and write its name.'),
      t('Girişi ve şifresi hazır gelir. Ülkesini o ülkenin durumunda "Kim oynuyor?" satırından seçin.', 'Its sign-in and password come ready. Choose its country in the status of that country, under "Who plays it?".'),
      t('Üstteki "Davet et" ile kodu ya da QR kodunu paylaşın.', 'Share the code or the QR code with "Invite" at the top.')] },
    { key: 'unit', icon: 'marker', title: t('Haritaya birlik koy', 'Put a unit on the map'), run: async () => {
      if (narrow()) document.body.classList.add('left-collapsed');
      (await import('./draw.js')).requestTool('marker');
      return true;
    }, steps: [
      t('İşaret aracını seçip haritada bir yere tıklayın.', 'Pick the marker tool and click a spot on the map.'),
      t('İkonu ve tarafını seçin.', 'Choose the icon and its party.'),
      t('Birliğin türünü ve sayısını seçin. Aylık giderini tarafının ülkesi öder; panelden değişir.', 'Choose the type and number of the unit. The country of its party pays its monthly cost; change that in the panel.')] },
    { key: 'land', icon: 'polygon', title: t('Toprak ver, yeni ülke kur', 'Give land, set up a new country'), run: async () => {
      if (narrow()) document.body.classList.add('left-collapsed');
      return pointAt('.tool-btn[data-tool="borders"]');
    }, steps: [
      t('Haritanın üstündeki "Sınırlar" menüsünden "İl aktar"ı ya da "Yeni ülke kur"u açın.', 'Open "Transfer provinces" or "Set up a new country" in the "Borders" menu above the map.'),
      t('İlleri seçin, alıcıyı seçin ya da yeni ülkenin adını yazın.', 'Pick the provinces, then choose the receiver or type the name of the new country.'),
      t('Yayınlayın: nüfus, ekonomi ve borç toprakla birlikte geçer.', 'Publish it: population, economy and debt go with the land.')] },
    { key: 'battle', icon: 'shield', title: t('Çatışma çıkar', 'Start a battle'), run: inTab('war', `#panel-war ${PRIMARY}`), steps: [
      t('Birliğe sağ tıklayıp "Çatışma başlat…"ı ya da Savaş sekmesinde "Yeni çatışma"yı seçin.', 'Right-click a unit and choose "Start a battle…", or "New battle" in the War tab.'),
      t('İki yanı seçin, "Simüle et"e basın.', 'Choose the two sides and press "Simulate".'),
      t('Raporu okuyun, sonuçları haritaya uygulayın.', 'Read the report and apply the results to the map.')] },
    { key: 'news', icon: 'bell', title: t('Haber yayınla', 'Publish the news'), run: inTab('updates', '#panel-updates .upd-text'), steps: [
      t('Gelişmeler sekmesinde metni yazın ya da görsel ekleyin.', 'Write the text or add an image in the Updates tab.'),
      t('İsterseniz kaynağını seçin: gazete, BM, sızıntı.', 'Choose its source if you like: newspaper, UN, leak.'),
      t('Kimlerin göreceğini seçip yayınlayın.', 'Choose who can see it and publish.')] },
    { key: 'date', icon: 'roundEnd', title: t('Tarihi ilerlet', 'Advance the date'), run: async () => (await import('./roundend.js')).openRoundEnd(), steps: [
      t('Haritadaki tarihe dokunun ya da hesap menüsünden "Tarihi ilerlet…"i açın.', 'Tap the date on the map or open "Advance the date…" in the account menu.'),
      t('Kaç gün ya da ay geçeceğini seçin.', 'Choose how many days or months pass.'),
      t('Ülkelerin kasası işler, günü gelen işler "Yaklaşan işler"de çıkar.', 'Country treasuries move and tasks that are due appear in "Upcoming tasks".')] },
    { key: 'pact', icon: 'link', title: t('Ateşkes ya da anlaşma yap', 'Make a ceasefire or agreement'), run: async () => (await import('./pacts-dialog.js')).openPactDialog(), steps: [
      t('Gelişmeler sekmesinde "Anlaşmalar ve kararlar"ı açın.', 'Open "Agreements and decisions" in the Updates tab.'),
      t('Türünü seçin, kimler arasında olduğunu işaretleyin.', 'Choose its kind and mark the sides.'),
      t('Yürürlüğe koyun: taraf ilişkisi aynı anda değişir.', 'Put it into force: the relation of the sides changes at once.')] },
    // v51: katmanlarin ve ogelerin sirasi (sahip bulamamisti); "Göster" ilk katmanin tutamagini isaretler
    { key: 'layers', icon: 'layers', title: t('Katmanları sırala', 'Arrange the layers'), run: inTab('layers', '#layers-host .layer-grip'), steps: [
      t('Harita sekmesinde "+ Katman" ile ekleyin; yeni katman listenin en altına gelir.', 'Add one with "+ Layer" in the Map tab; a new layer goes to the bottom of the list.'),
      t('Katmanı ya da öğeyi soldaki ⋮⋮ tutamağından sürükleyin. ⋯ menüsündeki "En üste taşı" da olur; katmanın başlığına ya da öğenin satırına tıklayıp Alt+↑ / Alt+↓ bir adım taşır.', 'Drag a layer or an item by the ⋮⋮ grip on its left. "Move to top" in the ⋯ menu also works; click the header of a layer or the row of an item, then Alt+↑ / Alt+↓ moves it one step.'),
      t('Üst üste binen alan ve çizgilerden listede üstteki katmanınki haritada üstte çizilir.', 'Where areas and lines overlap, the one from the layer higher in the list is drawn on top.')] },
    { key: 'save', icon: 'history', title: t('Kaydet ve geri al', 'Save and undo'), run: inTab('log', '#panel-log .re-head-actions button'), steps: [
      t('Ctrl+Z ya da üstteki ok son işlemi geri alır.', 'Ctrl+Z or the arrow at the top undoes the last step.'),
      t('Önemli anda Geçmiş sekmesinden kayıt noktası alın.', 'At a key moment take a save point in the History tab.'),
      t('Listeden eski bir kayda dönebilir ya da onu oynatabilirsiniz.', 'You can return to an earlier save in the list or play it.')] },
  ];
}

// mine: delegenin ulkesi (main-topbar.js myCountryOwner) ya da ''
export function delegateCards(mine = '') {
  return [
    mine && { key: 'mine', icon: 'flag', title: t('Ülkene bak', 'Look at your country'), run: async () => (await import('./main-topbar.js')).openMyCountry(mine), steps: [
      t('Üstteki "Ülkem" düğmesine basın.', 'Press "My country" at the top.'),
      t('Kadranlar kasayı, istikrarı ve enflasyonu gösterir.', 'The dials show the treasury, stability and inflation.'),
      t('Değerin yanındaki "?" onu neyin artırıp azalttığını yazar.', 'The "?" next to a value tells what raises and lowers it.')] },
    { key: 'world', icon: 'globe', title: t('Öteki ülkelere bak', 'Look at the other countries'), run: world, steps: [
      t('Gelişmeler sekmesinde "Dünya"yı açın.', 'Open "World" in the Updates tab.'),
      t('Bir ülkeye dokunun: harita oraya gider, durumu açılır.', 'Tap a country: the map goes there and its status opens.'),
      t('"Kurlar" paraların değerini gösterir.', '"Exchange rates" shows the value of currencies.')] },
    { key: 'read', icon: 'bell', title: t('Haberleri izle', 'Follow the news'), run: inTab('updates', '#panel-updates .upd-feed-section .zm-sec-label'), steps: [
      t('Yeni haber gelince Gelişmeler sekmesinde sayı çıkar.', 'When news arrives a number shows on the Updates tab.'),
      t('"Haritada göster" haberin yerine götürür.', '"Show on map" takes you to the place of the news.'),
      t('Ses ve bildirim ayarı hesap menüsündedir.', 'Sound and notifications are set in the account menu.')] },
    { key: 'map', icon: 'map', title: t('Haritayı oku', 'Read the map'), run: async () => {
      if (await pointAt('.zm-legend:not([hidden]) .legend-head', { tries: 3 })) return true;
      return inTab('layers', '#left-tab-layers')();
    }, steps: [
      t('Bir ikona dokunun: paneli adını ve kendi birliğinizse tarafınızı yazar.', 'Tap an icon: the panel shows its name, and your party if the unit is yours.'),
      t('Lejant, adı açık tarafların rengini gösterir.', 'The legend shows the colors of the parties whose names are public.'),
      t('Görmediğiniz birlik size açılmamıştır; Kriz Masasına sorabilirsiniz.', 'A unit you cannot see has not been shared with you; you can ask the Crisis Staff.')] },
  ].filter(Boolean);
}

function cardNode(c, open, close) {
  return el(`details.hw-card`, { open, dataset: { howto: c.key } },
    el('summary.hw-title', {}, svgIcon(c.icon), el('span', {}, c.title), svgIcon('caretDown', 'hw-caret')),
    el('ol.hw-steps', {}, ...c.steps.map((s) => el('li', {}, s))),
    el('button.btn.sm.hw-show', { type: 'button', 'aria-label': t('{x}: göster', '{x}: show me', { x: c.title }), onclick: () => close(c) }, t('Göster', 'Show me')));
}

export async function openHowTo() {
  const desk = store.isAdmin() && !store.isViewingAs();
  const mine = desk ? '' : (await import('./main-topbar.js')).myCountryOwner();
  const cards = desk ? deskCards() : delegateCards(mine);
  let done = null;
  const body = el('div.hw-grid', {}, ...cards.map((c, i) => cardNode(c, !narrow() || !i, (x) => done(x))));
  const pick = await modal({
    title: t('Nasıl yapılır?', 'How do I do it?'), body, wide: true, extraClass: 'hw-modal', autoFocusInput: false,
    onOpen: (m) => { done = (c) => m.close(c); },
  });
  if (pick && pick.run) setTimeout(() => { Promise.resolve(pick.run()).catch((e) => console.error('[howto] yer acilamadi', e)); }, 0);
}
