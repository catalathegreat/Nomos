// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Taraf ekle" ve "Giriş ekle" pencereleri (v24,
// docs/tasarim-v24/taraf-tasarim.md 4 ve 5). Ad yeterli: renk, kullanici adi, sifre ve ordu onerilmis gelir. Bir basis tek
// party:create istegidir (sunucu once dogrular, sonra yazar). Enter ekler ve siradakine gecer; bos Enter, Esc, × ve Vazgec
// birikenlerin giris kartlarini acar: sifre hicbir yoldan kaybolmaz. Pencere dis tikla kapanmaz.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, clear, modal, toast, showFieldError, errorMessage } from '../ui.js';
import { fieldBox } from '../map.js';
import { markWrite, syncOfflineControls } from '../offline.js';
import { nextColor, nextMark, sameNameCard, hasVisibleText, joinCounts } from '/shared/party.js';
import { DEFAULT_RELATION } from '/shared/units.js';
import { t, getLang } from '/shared/i18n.js';
import {
  atDesk, cardsNow, cardOf, cardName, dialogHead, footButtons, switchRow, toneField, relationSummary, relationLabel,
  markBadge, actionToast,
} from './party-ui.js';
import { relationRow } from './party-relation.js';
import { partySender, rescueCreate } from './party-send.js';
import { askText, askUnknownText, unknownText, lostText, offlineText, renewedText, enterAdds, watchConnection, signInFields } from './party-form.js';
import { remember, openSignInCards } from './profiles.js';
import { openDeleteParty, openDeleteParties } from './party-delete.js';
import { revealParty } from './party-cards.js';

// Iki pencerenin ortak kabugu: dis tik kapatmaz, yazilan varken Esc ve × bir kez sorar, baglanti kopunca soyler.
// add(again, ad): 'stop' (ad kutuya dondu, pencere acik) | 'added' (eklendi) | 'done' (bitti). Gonderilen ad kutudan cikar;
// istek surerken Enter'la girilen adlar siraya girer ve sirayla gonderilir; biri duserse kutuya doner, gerisi bekler (K2).
// Pencere sirada ya da kutuda ad varken bitmez (V-2); fresh() formu siradaki icin yeniler. sender: sonucu bilinmeyen istek
async function formWindow({ title, body, name, err, waiting, prefix, add, fresh, onOpen, paint, sender }) {
  let box = null;
  let asked = false;
  let working = false;
  let finish = false; // hepsi eklenince biter: "Ekle ve bitir" ya da bos Enter; sonra Enter'la girilen ad bunu geri alir
  let hold = ''; // dusen ad kutuya donerken kutuda yazili olan
  const queue = [];
  const paintQueue = () => {
    const list = hold ? [...queue, hold] : queue;
    waiting.hidden = !list.length;
    waiting.textContent = list.length ? t('Sırada: {n}', 'Next: {n}', { n: list.join(', ') }) : '';
  };
  name.addEventListener('input', () => { asked = false; });
  const buttons = [];
  enterAdds(body, () => working, () => {
    const b = buttons[1];
    if (b && !b.disabled) b.click();
    else if (!store.connected && !sender.unknown()) showFieldError(err, offlineText());
  }, () => {
    const v = name.value.trim();
    if (!v) { finish = true; return; }
    finish = false;
    queue.push(v);
    name.value = '';
    paintQueue();
    paint();
  });
  const restore = () => {
    if (!name.value.trim() && hold) { name.value = hold; hold = ''; }
    name.focus();
  };
  async function run(again) {
    working = true;
    finish = !again;
    let v = name.value.trim();
    try {
      if (!v && !sender.unknown()) {
        if (queue.length) v = queue.shift();
        else if (hold) { showFieldError(err, ''); restore(); return false; }
      }
      for (;;) {
        paintQueue();
        const out = await add(again || queue.length > 0 || !!hold, v);
        if (out === 'stop') {
          const typed = name.value.trim();
          if (typed && typed !== v) {
            if (hold) queue.push(hold);
            hold = typed;
          }
          name.value = v;
          return false;
        }
        const left = queue.length || hold || name.value.trim();
        if (!left && (out === 'done' || finish)) return { done: true };
        fresh();
        if (!queue.length) break;
        v = queue.shift();
      }
      restore();
      return false;
    } finally {
      working = false;
      paintQueue();
      paint();
    }
  }
  let off = () => {};
  await modal({
    title,
    body,
    extraClass: 'party-modal',
    outsideCloses: false,
    onDismiss: () => {
      const unknown = sender.unknown();
      if (asked || !(unknown || name.value.trim() || queue.length || hold)) return true;
      asked = true;
      showFieldError(err, unknown ? askUnknownText() : askText());
      return false;
    },
    onOpen: (ctx) => {
      box = ctx.box;
      buttons.push(...footButtons(ctx, [{ field: `${prefix}.cancel` }, { field: `${prefix}.again` }, { field: `${prefix}.add` }]));
      for (const b of buttons.slice(1)) markWrite(b);
      ctx.afterWork = () => { syncOfflineControls(box, store.connected); paint(); };
      onOpen(dialogHead(ctx, { live: true }), buttons);
      off = watchConnection(() => box, err, () => working || sender.unknown());
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Ekle ve yenisi', 'Add and new'), onClick: () => run(true) },
      { label: t('Ekle ve bitir', 'Add and finish'), kind: 'primary', onClick: () => run(false) },
    ],
  });
  off();
}

