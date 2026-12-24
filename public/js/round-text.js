// Zorby Map: kurgusal Model BM kriz haritasi. Kayit noktasi siniri dolunca hangi kaydin silinecegi ve silindigi (SPEC-v46 O4).
import { t, pick } from '/shared/i18n.js';

export const dropText = (name) => t("Kayıt noktası sınırı dolu: en eski kayıt ('{name}') silinecek.", "The save point limit is full: the oldest save point ('{name}') will be deleted.", { name });
// Islemin yaniti: gercekten silinen elle alinmis kayit (bossa '')
export const droppedText = (res) => (res && res.dropped ? ` ${t("Sınır dolu olduğu için en eski kayıt ('{name}') silindi.", "The oldest save point ('{name}') was deleted because the limit was full.", { name: pick(res.dropped, 'name') })}` : '');
