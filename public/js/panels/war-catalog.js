// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; "Hazir katalogdan ekle" penceresi (SPEC-v20 3).
// Yalniz Kriz Masasi. Savas sekmesinin Birlik katalogu bolumu ve ikonun birlik satiri seciciligi ("Katalogdan sec") bu
// modulu ilk tiklamada import() ile yukler; katalog verisi (public/data/katalog.json) de pencere ilk acilinca bir kez
// indirilir, uygulamanin ilk yuklemesine girmez. Sifirdan olusturma (Kategoriden baslat) ayni kalir; bu pencere ek bir
// yoldur. Ekleme mevcut unitType:create islemiyle yapilir (cok kayit tek istekte, unitTypes dizisi). Puanlar soyut oyun
// degeridir; eklenen tur sonradan Birlik katalogunda elle duzenlenir. Saf islevler war-catalog-core.js'te.
import { asset } from '../asset.js';
import { store } from '../store.js';
import { op } from '../api.js';
import { el, clear, modal, toast } from '../ui.js';
import { t, label } from '/shared/i18n.js';
import { UNIT_ATTRS, UNIT_CATEGORIES, UNIT_GROUPS, unitCategory } from '/shared/units.js';
import { LIMITS } from '/shared/schema.js';
import { fmtNum, categoryLabel } from '../unit-text.js';
import {
  BLOCS, SORTS, YEAR_MIN, YEAR_MAX, DEFAULT_FILTER, normalizeFilter, filterRecords, sortRecords, recordName, yearsText,
  originName, originOptions, addedMap, addPlan, capWarning, unitTypeFromRecord, primaryLabel, selectRecord,
  addAgain, rankText,
} from './war-catalog-core.js';

export const CATALOG_URL = '/data/katalog.json';
const SEARCH_DELAY_MS = 120;

let loading = null;
// Suzgec oturum boyunca hatirlanir (pencere yeniden acilinca ayni yerden devam); sunucuya ve depoya yazilmaz. SPEC-v42 3.2: ikondan
// acilan pencerenin suzgeci ayri hatirlanir, genel suzgeci bozmaz
const lastFilters = { general: { ...DEFAULT_FILTER }, icon: { ...DEFAULT_FILTER } };
let seq = 0;