// Pencere kapandi ama son istegin sonucu bilinmiyor (K3): eklendiyse giris karti yine acilir. Sunucu yanit vermezse baglanti
// geldikce sorulur ve bulununca bildirimle acilir. found(out): sonucu kaydeder
async function settleOnClose(sender, found) {
  const payload = sender.pending();
  if (!payload) return;
  try {
    const out = store.connected ? await sender.settle({ timeoutMs: 4000 }) : null;
    if (out) { found(out); return; }
  } catch { /* asagida beklenir */ }
  rescueCreate(payload, ({ data, known }) => {
    const pw = data.profile && known && payload.account ? payload.account.password : null;
    if (pw) remember(data.profile.id, pw);
    const text = t('{n} eklenmiş', '{n} was added', { n: payload.name || (data.profile && `@${data.profile.username}`) });
    if (data.profile) actionToast(text, t('Giriş kartı', 'Sign-in card'), () => openSignInCards([{ p: data.profile, pw }], { isNew: true }));
    else toast(text, 'ok');
  });
}

// Kartlar kapaninca (K7): Ctrl+Z eklemeyi geri almaz, onceki baska isi geri alirdi; bildirim bunu ve "Kaldır"i soyler
function addedToast(made) {
  const own = made.filter((x) => !x.joined);
  if (!own.length) return;
  const text = own.length === 1 ? t('{n} eklendi. Ctrl+Z eklemeyi geri almaz.', '{n} added. Ctrl+Z does not undo adding.', { n: own[0].name })
    : t('{n} taraf eklendi. Ctrl+Z eklemeyi geri almaz.', '{n} parties added. Ctrl+Z does not undo adding.', { n: own.length });
  actionToast(text, t('Kaldır', 'Remove'), () => {
    const list = own.map((x) => cardOf(x.faction ? x.faction.id : x.p.id)).filter(Boolean);
    if (list.length > 1) openDeleteParties(list); else if (list.length) openDeleteParty(list[0]);
  });
}

const queueLine = () => el('p.hint.party-queue', { role: 'status', hidden: true });

const liveBox = () => {
  const node = el('div.sr-only', { role: 'status', 'aria-live': 'polite' });
  return { node, say: (text) => { if (node.textContent !== text) node.textContent = text; } };
};

const advanced = (field, hint, ...content) => el('details.adv.party-adv', {},
  el('summary', { dataset: { field } }, el('b', {}, t('Gelişmiş', 'Advanced')), el('span.hint', {}, hint)), el('div.stack', {}, ...content));

// Ret, zaman asimi ve baglanti metni; taken: "az once alindi" onerisi
const failText = (e, sender, taken) => {
  if (sender.unknown()) return store.connected ? unknownText() : lostText();
  return e.code === 'offline' ? offlineText() : taken || errorMessage(e);
};

// ---------------------------------------------------------------- Taraf ekle

