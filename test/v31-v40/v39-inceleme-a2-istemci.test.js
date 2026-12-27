// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 Asama 2 bagimsiz inceleme, istemci tarafi (sunucu modulu YUKLENMEZ: sunucu
// shared/visibility.js'e bag hesabini kendisi verir, bu dosya tarayicidaki gibi yalniz istemci modulleriyle calisir). SPEC 7.8: sunum
// kipi ve "gözüyle bak" istemcide filterStateFor ile kurulur ve sunucunun gonderdigi gorunumle ayni kurali izlemelidir: bagli
// ekonomisi acik kartta etkin deger (kur soku payi dahil). Butun kurlar ve degerler komitenin kurgusudur. Zararsiz test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../yardimcilar/v25-komutanlik-ortak.js';

const FX = await import('../../public/js/fx-panel.js');

// Kurgusal kart: TRY, model acik (capa enflasyon 20), kur 40 -> 50 soku (dep %20: enflasyon +6 puan)
function rawState() {
  const me = { id: 'masa', username: 'masa', displayName: 'Kriz Masası', role: 'admin', groupIds: [] };
  return {
    me,
    session: { id: 's1', name: 'Deneme', settings: { gameDate: '2026-03-01', fx: { rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-03-01', was: 40 } } } } },
    profiles: [me], groups: [], layers: [], items: [], palette: [], factions: [], unitTypes: [], battles: [],
    govs: {
      TUR: { id: 'TUR', updatedAt: 1, currency: 'TRY', econ: { inflation: 20, interestRate: 10, gdp: 1e12 },
        model: { v: 1, since: '2026-03-01', anc: { i: 10, pi: 20, gdp: 1e12 }, price: 1 } },
    },
  };
}

test('7.8: sunum kipinde bagli kartin enflasyonu sunucuyla ayni (taban 20 + kur soku 6 = 26); istemci bag hesabini kur modulleriyle yukler', async () => {
  store.setState(rawState());
  store.setPresenting(true);
  assert.equal(store.isPresenting(), true);
  await FX.loadFxLib();
  const card = store.view().govs.TUR;
  assert.ok(card, 'kart sunumda gorunur');
  assert.equal(card.model, undefined, 'model gitmez');
  assert.ok(Math.abs(card.econ.inflation - 26) < 1e-9, `etkin enflasyon 26 olmali, ${card.econ.inflation} geldi`);
  store.setPresenting(false);
});

test('7.7, 7.8: "gözüyle bak" delegasyonda sunucunun ek alanlari (Neden? dokumu) istemcide de kurulur; oteki izleyicide yok', async () => {
  await FX.loadFxLib();
  const st = rawState();
  const del = { id: 'd1', username: 'del', displayName: 'Delege', role: 'delegate', groupIds: [] };
  const other = { id: 'd2', username: 'oth', displayName: 'Öteki', role: 'delegate', groupIds: [] };
  st.profiles.push(del, other);
  st.govs.TUR.delegation = { profiles: ['d1'], groups: [] };
  store.setState(st);
  store.setViewAs('d1');
  const mine = store.view().govs.TUR;
  assert.ok(mine && mine.why && mine.why['econ.inflation'], 'delegasyon Neden? dokumunu alir');
  assert.equal(mine.model, undefined);
  store.setViewAs('d2');
  const theirs = store.view().govs.TUR;
  assert.ok(theirs);
  assert.equal(theirs.why, undefined, 'oteki izleyiciye dokum gitmez');
  assert.ok(Math.abs(theirs.econ.inflation - 26) < 1e-9);
  store.setViewAs(null);
});