// Katalog bir kez indirilir; hata olursa sonraki acilista yeniden denenir
export function loadCatalog(fetcher = (...a) => globalThis.fetch(...a)) {
  if (!loading) {
    loading = Promise.resolve()
      .then(() => fetcher(asset(CATALOG_URL), { headers: { Accept: 'application/json' } }))
      .then((res) => {
        if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 0}`);
        return res.json();
      })
      .then((data) => {
        if (!data || !Array.isArray(data.records) || !data.origins) throw new Error('format');
        return data;
      })
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}

function categorySelect(records, value, onChange) {
  const counts = new Map();
  for (const r of records) counts.set(r.category, (counts.get(r.category) || 0) + 1);
  const sel = el('select.input.sm', { dataset: { field: 'kat.category' }, onchange: () => onChange(sel.value) },
    el('option', { value: '' }, t('Hepsi ({n})', 'All ({n})', { n: records.length })),
    ...UNIT_GROUPS.map((g) => el('optgroup', { label: label(g) },
      ...UNIT_CATEGORIES.filter((c) => c.group === g.key && counts.get(c.key))
        .map((c) => el('option', { value: c.key }, `${label(c)} (${counts.get(c.key)})`)))));
  sel.value = value;
  if (sel.value !== value) sel.value = '';
  return sel;
}

function field(text, control, cls = '') {
  return el(`label.kat-f${cls}`, {}, el('span.kat-f-label', {}, text), control);
}

function yearBox(fieldKey, value, aria, onCommit) {
  const box = el('input.input.sm.kat-year', {
    type: 'number', min: String(YEAR_MIN), max: String(YEAR_MAX), step: '1', inputMode: 'numeric',
    placeholder: t('Hepsi', 'All'), dataset: { field: fieldKey }, 'aria-label': aria,
    oninput: () => onCommit(box.value, false),
    onchange: () => onCommit(box.value, true),
  });
  box.value = value === null ? '' : String(value);
  return box;
}

function detailBlock(rec, origins, id) {
  const cat = unitCategory(rec.category);
  const scores = (cat ? cat.attrs : Object.keys(rec.scores)).map((k) => el('div.kat-score', {},
    el('span', {}, label(UNIT_ATTRS[k]) || k), el('strong', {}, String(rec.scores[k] ?? ''))));
  const rangeText = cat && cat.fire === 'command' ? t('Komuta alanı', 'Command area')
    : cat && cat.fire === 'support' ? t('İkmal alanı', 'Supply area')
      : cat && cat.fire === 'jammer' ? t('Karıştırma alanı', 'Jamming area') : t('Yaklaşık menzil', 'Approximate range');
  const desc = t(rec.desc || rec.descEn || '', rec.descEn || rec.desc || '');
  return el('div.kat-detail', { id },
    desc ? el('p.kat-desc', {}, desc) : null,
    el('div.kat-facts', {},
      el('span', {}, `${categoryLabel(rec.category)} · ${originName(origins, rec.origin)} · ${yearsText(rec)}`),
      el('span', {}, t('Çarpan {m} · {r}: {km} km', 'Multiplier {m} · {r}: {km} km', { m: fmtNum(rec.multiplier, 2), r: rangeText, km: fmtNum(rec.rangeKm, 1) }))),
    el('div.kat-scores', {}, ...scores));
}

// Pencere. single: tek kayit secilir (radyo), eklenir ya da komitede varsa var olan tur kullanilir. Doner: tur kimlikleri
// (eklenen ya da kullanilan); vazgecilirse bos dizi. categories: yalniz bu kategorilerin kayitlari listelenir (SPEC-v22 3:
// ucak gemisinin hava grubu icin savas ucagi, helikopter ve IHA); suzgec hatirlanan kategoriyi bu durumda kullanmaz.
// SPEC-v42 3.2: category: pencere bu kategoriyle suzulu acilir ("Butun kategoriler" tek dokunus). create: false: tur eklenmez, secilen
// kayit doner (ikon koyma penceresi turu ikonla ayni islemde dogurur).
export async function openCatalogWindow({ single = false, categories = null, category = '', create = true, item = null } = {}) {
  const uid = `kat${++seq}`;
  const selected = new Set();
  const force = new Set(); // "yine de ekle" denen kayitlar
  const openRows = new Set();
  let data = null;
  let byId = new Map();
  let costOf = () => '';
  const memory = category ? 'icon' : 'general';
  // ikondan acilista arama ve ulke tasinmaz: eski arama o kategoride bos liste verirdi
  let filter = normalizeFilter({ ...lastFilters[memory], ...(category ? { category, q: '', origin: '' } : {}) });
  let searchTimer = 0;
  let ctxRef = null;

  const status = el('div.kat-status', { role: 'status', 'aria-live': 'polite' }, t('Hazır katalog yükleniyor…', 'Loading the ready catalog…'));
  const filters = el('div.kat-filters', { hidden: true });
  const count = el('div.kat-count', { 'aria-live': 'polite' });
  const allCats = el('button.btn.sm.kat-all', {
    type: 'button', dataset: { field: 'kat.all' }, hidden: true,
    onclick: () => {
      set({ category: '' });
      buildFilters();
      filters.querySelector('select').focus(); // dugme gizlendi: odak kaybolmasin
    },
  }, t('Bütün kategoriler', 'All categories'));
  const warn = el('div.kat-warn', { role: 'alert', hidden: true });
  const list = el('ul.kat-list', { 'aria-label': t('Hazır katalog kayıtları', 'Ready catalog records') });
  // Olcunun kisa ozeti acilir kutuda (depo yolu arayuze yazilmaz; barindirilan sunucuda belgeye arayuzden ulasilmaz)
  const note = el('div.kat-note', { hidden: true },
    el('p', {}, t('Puanlar oyun değeridir (0-100), gerçek teknik veri değildir. Eklenen türü sonradan Birlik kataloğunda değiştirebilirsiniz.',
      'Scores are game values (0-100), not real technical data. You can change an added type later in the Unit catalog.')),
    el('details.kat-how', {},
      el('summary', {}, t('Puanlar nasıl verildi?', 'How were the scores set?')),
      el('p', {}, t('Her kategori kendi ölçeğiyle puanlanır: o kategoride iyi bilinen birkaç sistem çapa alınır, öteki kayıtlar onlara göre yerleştirilir. Batı ve Doğu aynı ölçekle puanlanır.',
        'Each category has its own scale: a few well-known systems in that category serve as anchors and the other records are placed against them. West and East use the same scale.')),
      el('p', {}, t('Savaş değeri, puanların kategori ağırlıklarıyla ortalamasının çarpanla çarpımıdır. Sıra kategori içindedir; klasman (S, A, B, C, D, E) değer bandıdır. Menzil yaklaşıktır.',
        'Combat value is the weighted average of the scores for the category, times the multiplier. Rank is within the category; class (S, A, B, C, D, E) is a value band. Range is approximate.'))));
  const body = el(`div.kat${single ? '.single' : ''}`, {}, status, filters, note, el('div.kat-top', {}, count, allCats), warn, list);

  const existing = () => store.raw.unitTypes || [];
  const selectedRecords = () => [...selected].map((id) => byId.get(id)).filter(Boolean);
  const primary = () => (ctxRef ? ctxRef.box.querySelector('.modal-foot .btn.primary') : null);

  function paintFoot() {
    const btn = primary();
    const plan = addPlan(selectedRecords(), existing(), force);
    const w = capWarning(existing().length, plan.toAdd.length);
    warn.textContent = w;
    warn.hidden = !w;
    if (!btn) return;
    btn.textContent = primaryLabel(create ? single : 'pick', selectedRecords(), existing(), force);
    btn.disabled = !selected.size || !!w;
  }

  // Satira basmak secer (SPEC-v42 3.1). Tek secimde ayrintiyi da acar ve "Ekle" hazir olur; cift tiklama ya da Enter ekler. Cok secimde
  // ayrinti sagdaki kucuk dugmede. Dugumler yerinde boyanir: cift tiklamanin ikinci tiki ayni dugume duser, odak kaybolmaz
  const rows = new Map(); // kayit kimligi -> { li, main, paint }
  function rowOf(rec) {
    const id = `${uid}-${rec.id}`;
    const name = recordName(rec);
    const toggleDetail = () => {
      if (openRows.has(rec.id)) openRows.delete(rec.id); else openRows.add(rec.id);
      paint();
    };
    const enterAdds = (e) => {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      if (!selected.has(rec.id)) pickRow(rec, true);
      confirm();
    };
    const check = el('input.kat-check', {
      type: single ? 'radio' : 'checkbox', name: single ? `${uid}-pick` : undefined,
      dataset: { id: rec.id }, 'aria-label': t('{name} seç', 'Select {name}', { name }),
      onchange: () => {
        if (single) openOnly(rec.id);
        pickRow(rec, single || check.checked);
      },
      onkeydown: single ? enterAdds : null,
    });
    const main = el('button.kat-main', {
      type: 'button', dataset: { id: rec.id },
      onclick: () => {
        if (single && !selected.has(rec.id)) openOnly(rec.id);
        else if (single || check.disabled) { toggleDetail(); return; }
        pickRow(rec, single || !check.checked);
      },
      onkeydown: single ? enterAdds : null,
    },
    // sira kategori icidir: kategori suzulmemisken meta satirinda kategori adiyla ("Tank #1"), suzulmusken sutunda
    filter.category ? el('span.kat-rank', { title: t('Kategori içindeki sıra', 'Rank within the category') }, rankText(rec, filter.category, categoryLabel)) : null,
    el('span.kat-name', {}, name),
    el('span.kat-meta', {}, [filter.category ? '' : rankText(rec, '', categoryLabel), originName(data.origins, rec.origin), yearsText(rec), costOf(rec)].filter(Boolean).join(' · ')),
    el('span.kat-klas', { title: t('Klasman {k}', 'Class {k}', { k: rec.klasman }) }, rec.klasman),
    el('span.kat-val', { title: t('Savaş değeri', 'Combat value') }, fmtNum(rec.value, 1)));
    const info = single ? null : el('button.icon-btn.kat-info', {
      type: 'button', 'aria-label': t('{name}: ayrıntı', '{name}: details', { name }), title: t('Ayrıntı', 'Details'), onclick: toggleDetail,
    });
    const li = el('li.kat-row', { dataset: { id: rec.id } }, el('div.kat-line', {}, el('label.kat-tick', {}, check), main, info));
    let below = [];
    function paint() {
      const again = force.has(rec.id);
      const isAdded = addedMap(existing()).has(rec.id);
      const open = openRows.has(rec.id);
      check.checked = selected.has(rec.id);
      check.disabled = !single && isAdded && !again;
      li.classList.toggle('open', open);
      li.classList.toggle('added', isAdded && !again);
      li.classList.toggle('on', selected.has(rec.id));
      const opener = info || main;
      opener.setAttribute('aria-expanded', open ? 'true' : 'false');
      opener.setAttribute('aria-controls', `${id}-d`);
      for (const n of below) n.remove();
      below = [isAdded ? el('div.kat-added', {},
        el('span.kat-added-tag', {}, again ? t('eklendi · yeniden eklenecek', 'added · will be added again')
          : single ? t('eklendi · komitedeki tür kullanılır', 'added · the committee type is used') : t('eklendi', 'added')),
        again || !create ? null : el('button.btn.sm.kat-again', {
          type: 'button', dataset: { id: rec.id },
          onclick: () => {
            repaintRows(addAgain(selected, force, rec.id, single), rec.id);
            paintCount();
            paintFoot();
          },
        }, t('Yine de ekle', 'Add anyway'))) : null,
      open ? detailBlock(rec, data.origins, `${id}-d`) : null].filter(Boolean);
      li.append(...below);
    }
    paint();
    rows.set(rec.id, { li, check, paint });
    return li;
  }

  function pickRow(rec, checked) {
    repaintRows(selectRecord(selected, force, rec.id, checked, single));
    paintCount();
    paintFoot();
  }

  // Tek secimde bir ayrinti acik durur; ustteki kapaninca basilan satir yerinden oynamasin diye kaydirma duzeltilir
  function openOnly(id) {
    const box = body.parentElement;
    const { li } = rows.get(id);
    const y = li.getBoundingClientRect().top;
    const closing = [...openRows];
    openRows.clear();
    openRows.add(id);
    repaintRows(closing);
    if (box) box.scrollTop += li.getBoundingClientRect().top - y;
  }

  // Cift tiklama ekler. Ustteki ayrinti kapaninca satir birkac piksel kayabilir: ikinci tik komsu satira duserse o satir degil, ilk
  // tiklanan eklenir
  let pressed = '';
  if (single) {
    list.addEventListener('click', (e) => {
      const row = e.target.closest('.kat-row');
      if (!row || !e.detail || !e.target.closest('.kat-tick, .kat-main, .kat-detail')) return;
      if (e.detail > 1 && pressed) {
        e.stopPropagation();
        if (!selected.has(pressed)) pickRow(byId.get(pressed), true);
        confirm();
      } else pressed = row.dataset.id;
    }, true);
  }
  const confirm = () => { const b = primary(); if (b && !b.disabled) b.click(); };

  // Secim durumu degisen satirlar yeniden boyanir; focusId verilirse odak o satirin kutusuna gecer (dugmesi kalkan satir)
  function repaintRows(ids, focusId) {
    for (const id of ids) {
      const row = rows.get(id);
      if (!row) continue;
      row.paint();
      if (id === focusId) row.check.focus();
    }
  }

  let shown = [];
  function paintCount() {
    count.textContent = t('{n} kayıt gösteriliyor · {k} seçili', '{n} records shown · {k} selected', { n: shown.length, k: selected.size });
  }

  function paintList() {
    lastFilters[memory] = { ...filter };
    allCats.hidden = !filter.category;
    shown = sortRecords(filterRecords(data.records, filter, data.origins), filter.sort);
    clear(list);
    rows.clear();
    if (!shown.length) list.append(el('li.kat-empty', {}, t('Bu süzgeçle kayıt yok.', 'No records match these filters.')));
    else list.append(...shown.map(rowOf));
    paintCount();
    paintFoot();
  }

  const set = (patch) => { filter = normalizeFilter({ ...filter, ...patch }); paintList(); };

  function buildFilters() {
    const blocName = `${uid}-bloc`;
    const bloc = el('fieldset.kat-f.kat-bloc', {}, el('legend.kat-f-label', {}, t('Blok', 'Bloc')),
      ...BLOCS.map((b) => {
        const r = el('input', { type: 'radio', name: blocName, value: b.key, checked: filter.bloc === b.key, onchange: () => set({ bloc: b.key }) });
        return el('label.kat-radio', {}, r, el('span', {}, label(b)));
      }));
    const year = yearBox('kat.year', filter.year, t('Şu yılda hizmette', 'In service in year'), (v, done) => {
      const n = v.trim() ? Number(v) : null;
      if (!done && n !== null && (n < YEAR_MIN || n > YEAR_MAX)) return; // yazarken 19 -> 1985 arasi suzgec atlamaz
      set({ year: v });
      if (done) year.value = filter.year === null ? '' : String(filter.year);
    });
    const from = yearBox('kat.from', filter.from, t('Dönem başı', 'Period from'), (v, done) => { if (done) { set({ from: v }); from.value = filter.from ?? ''; to.value = filter.to ?? ''; } });
    const to = yearBox('kat.to', filter.to, t('Dönem sonu', 'Period to'), (v, done) => { if (done) { set({ to: v }); from.value = filter.from ?? ''; to.value = filter.to ?? ''; } });
    const origin = el('select.input.sm', { dataset: { field: 'kat.origin' }, onchange: () => set({ origin: origin.value }) },
      el('option', { value: '' }, t('Hepsi', 'All')),
      ...originOptions(data.records, data.origins).map((o) => el('option', { value: o.code }, o.name)));
    origin.value = filter.origin;
    const search = el('input.input.sm', {
      type: 'search', dataset: { field: 'kat.q' }, placeholder: t('ör. T-72, Leopard', 'e.g. T-72, Leopard'), maxLength: 120,
      oninput: () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => set({ q: search.value }), SEARCH_DELAY_MS); },
    });
    search.value = filter.q;
    const sort = el('select.input.sm', { dataset: { field: 'kat.sort' }, onchange: () => set({ sort: sort.value }) },
      ...SORTS.map((s) => el('option', { value: s.key }, label(s))));
    sort.value = filter.sort;
    const reset = el('button.btn.sm.kat-reset', {
      type: 'button',
      onclick: () => { filter = normalizeFilter(DEFAULT_FILTER); buildFilters(); paintList(); },
    }, t('Süzgeçleri temizle', 'Clear filters'));
    clear(filters).append(
      field(t('Kategori', 'Category'), categorySelect(data.records, filter.category, (v) => set({ category: v }))),
      bloc,
      field(t('Şu yılda hizmette', 'In service in year'), year),
      el('div.kat-f.kat-period', { role: 'group', 'aria-label': t('Dönem aralığı', 'Period range') },
        el('span.kat-f-label', {}, t('Dönem (isteğe bağlı)', 'Period (optional)')),
        el('span.kat-period-boxes', {}, from, el('span', { 'aria-hidden': 'true' }, '-'), to)),
      field(t('Üreten ülke', 'Producer country'), origin),
      field(t('Ara', 'Search'), search, '.kat-search'),
      field(t('Sıralama', 'Sort'), sort),
      reset);
  }

  async function load() {
    status.hidden = false;
    clear(status).append(t('Hazır katalog yükleniyor…', 'Loading the ready catalog…'));
    try {
      data = await loadCatalog();
      if (item) { // SPEC-v46 1: birligin konacagi ikon belliyse adedinin aylik gideri de yazar
        const C = await import('../army-cost.js').catch(() => null);
        if (C) await C.ready;
        const owner = C ? C.ownerOf(item) : '';
        if (owner) costOf = (rec) => C.typeCost(rec, owner);
      }
    } catch {
      clear(status).append(
        el('span', { role: 'alert' }, t('Hazır katalog yüklenemedi. Bağlantıyı denetleyip yeniden deneyin.', 'The ready catalog could not be loaded. Check the connection and try again.')),
        el('button.btn.sm.kat-retry', { type: 'button', onclick: () => load() }, t('Yeniden dene', 'Try again')));
      return;
    }
    if (Array.isArray(categories) && categories.length) {
      data = { ...data, records: data.records.filter((r) => categories.includes(r.category)) };
      if (filter.category && !categories.includes(filter.category)) filter = normalizeFilter({ ...filter, category: '' });
    }
    byId = new Map(data.records.map((r) => [r.id, r]));
    status.hidden = true;
    filters.hidden = false;
    note.hidden = false;
    if (category && !data.records.some((r) => r.category === category)) filter = normalizeFilter({ ...filter, category: '' });
    buildFilters();
    paintList();
    if (ctxRef && (document.activeElement === ctxRef.box || !ctxRef.box.contains(document.activeElement))) {
      const first = filters.querySelector('select, input');
      if (first) first.focus();
    }
  }

  async function submit() {
    const recs = selectedRecords();
    if (!recs.length) {
      warn.textContent = t('Önce en az bir kayıt seçin.', 'Select at least one record first.');
      warn.hidden = false;
      return false;
    }
    if (!create) return recs;
    if (single) {
      const rec = recs[0];
      const have = addedMap(existing()).get(rec.id);
      if (have && !force.has(rec.id)) return [have];
      const res = await op('unitType:create', { unitType: unitTypeFromRecord(rec, data.origins) });
      return res && res.unitType ? [res.unitType.id] : false;
    }
    const plan = addPlan(recs, existing(), force);
    if (!plan.toAdd.length) {
      warn.textContent = t('Seçilenlerin hepsi zaten komitede.', 'All selected records are already in the committee.');
      warn.hidden = false;
      return false;
    }
    const w = capWarning(existing().length, plan.toAdd.length, LIMITS.unitTypes);
    if (w) { warn.textContent = w; warn.hidden = false; return false; }
    const res = await op('unitType:create', { unitTypes: plan.toAdd.map((rec) => unitTypeFromRecord(rec, data.origins)) });
    const ids = res && Array.isArray(res.unitTypes) ? res.unitTypes.map((u) => u.id) : [];
    toast(plan.skipped.length
      ? t('{n} birlik türü eklendi; {k} tür komitede olduğu için yeniden eklenmedi.', '{n} unit types added; {k} were already in the committee and were not added again.', { n: ids.length, k: plan.skipped.length })
      : t('{n} birlik türü eklendi.', ids.length === 1 ? '1 unit type added.' : '{n} unit types added.', { n: ids.length }), 'ok');
    return ids.length ? ids : false;
  }

  const result = await modal({
    title: single ? t('Katalogdan seç', 'Pick from the catalog') : t('Hazır katalogdan ekle', 'Add from the ready catalog'),
    body,
    wide: true,
    extraClass: 'kat-modal',
    autoFocusInput: false,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: primaryLabel(create ? single : 'pick', [], [], force), kind: 'primary', onClick: submit },
    ],
    onOpen: (ctx) => {
      ctxRef = ctx;
      // modal() islem sonrasi dugmeyi eski durumuna dondurur; seçim sayisina gore yeniden boya
      ctx.afterWork = paintFoot;
      paintFoot();
      load();
    },
  });
  clearTimeout(searchTimer);
  return Array.isArray(result) ? result : [];
}
