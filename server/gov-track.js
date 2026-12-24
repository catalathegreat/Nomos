// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkenin gidisini okuma ucu (docs/SPEC-v44.md 3.1).
// GET /sessions/:sid/gov-track/:owner -> { track: [...] | null } (bicim: shared/gov-track.js). Her giris okur, kimse yazmaz: gidis ne
// durumla ne yamayla gider. Kriz Masasi ham diziyi, ulkenin delegasyonu kendi degerlerini, otekiler yalniz o ay da bugun de herkese acik olani
// alir. Gorunmeyen devletin, olmayan kartin ve bilinmeyen kodun yaniti aynidir (404).
import { canSeeEntity, inParties, isAdmin } from '../shared/visibility.js';
import { isGovKey, isStateKey } from '../shared/gov.js';
import { trackFor } from '../shared/gov-track.js';

// Izleyiciye giden gidis: undefined (kart yok ya da gorunmuyor) | null (henuz ay gecmedi) | dizi
export function trackOf(session, profile, owner) {
  const govs = session.govs && typeof session.govs === 'object' ? session.govs : {};
  const card = isGovKey(owner) && Object.hasOwn(govs, owner) ? govs[owner] : null;
  if (!card) return undefined;
  if (isAdmin(profile)) return card.track || null;
  if (isStateKey(owner)) {
    const it = session.items.find((x) => x.id === owner);
    if (!it || !canSeeEntity(profile, it, session.layers.find((l) => l.id === it.layerId))) return undefined;
  }
  return trackFor(card.track, { delegation: inParties(card.delegation, profile), secret: card.secret });
}

export function registerGovTrackRoutes(router, { tokenOf, HttpError }) {
  router.get('/sessions/:sid/gov-track/:owner', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    const track = found.session.id === req.params.sid && found.profile ? trackOf(found.session, found.profile, req.params.owner) : undefined;
    if (track === undefined) throw new HttpError(404, 'Ülke durumu bulunamadı', 'Country status not found');
    res.json({ track });
  });
}
