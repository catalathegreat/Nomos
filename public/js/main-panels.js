// Zorby Map: kurgusal Model BM kriz haritasi. Panel kayit tablosu (v19 ile public/js/main.js'ten tasindi). Sira ve
// yollar aynidir; tembel yukleme main-app.js enterApp icinde import(m.path) ile kalir (yollar bu klasore goredir). Zararsiz kod.

// ================================================================ uygulama kabugu

export const MODULES = [
  { key: 'countries', path: './countries.js', fn: 'initCountries', label: ['Ülkeler', 'Countries'] },
  { key: 'render', path: './render.js', fn: 'initRender', label: ['Öğe çizimi', 'Item rendering'] },
  { key: 'draw', path: './draw.js', fn: 'initDraw', label: ['Çizim araçları', 'Drawing tools'] },
  { key: 'inspector', path: './panels/inspector.js', fn: 'initInspector', label: ['Özellikler paneli', 'Properties panel'] },
  { key: 'layers', path: './panels/layers.js', fn: 'initLayersPanel', label: ['Harita paneli', 'Map panel'] },
  { key: 'profiles', path: './panels/profiles.js', fn: 'initProfilesPanel', label: ['Taraflar paneli', 'Parties panel'] },
  { key: 'war', path: './panels/war.js', fn: 'initWarPanel', label: ['Savaş paneli', 'War panel'] },
  { key: 'log', path: './panels/log.js', fn: 'initLogPanel', label: ['Geçmiş paneli', 'History panel'] },
  { key: 'updates', path: './panels/updates.js', fn: 'initUpdatesPanel', label: ['Gelişmeler paneli', 'Updates panel'] },
  // SPEC-v15 7: telefonda delege ve gozlemci icin alt sekme cubugu
  { key: 'bottombar', path: './bottombar.js', fn: 'initBottomBar', label: ['Alt sekme çubuğu', 'Bottom tab bar'] },
  { key: 'legend', path: './legend.js', fn: 'initLegend', label: ['Lejant', 'Legend'] },
  { key: 'battlefx', path: './battlefx.js', fn: 'initBattleFx', label: ['Çatışma animasyonu', 'Battle animation'] },
  { key: 'gamedate', path: './gamedate.js', fn: 'initGameDate', label: ['Oyun tarihi', 'Game date'] },
  // SPEC-v12 2: ust cubukta geri al / ileri al dugmeleri ve Ctrl+Z, Ctrl+Y kisayollari (yalniz Kriz Masasi)
  { key: 'undo', path: './undo.js', fn: 'initUndo', label: ['Geri al', 'Undo'] },
  // SPEC-v14: sunum ekrani, oturum saati ve geri sayim, haritayi yazdir
  { key: 'present', path: './present.js', fn: 'initPresent', label: ['Sunum ekranı', 'Presentation screen'] },
  { key: 'clock', path: './sessionclock.js', fn: 'initSessionClock', label: ['Oturum saati', 'Session clock'] },
  { key: 'print', path: './printmap.js', fn: 'initPrintMap', label: ['Yazdırma', 'Printing'] },
  // SPEC-v15 5: acilis gorunumu ("Benim bolgem") ve Kriz Masasinin kayitli gorunumleri
  { key: 'homeview', path: './homeview.js', fn: 'initHomeView', label: ['Görünümler', 'Views'] },
  // SPEC-v25: secim bekleyen kip; Esc'i coklu secimden once islesin diye (8.9) onun ustunde durur
  { key: 'pick', path: './pick.js', fn: 'initPick', label: ['Hedef ve yer seçme', 'Target and place picking'] },
  // SPEC-v16: coklu secim (kol A), kim duzenliyor (kol C), sunumu uzaktan yonetme (kol B)
  { key: 'multisel', path: './multisel.js', fn: 'initMultiSel', label: ['Çoklu seçim', 'Multiple selection'] },
  { key: 'multisel-panel', path: './panels/multisel-panel.js', fn: 'initMultiSelPanel', label: ['Çoklu seçim paneli', 'Multiple selection panel'] },
  { key: 'multisel-drag', path: './multisel-drag.js', fn: 'initMultiSelDrag', label: ['Kutu seçimi ve birlikte sürükleme', 'Box selection and group drag'] },
  { key: 'multisel-copy', path: './multisel-copy.js', fn: 'initMultiSelCopy', label: ['Çoklu çoğaltma ve yapıştırma', 'Multiple duplicate and paste'] },
  { key: 'presence', path: './presence.js', fn: 'initPresence', label: ['Kim düzenliyor', 'Who is editing'] },
  { key: 'present-remote', path: './present-remote.js', fn: 'initPresentRemote', label: ['Sunumu uzaktan yönetme', 'Remote presentation control'] },
  // SPEC-v17: sablon (kol A), tur oynaticisi (kol B), kronoloji (kol C). Yalniz kayit yapar, agir kod tembel yuklenir
  { key: 'template-menu', path: './io/template-menu.js', fn: 'initTemplateMenu', label: ['Şablon', 'Template'] },
  { key: 'roundplay-entry', path: './roundplay-entry.js', fn: 'initRoundPlayEntry', label: ['Kayıt oynatıcısı', 'Save point player'] },
  { key: 'chronicle', path: './chronicle.js', fn: 'initChronicle', label: ['Kronoloji', 'Chronicle'] },
  { key: 'textsize', path: './textsize.js', fn: 'initTextSize', label: ['Yazı boyutu', 'Text size'] }, // SPEC-v18 K4
  { key: 'notify', path: './notify.js', fn: 'initNotify', label: ['Bildirimler ve ses', 'Notifications and sound'] }, // v19 bildirim kolu
  // v19: son bilinen konum isaretleri (istihbarat acilisi geri alinirken birakilan donmus isaret)
  { key: 'lastseen', path: './lastseen.js', fn: 'initLastSeen', label: ['Son bilinen konum', 'Last known position'] },
  // SPEC-v25: bolme ve birlestirme (kol 2), komutanlik (kol 3), saldiri ve kisayollar (kol 4)
  { key: 'unit-actions', path: './unit-actions.js', fn: 'initUnitActions', label: ['Birlik eylemleri', 'Unit actions'] },
  { key: 'command-actions', path: './command-actions.js', fn: 'initCommandActions', label: ['Komutanlık eylemleri', 'Command actions'] },
  { key: 'command-tree', path: './panels/command-tree.js', fn: 'initCommandTree', label: ['Komutanlık ağacı', 'Command tree'] },
  { key: 'command-panel', path: './panels/command-panel.js', fn: 'initCommandPanel', label: ['Komutanlık paneli', 'Command panel'] },
  { key: 'commandlinks', path: './commandlinks.js', fn: 'initCommandLinks', label: ['Bağ çizgileri', 'Link lines'] },
  { key: 'attack', path: './attack.js', fn: 'initAttack', label: ['Saldırı', 'Attack'] },
  // SPEC-v41 3.3: "Takviye et" (birlik paneli ve coklu secim)
  { key: 'reinforce', path: './reinforce.js', fn: 'initReinforce', label: ['Takviye', 'Reinforcement'] },
  { key: 'shortcuts', path: './shortcuts.js', fn: 'initShortcuts', label: ['Klavye kısayolları', 'Keyboard shortcuts'] },
  // SPEC-v29 2.3: Hesap menusu > Komite "Sinirlari illere oturt" (eski komiteyi il tabanina gecirme)
  { key: 'border-fit', path: './border-fit.js', fn: 'initBorderFit', label: ['Sınır verisi', 'Border data'] },
  // SPEC-v35 4.2: ulke adlari; pencerenin kendisi (gov-dialog.js) ilk acilista iner (SPEC-v44 3.4)
  { key: 'gov-dialog', path: './gov-names.js', fn: 'initGovNames', label: ['Ülke durumu', 'Country status'] },
  // SPEC-v36 6.2, 6.5: etki gozu (harita dugmesi ve lejant satiri) ve etki bildirimi
  { key: 'eco-lens', path: './eco-lens.js', fn: 'initEcoLens', label: ['Etki gözü', 'Effect lens'] },
  { key: 'eco-notify', path: './eco-notify.js', fn: 'initEcoNotify', label: ['Etki bildirimi', 'Effect notifications'] },
  // SPEC-v41 4.5: isgal ve abluka isaretleri
  { key: 'siege-watch', path: './siege-watch.js', fn: 'initSiegeWatch', label: ['İşgal ve abluka', 'Occupation and blockade'] },
  { key: 'pocket', path: './pocket.js', fn: 'init', label: ['Çevrilen birlikler', 'Encircled units'] }, // SPEC-v46 O11
  // SPEC-v46 Y6: masaya "Ülkesine bağla" ve "Kasa ve bütçeyi doldur" onerileri
  { key: 'desk-asks', path: './desk-asks.js', fn: 'initDeskAsks', label: ['Öneriler', 'Suggestions'] },
  { key: 'held-watch', path: './held-watch.js', fn: 'initHeldWatch', label: ['İşgal altındaki iller', 'Occupied provinces'] }, // SPEC-v46 2
];

// SPEC-v44 3.4: delege ve gozlemcinin girisinde inmeyenler. DESK_ONLY yalniz Kriz Masasinda calisir (baslangic islevleri otekinde zaten
// bir sey yapmaz). ON_NEED otekilerde ilk gerektiginde iner: bir seye dokununca, sag tikta, kisayolda ya da cizim izni gelince
// (main-app.js watchNeed).
export const DESK_ONLY = new Set(['profiles', 'war', 'log', 'undo', 'present', 'present-remote', 'multisel', 'multisel-panel', 'multisel-drag',
  'multisel-copy', 'template-menu', 'roundplay-entry', 'attack', 'reinforce', 'border-fit', 'pocket', 'desk-asks']);
export const ON_NEED = new Set(['draw', 'inspector', 'print', 'pick', 'unit-actions', 'command-actions', 'command-panel', 'shortcuts']);