// signIn, army: anahtarlarin baslangici (ikisi de acik). Doner: { added: [{ p, pw }], faction: son eklenen ordu ya da null }
export async function openPartyDialog({ signIn = true, army = true } = {}) {
  if (!atDesk()) return { added: [], faction: null };
  const made = []; // eklenenler: { p, pw, faction, name }
  const sender = partySender();
  let head = null;
  let buttons = [];
  let color = '';
  let suggested = '';
  let rel = {};
  let dupOk = ''; // bu ad icin "ayni adda var" bir kez soylendi
  let armyTouched = false;
  let sending = false;

  const name = el('input.input.party-name-input', {
    maxlength: 120, autocomplete: 'off', placeholder: t('ör. Kuzey Cumhuriyeti', 'e.g. Northern Republic'), dataset: { field: 'np.name' },
  });
  const same = el('p.hint.party-same', { role: 'status', hidden: true });
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const waiting = queueLine();
  const live = liveBox();
  const tones = toneField({ color: '#64748b', key: 'new', labelledBy: 'np-renk', onPick: (hex) => { color = hex; paint(); live.say(tones.text()); } });
  const boundNote = el('p.hint', { hidden: true });
  // v38 T2: renk on yuzde sorulmaz (otomatik oneri, nextColor). Degistirmek isteyen icin ton izgarasi ve "Başka renk…" katli
  // "Gelişmiş: renk" icinde; ozet secili tonun adini yazar (hex yazilmaz)
  const colorSum = el('span.hint');
  const colorAdv = el('details.adv.party-adv', {},
    el('summary', { dataset: { field: 'np.color' } }, el('b', {}, t('Gelişmiş: renk', 'Advanced: color')), colorSum),
    el('div.stack', {}, el('span.party-label', { id: 'np-renk' }, t('Renk', 'Color')), tones.node));
  const sw = switchRow({ id: 'np-giris', icon: 'key', name: t('Delegeler girebilsin', 'Delegates can sign in'), field: 'np.signin' });
  const sa = switchRow({ id: 'np-ordu', icon: 'shield', name: t('Ordusu olsun', 'Has an army'), field: 'np.army' });
  const S = signInFields('np', (what) => {
    // Gozlemci secilince, ordu anahtarina dokunulmadiysa ordu kapanir
    if (what === 'role' && !armyTouched && sw.input.checked) { sa.input.checked = S.role.value !== 'observer'; drawRelations(); }
    paint();
  });
  // SPEC-v46 1: ordunun ulkesi; liste ve ad eslesmesi (party-country.js) pencere acildiktan sonra iner
  const country = el('select.select', { dataset: { field: 'np.country' } }, el('option', { value: '' }, t('Kendiliğinden', 'Automatic')),
    el('option', { value: '-' }, t('Ülkesi yok (örneğin milis)', 'No country (a militia, for example)')));
  const countryNote = el('p.hint');
  const countryBox = el('div.stack.party-ctry', {}, fieldBox(t('Ülkesi', 'Country'), country), countryNote);
  let PC = null;
  const fillCountry = () => { if (!PC) return; const cur = country.value; country.replaceChildren(...PC.countryOptions()); country.value = cur; paint(); };
  import('./party-country.js').then((m) => { PC = m; fillCountry(); }).catch((e) => console.error('[taraf] ulke listesi yuklenemedi', e));
  const offLoad = store.on('countriesLoaded', fillCountry); // harita verisi pencereden sonra inebilir
  country.addEventListener('change', () => paint());
  const bind = el('select.select', { dataset: { field: 'np.bind' } });
  const bindBox = fieldBox(t('Ordu', 'Army'), bind, t('Aynı ordunun ikinci girişi için var olan orduyu seçin.', 'Pick an existing army to add its second sign-in.'));
  const legend = el('input', { type: 'checkbox', dataset: { field: 'np.legend' } });
  const legendRow = el('label.check.party-check', {}, legend, el('span', {}, t('Lejantta göster', 'Show in legend'),
    el('small.hint', {}, t('Adı ve rengi herkesin lejantında yazar; o renkteki ikonu gören, kime ait olduğunu anlar.',
      'Its name and color appear in everyone\'s legend; whoever sees an icon in that color learns whose it is.'))));
  const relHost = el('div.party-rels');
  const signBox = el('div.stack', {}, ...S.nodes, bindBox);
  const adv = advanced('np.adv', t('kullanıcı adı, şifre ve diğerleri', 'username, password and more'), signBox, legendRow);
  const colorBox = el('div.party-color', {}, colorAdv, boundNote);
  const switches = el('div.party-switches', {}, sw.node, sa.node);
  const body = el('div.stack.party-form', {},
    fieldBox(t('Taraf adı', 'Party name'), name, t('Enter: ekler, sıradakine geçer. Boş Enter: bitirir.', 'Enter: adds and moves on. Empty Enter: finishes.')),
    same, err, waiting,
    switches, countryBox, relHost, colorBox, adv, live.node);

  // Var olan orduya baglama yalniz giris ve ordu acikken
  const boundCard = () => (sw.input.checked && sa.input.checked && bind.value ? cardOf(bind.value) : null);
  const dupText = (v) => {
    const c = v && !boundCard() ? sameNameCard(v, cardsNow()) : null;
    return c ? t('"{n}" adında bir taraf zaten var. Yine de eklemek için yeniden Ekle\'ye ya da Enter\'a basın.', 'There is already a party named "{n}". To add it anyway, press Add or Enter again.', { n: cardName(c) }) : '';
  };

  function paint() {
    const v = name.value.trim();
    const bound = boundCard();
    const hasArmy = sa.input.checked;
    S.suggest(v);
    sw.hint.textContent = sw.input.checked ? t('@{u} · şifre hazır', '@{u} · password ready', { u: S.user.value })
      : t('Giriş açılmaz, Kriz Masası oynatır', 'No sign-in, played by the Crisis Staff');
    sa.hint.textContent = !hasArmy ? t('Savaşta yer almaz (basın, gözlemci, sivil kurum)', 'Takes no part in war (press, observer, civil body)')
      : bound ? t('{n} ordusuna bağlanır', 'Joins the army of {n}', { n: cardName(bound) }) : t('İkonları ve savaştaki adı bu olur', 'Its icons and its name in war');
    countryBox.hidden = !hasArmy || !!bound;
    const auto = PC && !country.value ? PC.countryByName(v) : '';
    const soon = PC && !country.value && !auto ? PC.plannedCountry(v) : '';
    countryNote.textContent = country.value === '-' ? t('Gideri ve savaş kaybı hiçbir ülkeye yazılmaz.', 'Its costs and war losses count for no country.')
      : country.value || auto ? t('Ordusunun giderini {o} öder.', '{o} pays for its army.', { o: PC.ownerName(country.value || auto) })
        : soon ? t('{o} kurulunca kendiliğinden ona bağlanır; ordusunun giderini o öder.', 'It links to {o} by itself once that country is set up; {o} then pays for its army.', { o: PC.ownerName(soon) })
        : t('Adı ya da girişleri bir ülkeyi gösterirse kendiliğinden ona bağlanır.', 'It links by itself when its name or sign-ins point to a country.');
    signBox.hidden = !sw.input.checked;
    bindBox.hidden = !hasArmy || bind.childNodes.length < 2;
    legendRow.hidden = !hasArmy || !!bound;
    colorAdv.hidden = !!bound;
    if (colorSum.textContent !== tones.text()) colorSum.textContent = tones.text();
    boundNote.hidden = !bound;
    boundNote.textContent = bound ? t('Renk {n} tarafından gelir.', 'The color comes from {n}.', { n: cardName(bound) }) : '';
    same.textContent = dupText(v);
    same.hidden = !same.textContent || !err.hidden;
    if (buttons[2]) buttons[2].textContent = !v && made.length ? t('Bitti', 'Done') : t('Ekle ve bitir', 'Add and finish');
    if (head) {
      head.paint({
        mark: bound ? bound.mark : v ? nextMark(v, cardsNow(), { lang: getLang() }) : '+',
        color: bound ? bound.color : color,
        sub: sending ? t('Ekleniyor…', 'Adding…')
          : made.length ? t('{n} taraf eklendi', made.length === 1 ? '{n} party added' : '{n} parties added', { n: made.length })
            : t('Ad yeterli; gerisi hazır', 'A name is enough; the rest is ready'),
      });
    }
  }

  function drawRelations() {
    clear(relHost);
    const list = sa.input.checked && !boundCard() ? cardsNow().filter((c) => c.army) : [];
    if (!list.length) {
      relHost.append(el('div.party-rel-none', {}, el('b', {}, t('İlişkiler', 'Relations')),
        el('span.hint', {}, sa.input.checked && !boundCard() ? t('başka ordu yok', 'no other army yet') : t('ordusu olan yeni tarafta seçilir', 'chosen for a new party with an army'))));
      return;
    }
    const sum = el('span.hint');
    const rows = el('div.stack.party-rel-rows');
    const box = el('details.adv.party-adv', {}, el('summary', { dataset: { field: 'np.rels' } }, el('b', {}, t('İlişkiler', 'Relations')), sum), rows);
    const paintSum = () => { sum.textContent = relationSummary(list.map((c) => ({ name: cardName(c), relation: rel[c.factionId] }))); };
    // yuz orduya kadar satir: yalniz acilinca kurulur
    box.addEventListener('toggle', () => {
      if (!box.open || rows.childNodes.length) return;
      fill();
    });
    // secimden sonra satirlar yeniden kurulur; odak secilen dugmede kalir
    function fill(focus = '') {
      clear(rows);
      for (const c of list) {
        rows.append(relationRow({
          id: `np.rel.${c.factionId}`, name: cardName(c), badges: [markBadge(c.mark, c.color)], value: rel[c.factionId] || DEFAULT_RELATION,
          onPick: (k) => {
            rel[c.factionId] = k;
            paintSum();
            live.say(`${cardName(c)}: ${relationLabel(k)}`);
            fill(`np.rel.${c.factionId}.${k}`);
          },
        }));
      }
      const btn = focus ? rows.querySelector(`[data-field="${focus}"]`) : null;
      if (btn) btn.focus();
    }
    paintSum();
    relHost.append(box);
  }

  function resetForm() {
    name.value = '';
    rel = {};
    dupOk = '';
    armyTouched = false;
    sw.input.checked = signIn;
    sa.input.checked = army;
    country.value = '';
    S.reset();
    legend.checked = false;
    fillBind('');
    suggestColor(true);
    drawRelations();
    paint();
  }
  function fillBind(value) {
    clear(bind);
    bind.append(el('option', { value: '' }, t('Yeni ordu aç', 'Open a new army')),
      ...cardsNow().filter((c) => c.army).map((c) => el('option', { value: c.factionId }, t('{n} ordusuna bağla', 'Link to the army of {n}', { n: cardName(c) }))));
    bind.value = value;
  }
  function suggestColor(take) {
    suggested = nextColor(store.raw);
    if (take) color = suggested;
    tones.set(color, suggested);
  }

  // Sonucu bilinmeyen istek bulundu (V-1): sonraki taraf icin form eklemeden sonraki gibi yenilenir. O istekten beri
  // degisenler (old: formState) yenisinindir, kalir. Doner: o taraf icin yapilmis bir secim birakildi mi
  function renew(old) {
    let left = S.renew(old.account);
    if (sw.input.checked === old.sw && sa.input.checked === old.sa && (sw.input.checked !== signIn || sa.input.checked !== army)) {
      sw.input.checked = signIn;
      sa.input.checked = army;
      armyTouched = false;
      left = true;
    }
    if (bind.value && bind.value === old.bind) { bind.value = ''; left = true; }
    fillBind(bind.value);
    if (legend.checked && old.legend) { legend.checked = false; left = true; }
    if (country.value && country.value === old.country) { country.value = ''; left = true; }
    for (const [id, k] of Object.entries(rel)) {
      if (k === DEFAULT_RELATION || old.rel[id] !== k) continue;
      delete rel[id];
      left = true;
    }
    suggestColor(color === old.color);
    dupOk = ''; // ayni ad yeniden basildiysa ikinci taraf sorulmadan eklenmesin
    drawRelations();
    return left;
  }

  // Son acik olan acik kalir: giris ya da ordu
  const keepOne = (me, other) => {
    if (me.input.checked || other.input.checked) return false;
    me.input.checked = true;
    me.hint.textContent = t('En az biri açık kalır: giriş ya da ordu', 'At least one stays on: sign-in or army');
    live.say(me.hint.textContent);
    return true;
  };
  sw.input.addEventListener('change', () => { if (!keepOne(sw, sa)) { drawRelations(); paint(); } });
  sa.input.addEventListener('change', () => { armyTouched = true; if (!keepOne(sa, sw)) { drawRelations(); paint(); } });
  bind.addEventListener('change', () => { drawRelations(); paint(); });
  name.addEventListener('input', () => { showFieldError(err, ''); dupOk = ''; paint(); });

  const formSig = (v) => JSON.stringify({ v, color, sw: sw.input.checked, sa: sa.input.checked, bind: bind.value, country: country.value, legend: legend.checked, rel, account: S.state() });
  function payload(v) {
    const bound = boundCard();
    const own = sa.input.checked && !bound;
    const alive = new Set((store.raw.factions || []).map((f) => f.id));
    return {
      name: v,
      color: bound ? bound.color : color,
      account: sw.input.checked ? S.account(bound ? v : '') : null,
      group: sw.input.checked ? S.newGroup() : null,
      faction: bound ? { id: bound.factionId } : own ? (country.value ? { country: country.value } : {}) : null,
      relations: own ? Object.fromEntries(Object.entries(rel).filter(([id, k]) => k !== DEFAULT_RELATION && alive.has(id))) : {},
      legend: own && legend.checked,
    };
  }
  // Istek surerken yalniz ad kutusu acik: o arada degisen anahtar ya da renk yanit gelince sessizce dusmesin
  const settings = [colorBox, switches, countryBox, relHost, adv];
  const lock = (on) => { sending = on; for (const n of settings) n.inert = on; };
  const stop = (message, field = null) => { showFieldError(err, message, field); paint(); (field || name).focus(); return 'stop'; };
  function record({ data, payload: sent, known }) {
    const pw = data.profile && known && sent.account ? sent.account.password : null;
    if (pw) remember(data.profile.id, pw);
    made.push({ p: data.profile || null, pw, faction: data.faction || null, name: sent.name, joined: !!(sent.faction && sent.faction.id) });
    live.say(t('{n} eklendi', '{n} added', { n: sent.name }));
  }

  async function add(again, v) {
    if (!v && made.length && !sender.unknown()) return 'done';
    // Sonucu bilinmeyen istek varken kutular degistiyse once onun sonucu sorulur (K3): eklenmisse karti sifresiyle birikir
    if (sender.changed(formSig(v))) {
      const old = JSON.parse(sender.sig());
      let earlier = null;
      let left = false;
      lock(true);
      if (name.value.trim() === v) name.value = '';
      paint();
      try {
        earlier = await sender.settle();
      } catch (e) {
        lock(false);
        return stop(failText(e, sender));
      }
      S.dropPass(old.account, !!earlier);
      if (earlier) { record(earlier); left = renew(old); }
      lock(false);
      if (!v && earlier) return 'done';
      paint();
      S.suggest(v);
      if (left) return stop(renewedText(earlier.payload.name), name);
    }
    if (!hasVisibleText(v)) return stop(t('Tarafın adını yazın.', 'Enter the party\'s name.'), name);
    S.suggest(v);
    const retry = sender.unknown();
    const dup = dupText(v);
    if (dup && dupOk !== v && !retry) { dupOk = v; return stop(dup, name); }
    const problem = sw.input.checked && !retry ? S.problem() : null;
    if (problem) { adv.open = true; return stop(problem.message, problem.field); }
    showFieldError(err, '');
    lock(true);
    let sent = null;
    let out;
    try {
      const wait = sender.send(formSig(v), () => { sent = payload(v); return sent; });
      // Yanit beklenirken yazilan harf siradaki tarafin adidir
      if (name.value.trim() === v) name.value = '';
      if (again) name.focus();
      paint();
      out = await wait;
    } catch (e) {
      lock(false);
      dupOk = v;
      return stop(failText(e, sender, e.code || retry ? '' : S.taken(sent, v)));
    }
    lock(false);
    record(out);
    return 'added';
  }
  function fresh() {
    const next = name.value;
    resetForm();
    name.value = next;
    paint();
  }

  await formWindow({
    title: t('Taraf ekle', 'Add party'), body, name, err, waiting, prefix: 'np', add, fresh, paint, sender,
    onOpen: (h, b) => { head = h; buttons = b; resetForm(); },
  });
  offLoad();
  await settleOnClose(sender, record);
  const last = made[made.length - 1] || null;
  if (last) revealParty(last.faction ? last.faction.id : last.p ? last.p.id : '');
  const added = made.filter((x) => x.p);
  if (added.length) await openSignInCards(added, { isNew: true });
  addedToast(made);
  return { added, faction: last ? last.faction : null };
}

