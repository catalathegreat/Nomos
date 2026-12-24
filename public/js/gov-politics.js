// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulke durumunun siyaset ekrani (docs/SPEC-v41.md 5.3): hukumet
// destegi cubugu, parti kartlari (destek kaydiricisi, "Hükümette" isareti), secim ve hukumetin dusmesi penceresi, kabine koltuklari (hazir
// gorev dugmeleri, bos koltuk). Yazim gov-dialog.js'in liste yazimindan (kutu ve dugme adlari eskisiyle ayni: gov.parties.0.name ...);
// secim tek islemdir (gov:politics). Kriz Masasi disindakiler salt okur. Parti ve kisi adlari komitenin kurgusudur.
import { el, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { govSupport } from '/shared/gov.js';
import { foldName } from '/shared/party-country.js';
import * as M from './gov-model.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const partyName = (p) => p.name || t('Adsız parti', 'Unnamed party');
const pct = (v) => M.percentText(Math.round(v * 10) / 10);

// ---------------------------------------------------------------- hukumet karti

// Destek cubugunun parcalari: once hukumettekiler, sonra otekiler (buyukten kucuge), kalan bos. Toplam 100'u asarsa oranlanir
export function supportParts(rows) {
  const list = (rows || []).filter((p) => num(p.support) && p.support > 0);
  const total = list.reduce((n, p) => n + p.support, 0);
  const k = total > 100 ? 100 / total : 1;
  const sorted = [...list].sort((a, b) => (b.inGov === true) - (a.inGov === true) || b.support - a.support);
  return { total: Math.round(total * 10) / 10, parts: sorted.map((p) => ({ name: partyName(p), gov: p.inGov === true, support: p.support, width: p.support * k })) };
}

function supportBar(rows) {
  const { parts, total } = supportParts(rows);
  return el('div.pol-bar', { role: 'img', 'aria-label': parts.length ? parts.map((p) => `${p.name} ${pct(p.support)}${p.gov ? ` (${t('hükümette', 'in government')})` : ''}`).join(', ') : t('Destek oranı girilmedi', 'No support set') },
    ...parts.map((p) => el(`span.pol-seg${p.gov ? '.gov' : ''}`, { style: { width: `${p.width}%` }, title: `${p.name} ${pct(p.support)}` }, p.width >= 12 ? el('span', {}, p.name) : null)),
    total ? el('i.pol-half', { 'aria-hidden': 'true' }) : null);
}

// o: { rows, desk, hasCard, onEvent('election' | 'fell'), icon, why }. Parti yoksa ve masa degilse null
export function governmentCard(o) {
  const rows = o.rows.filter((p) => p.name || num(p.support) || p.inGov);
  if (!rows.length && !o.desk) return null;
  const sup = govSupport({ parties: rows });
  const inGov = rows.filter((p) => p.inGov === true);
  const { total } = supportParts(rows);
  return el('section.pol-gov', { dataset: { part: 'government' }, 'aria-label': t('Hükümet', 'Government') },
    el('div.pol-gov-head', {}, o.icon('flag', 'pol-ico'),
      el('div.pol-gov-text', {}, el('span.pol-gov-lab', {}, t('Hükümet desteği', 'Support for the government')),
        el('span.pol-gov-who', {}, inGov.length ? inGov.map(partyName).join(', ') : t('Hükümette parti yok', 'No party in government'))),
      el('b.pol-gov-val', { dataset: { field: 'gov.support.total' } }, sup === null ? '–' : pct(sup))),
    o.desk || total ? supportBar(rows) : null,
    total > 100 ? el('p.gov-note', {}, t('Oranların toplamı {v}: 100\'ü aşıyor.', 'The shares add up to {v}: more than 100.', { v: pct(total) }))
      : sup === null && o.desk ? el('p.gov-note', {}, rows.length ? t('Partilere destek oranı verin: hükümet desteği istikrara ve devlet denetimine işler.', 'Give the parties a share of support: support for the government affects stability and government control.')
        : t('Aşağıdan parti ekleyin, hükümettekileri işaretleyin.', 'Add parties below and mark those in government.')) : null,
    o.desk && o.hasCard ? el('div.pol-gov-btns', {},
      markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.politics.election' }, onclick: () => o.onEvent('election') }, t('Seçim…', 'Election…'))),
      markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.politics.fell' }, onclick: () => o.onEvent('fell') }, t('Hükümet düştü…', 'Government fell…')))) : null);
}

// ---------------------------------------------------------------- parti kartlari

// o: { rows, desk, cell(i, anahtar) -> kutu (gov-dialog cellNode), read(anahtar, satir), buttons(i), foot }
export function partyCards(o) {
  const list = el('div.pol-parties', { dataset: { list: 'parties' } });
  o.rows.forEach((p, i) => {
    const cls = `article.pol-party${p.inGov ? '.gov' : ''}${o.desk ? '.gov-row' : ''}`;
    if (!o.desk) {
      list.append(el(cls, {}, el('div.pol-party-head', {}, el('span.pol-party-name', {}, partyName(p)), p.inGov ? el('span.gov-tag', {}, t('Hükümette', 'In government')) : null),
        num(p.support) ? el('div.pol-sup.ro', {}, el('span.gov-bar', { 'aria-hidden': 'true' }, el('i', { style: { width: `${p.support}%` } })), el('span.pol-sup-val', {}, t('destek {v}', 'support {v}', { v: pct(p.support) }))) : null,
        p.ideology ? el('p.pol-party-line', {}, p.ideology) : null, p.members ? el('p.pol-party-line.gov-pre', {}, p.members) : null));
      return;
    }
    const more = el('details.gov-fold.pol-party-more', {}, el('summary', { dataset: { field: `gov.parties.${i}.more` } },
      p.ideology || p.members ? [p.ideology ? t('İdeoloji: {v}', 'Ideology: {v}', { v: p.ideology }) : '', p.members ? t('üyeler yazılı', 'members listed') : ''].filter(Boolean).join(' · ') : t('+ İdeoloji ve üyeler', '+ Ideology and members')),
    o.cell(i, 'ideology'), el('p.gov-note', {}, t('İdeoloji yalnız bilgidir, ekonomiyi etkilemez; hükümet desteği etkiler.', 'Ideology is for information only and does not affect the economy; support for the government does.')), o.cell(i, 'members'));
    more.open = o.isOpen(i);
    more.addEventListener('toggle', () => o.onOpen(i, more.open));
    list.append(el(cls, { role: 'group', 'aria-label': t('{n}. parti', 'Party {n}', { n: i + 1 }), dataset: { row: String(i) } },
      el('div.pol-party-head', {}, o.cell(i, 'name'), o.cell(i, 'inGov'), o.buttons(i)), o.cell(i, 'support'), more));
  });
  if (o.foot) list.append(o.foot);
  return list;
}

// ---------------------------------------------------------------- kabine

// Hazir gorevler (iki dilli): dugme satiri ekler, yazilan ad iki dilde okunur
export const CABINET_ROLES = Object.freeze([
  ['Devlet Başkanı', 'Head of State'], ['Başbakan', 'Prime Minister'], ['Dışişleri Bakanı', 'Foreign Minister'], ['Savunma Bakanı', 'Defence Minister'],
  ['İçişleri Bakanı', 'Interior Minister'], ['Maliye Bakanı', 'Finance Minister'], ['Adalet Bakanı', 'Justice Minister'], ['Sağlık Bakanı', 'Health Minister'],
  ['Enerji Bakanı', 'Energy Minister'], ['Genelkurmay Başkanı', 'Chief of the General Staff'],
].map(([tr, en]) => Object.freeze({ tr, en, text: t(tr, en) })));
const roleOf = (s) => { const k = foldName(s); return k ? CABINET_ROLES.find((r) => foldName(r.tr) === k || foldName(r.en) === k) || null : null; };
export const roleText = (s) => { const r = roleOf(s); return r ? r.text : s || ''; };
export const missingRoles = (rows) => { const have = new Set(rows.map((x) => roleOf(x.role)).filter(Boolean)); return CABINET_ROLES.filter((r) => !have.has(r)); };

// o: { rows, desk, cell(i, anahtar), buttons(i), foot, onRole(metin), icon }
export function cabinetSeats(o) {
  const grid = el('div.pol-seats', { dataset: { list: 'cabinet' } });
  o.rows.forEach((x, i) => {
    const empty = !String(x.name || '').trim();
    const seat = (...body) => el(`div.pol-seat${empty ? '.vacant' : ''}${o.desk ? '.gov-row' : ''}`, o.desk ? { role: 'group', 'aria-label': t('{n}. koltuk', 'Seat {n}', { n: i + 1 }), dataset: { row: String(i) } } : {}, ...body);
    if (!o.desk) {
      grid.append(seat(o.icon('people', 'pol-seat-ico'), el('div.pol-seat-text', {}, x.role ? el('span.pol-seat-role', {}, roleText(x.role)) : null,
        el('span.pol-seat-name', {}, empty ? t('Boş koltuk', 'Vacant seat') : x.name))));
      return;
    }
    grid.append(seat(el('div.pol-seat-top', {}, o.icon('people', 'pol-seat-ico'), el('span.pol-seat-tag', {}, empty ? t('Boş koltuk', 'Vacant seat') : ''), o.buttons(i)), o.cell(i, 'role'), o.cell(i, 'name')));
  });
  const out = [grid];
  if (o.desk) {
    const free = missingRoles(o.rows);
    if (free.length) {
      out.push(el('div.gov-presets.pol-roles', { role: 'group', 'aria-label': t('Hazır görevler', 'Ready-made offices') }, el('span.gov-presets-lab', {}, t('koltuk ekle:', 'add a seat:')),
        ...free.map((r) => markWrite(el('button.gov-chip', { type: 'button', dataset: { field: `gov.cabinet.role.${CABINET_ROLES.indexOf(r)}` }, onclick: () => o.onRole(r.text) }, r.text)))));
    }
    if (o.foot) out.push(o.foot);
    out.push(el('p.gov-note', {}, t('Kabine yalnız bilgidir: ekonomiyi etkilemez.', 'The cabinet is for information only: it does not affect the economy.')));
  }
  return out;
}

// ---------------------------------------------------------------- "Seçim" ve "Hükümet düştü"

// o: { event, date (oyun tarihi), name (ulke), rows (sunucudaki parti satirlari), effect() -> sarsintinin viewEffects sonucu ya da null, send(payload) }
export function openGovernmentDialog(o) {
  const election = o.event === 'election';
  const st = o.rows.map((p, i) => ({ i, name: p.name || '', label: partyName(p), inGov: election ? p.inGov === true : false, was: p.inGov === true, support: num(p.support) ? p.support : null }));
  const body = el('div.pol-form', {});
  let ref = null;
  const total = el('p.pol-form-total', { role: 'status' });
  const bar = el('div', {});
  const refresh = () => {
    const rows = st.map((x) => ({ name: x.label, inGov: x.inGov, ...(x.support !== null ? { support: x.support } : {}) }));
    const sup = govSupport({ parties: rows });
    bar.replaceChildren(supportBar(rows));
    const { total: all } = supportParts(rows);
    total.textContent = [sup === null ? t('Yeni hükümet: {l}', 'New government: {l}', { l: st.filter((x) => x.inGov).map((x) => x.label).join(', ') || t('parti seçilmedi', 'no party chosen') })
      : t('Yeni hükümetin desteği {v}', 'The new government has {v} support', { v: pct(sup) }), all > 100 ? t('oranların toplamı {v}', 'the shares add up to {v}', { v: pct(all) }) : ''].filter(Boolean).join(' · ');
  };
  body.append(el('p.gov-note', {}, election ? t('Oyları ve yeni hükümeti girin.', 'Set the votes and the new government.') : t('Yeni hükümette kimler var? Boş bırakırsanız ülke hükümetsiz kalır.', 'Who is in the new government? Leave it empty and the country has no government.')));
  if (!st.length) body.append(el('p.gov-note', {}, t('Siyasi parti girilmedi: yalnız olay ve sarsıntı yazılır.', 'No political party is set: only the event and the turmoil are written.')));
  for (const x of st) {
    const on = markLocal(el('button.pol-pick', { type: 'button', dataset: { field: `pol.gov.${x.i}` } }));
    const paint = () => { on.classList.toggle('on', x.inGov); on.setAttribute('aria-pressed', x.inGov ? 'true' : 'false'); on.replaceChildren(el('span.pol-pick-name', {}, x.label), el('span.pol-pick-tag', {}, x.inGov ? t('hükümette', 'in government') : x.was ? t('düştü', 'out') : t('muhalefette', 'in opposition'))); };
    on.addEventListener('click', () => { x.inGov = !x.inGov; paint(); refresh(); });
    paint();
    const row = el('div.pol-form-row', {}, on);
    if (election) {
      const out = el('span.pol-sup-val', {}, x.support === null ? '–' : pct(x.support));
      const range = markLocal(el('input.gov-range', { type: 'range', min: '0', max: '100', step: '1', dataset: { field: `pol.support.${x.i}` }, 'aria-label': t('{n}: oy oranı', '{n}: share of the vote', { n: x.label }) }));
      range.value = String(x.support ?? 0);
      range.addEventListener('input', () => { x.support = Number(range.value); x.voted = true; out.textContent = pct(x.support); refresh(); });
      row.append(el('span.pol-sup', {}, range, out));
    }
    body.append(row);
  }
  if (st.length) body.append(bar, total);
  refresh();
  const fx = o.effect ? o.effect() : null;
  const text = fx ? M.effectsText(fx, { max: 4 }).text : '';
  body.append(el('div.gov-loan-preview', {}, el('p', {}, text ? t('Siyasi sarsıntı başlar: {e}. {s}', 'Political turmoil starts: {e}. {s}', { e: text, s: o.date ? t('Altı ayda yarıya iner.', 'It halves in six months.') : t('Oyun tarihi olmadan sönmez.', 'It does not fade without a game date.') })
    : t('Bağlı ekonomi kapalı: sarsıntı yazılmaz.', 'The linked economy is off: no turmoil is written.')), el('p.gov-note', {}, t('Olaylara yazılır.', 'It is added to the events.'))));
  body.append(el('div.gov-loan-actions', {},
    markLocal(el('button.btn', { type: 'button', dataset: { field: 'pol.cancel' }, onclick: () => { if (ref) ref.close(null); } }, t('Vazgeç', 'Cancel'))),
    markWrite(el('button.btn.primary', {
      type: 'button', dataset: { field: 'pol.ok' }, onclick: async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          await o.send({ event: o.event, rows: st.map((x) => ({ i: x.i, name: x.name, inGov: x.inGov, ...(x.voted ? { support: x.support } : {}) /* dokunulmayan oran yazilmaz: oteki masa bu arada degistirmis olabilir */ })) });
        } catch (err) { btn.disabled = false; toast(errorMessage(err), 'error', 6000); return; }
        if (ref) ref.close(true);
        toast(election ? t('Seçim işlendi. Ctrl+Z geri alır.', 'The election was recorded. Ctrl+Z undoes it.') : t('Hükümet değişti. Ctrl+Z geri alır.', 'The government changed. Ctrl+Z undoes it.'), 'ok');
      },
    }, election ? t('Seçimi işle', 'Record the election') : t('Yeni hükümeti kur', 'Form the new government')))));
  return modal({ title: election ? t('Seçim: {n}', 'Election: {n}', { n: o.name }) : t('Hükümet düştü: {n}', 'Government fell: {n}', { n: o.name }), body, extraClass: 'pol-modal', actions: [], autoFocusInput: false, onOpen: (c) => { ref = c; } });
}
