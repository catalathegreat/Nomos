// SPEC-v46 O10: yeni komite gercekci ayarlarla dogar (shared/schema.js NEW_SESSION_BALANCE). Eski kurallari anlatan testler oturumu v45
// komitesinin dengesine alir: bu, v45 ve oncesinde kurulmus bir komitenin kayittaki halidir. Kurgusal oyun verisi.
import { storedBalance, BALANCE_DEFAULTS } from '../../shared/schema.js';

export const V45_BALANCE = Object.freeze({ ...BALANCE_DEFAULTS, civilianVolume: 1, siegeDrain: 1 });
export function v45Rules(s) {
  s.balance = storedBalance(V45_BALANCE);
  return s;
}