// ---------------------------------------------------------------- Giris ekle

// Ordusu olan tarafa yeni giris: rengi ve ordusu taraftan gelir, kabine kopyalanmaz. "Daha once acilanlari da gorsun" kutusu
// kapali gelir; isaretlenirse party:joinVisibility (istihbaratla acilmis ikon yine tahmini sayiyla).
export async function openSignInDialog(cardId) {
  if (!atDesk()) return;
  const first = cardOf(cardId);
  if (!first || !first.army) return;
  const added = [];
  const sender = partySender();
  let head = null;
  const card = () => cardOf(cardId) || first;

  const name = el('input.input', { maxlength: 120, autocomplete: 'off', placeholder: t('ör. Savunma Bakanlığı', 'e.g. Ministry of Defence'), dataset: { field: 'na.name' } });
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const waiting = queueLine();
  const live = liveBox();
  const S = signInFields('na', () => paint());
  const userLine = el('p.hint');
  const join = el('input', { type: 'checkbox', dataset: { field: 'na.join' } });
  const joinText = el('span');
  const joinNote = el('small.hint');
  const joinRow = el('label.check.party-check', {}, join, el('span', {}, joinText, joinNote));
  const source = el('select.select.sm', { 'aria-label': t('Öğeleri alınacak giriş', 'Sign-in whose items are copied'), dataset: { field: 'na.source' }, onchange: () => paint() });
  const joinBox = el('div.party-join', {}, joinRow, source);
  const adv = advanced('na.adv', t('kullanıcı adı, şifre, rol ve kabine', 'username, password, role and cabinet'), ...S.nodes);
  const body = el('div.stack.party-form', {},
    fieldBox(t('Görünen ad', 'Display name'), name, t('Boşsa tarafın adı kullanılır. Enter: ekler, sıradakine geçer.', 'If empty, the party name is used. Enter: adds and moves on.')),
    err, waiting, userLine,
    joinBox,
    el('p.hint', {}, t('Kabine seçilmedikçe bu giriş eski hiçbir öğeyi kendiliğinden görmez. Tarafın kabinesi kopyalanmaz.',
      'Unless a cabinet is chosen, this sign-in sees no earlier item by itself. The cabinet of the party is not copied.')),
    adv, live.node);

  // Kaynak olabilecek girisler (kendisine ozel acilmis ogesi olanlar) ve sayilari; secilen kabinenin zaten gordugu sayilmaz
  const groupIds = () => (S.known() ? [S.known().id] : []);
  const sources = () => card().accounts.map((a) => ({ a, n: joinCounts(store.raw, a.id, '', { groupIds: groupIds() }) })).filter((x) => x.n.plain + x.n.intel > 0);
  let sourceSig = '';
  function paintJoin(c) {
    const list = sources();
    const sig = JSON.stringify(list.map((x) => x.a.id));
    if (sig !== sourceSig) {
      sourceSig = sig;
      const cur = source.value;
      clear(source);
      source.append(...list.map((x) => el('option', { value: x.a.id }, `@${x.a.username}`)));
      source.value = list.some((x) => x.a.id === cur) ? cur : (list[0] ? list[0].a.id : '');
    }
    const row = list.find((x) => x.a.id === source.value);
    joinRow.hidden = !row;
    source.hidden = list.length < 2;
    if (!row) { join.checked = false; return; }
    const { plain, intel, notes } = row.n;
    const n = plain + intel;
    joinText.textContent = list.length > 1
      ? t('@{u} girişine daha önce açılmış {n} öğeyi de görsün', n === 1 ? 'Also sees the {n} item opened to @{u} earlier' : 'Also sees the {n} items opened to @{u} earlier', { u: row.a.username, n })
      : t('{p} tarafına daha önce açılmış {n} öğeyi de görsün', n === 1 ? 'Also sees the {n} item opened to {p} earlier' : 'Also sees the {n} items opened to {p} earlier', { p: cardName(c), n });
    joinNote.textContent = [
      plain ? t('{n} öğe olduğu gibi.', plain === 1 ? '{n} item as it is.' : '{n} items as they are.', { n: plain }) : '',
      intel ? t('İstihbaratla açılmış {n} ikon yine tahmini sayıyla.', intel === 1 ? '{n} icon revealed by intelligence still with estimated counts.' : '{n} icons revealed by intelligence still with estimated counts.', { n: intel }) : '',
      intel ? (notes ? t('Bunların {n} tanesinin açıklaması da görünür.', '{n} of them also show their description.', { n: notes }) : t('Açıklamaları görünmez.', 'Their descriptions stay hidden.')) : '',
      groupIds().length ? t('Kabinesinin zaten gördükleri sayılmadı.', 'Whatever its cabinet already sees is not counted.') : '',
      t('Katmanlar, ülkeler ve bültenler buna girmez.', 'Layers, countries and bulletins are not included.'),
    ].filter(Boolean).join(' ');
  }
  function paint() {
    const c = card();
    S.suggest(name.value.trim() || cardName(c));
    userLine.textContent = t('@{u} · şifre hazır', '@{u} · password ready', { u: S.user.value });
    paintJoin(c);
    if (!head) return;
    head.paint({
      mark: c.mark, color: c.color,
      sub: added.length ? t('{n} giriş eklendi', added.length === 1 ? '{n} sign-in added' : '{n} sign-ins added', { n: added.length })
        : t('Rengi ve ordusu bu taraftan gelir', 'Color and army come from this party'),
    });
  }
  name.addEventListener('input', () => { showFieldError(err, ''); paint(); });

  const stop = (message, field = null) => { showFieldError(err, message, field); paint(); (field || name).focus(); return 'stop'; };
  const settings = [joinBox, adv];
  const lock = (on) => { for (const n of settings) n.inert = on; };
  const formSig = (v) => JSON.stringify({ v, account: S.state() });
  let pendingFrom = ''; // sonucu bilinmeyen istekle secilmis kaynak giris
  async function record({ data, payload, known }, from) {
    const pw = known ? payload.account.password : null;
    if (pw) remember(data.profile.id, pw);
    added.push({ p: data.profile, pw });
    if (from) {
      try { await op('party:joinVisibility', { from, to: data.profile.id }); } catch (e) {
        toast(t('Giriş eklendi; eski öğeler açılamadı: {e}', 'The sign-in was added; the earlier items could not be opened: {e}', { e: errorMessage(e) }), 'error', 8000);
      }
    }
    live.say(t('{n} eklendi', '{n} added', { n: `@${data.profile.username}` }));
  }
  async function add(again, v) {
    // bos Enter: bu sirada giris eklendiyse bitirir
    if (!v && added.length && !sender.unknown()) return 'done';
    S.suggest(v || cardName(card()));
    if (sender.changed(formSig(v))) {
      const old = JSON.parse(sender.sig());
      let earlier = null;
      let left = false;
      lock(true);
      if (name.value.trim() === v) name.value = '';
      try {
        earlier = await sender.settle();
      } catch (e) {
        lock(false);
        return stop(failText(e, sender));
      }
      S.dropPass(old.account, !!earlier);
      if (earlier) {
        await record(earlier, pendingFrom);
        left = S.renew(old.account);
        if (join.checked && source.value === pendingFrom) { join.checked = false; left = true; }
        if (v && v === old.v) left = true; // ayni ad: ikinci giris sorulmadan acilmasin
      }
      lock(false);
      if (!v && earlier) return 'done';
      S.suggest(v || cardName(card()));
      if (left) return stop(renewedText(earlier.payload.account.displayName || `@${earlier.payload.account.username}`), name);
    }
    const retry = sender.unknown();
    const problem = retry ? null : S.problem();
    if (problem) { adv.open = true; return stop(problem.message, problem.field); }
    showFieldError(err, '');
    const from = join.checked && !joinRow.hidden ? source.value : '';
    let sent = null;
    let out;
    lock(true);
    try {
      const wait = sender.send(formSig(v), () => {
        sent = { name: '', color: card().color, account: S.account(v), group: S.newGroup(), faction: { id: card().factionId }, relations: {}, legend: false };
        return sent;
      });
      if (name.value.trim() === v) name.value = '';
      if (again) name.focus();
      out = await wait;
    } catch (e) {
      lock(false);
      if (sender.unknown()) pendingFrom = from;
      return stop(failText(e, sender, e.code || retry ? '' : S.taken(sent, v || cardName(card()))));
    }
    await record(out, from);
    lock(false);
    return 'added';
  }
  function fresh() {
    join.checked = false;
    S.reset();
    paint();
  }

  await formWindow({
    title: t('{n} için giriş ekle', 'Add a sign-in for {n}', { n: cardName(first) }), body, name, err, waiting, prefix: 'na', add, fresh, paint, sender,
    onOpen: (h) => { head = h; paint(); },
  });
  let late = null;
  await settleOnClose(sender, (out) => { late = out; });
  if (late) await record(late, pendingFrom);
  if (added.length) await openSignInCards(added, { isNew: true });
}
