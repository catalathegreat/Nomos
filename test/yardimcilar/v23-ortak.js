// SPEC-v23 testlerinin ortak parcalari (test degil). Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi.
// Butun klasorler os.tmpdir() altinda; gercek ev klasorune ve kullanicinin veri klasorune hic dokunulmaz.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { LOCAL_BACKUP_FORMAT, MANIFEST, FILE_LIST } from '../../server/local-backup-core.js';

export const tmpDir = (ad = 'yedek') => fs.mkdtempSync(path.join(os.tmpdir(), `nomos-v23-${ad}-`));
export const sil = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
export function yaz(kok, rel, icerik) {
  const abs = path.join(kok, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, icerik);
  return abs;
}
export const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export const A = 's_aaaaaaaa1';
export const B = 's_bbbbbbbb2';
export const C = 's_cccccccc3';
export const MED = 'md_abcdefghijkl12';

export const oturum = (id, ek = {}) => JSON.stringify({
  id, name: `Komite ${id}`, nameEn: `Committee ${id}`, code: 'GIZLIKOD', savedAt: 1000, items: [{ id: 'i1' }, { id: 'i2' }],
  profiles: [{ id: 'p1', role: 'admin', username: 'masa', passHash: 'scrypt$OZET' }],
  tokens: [{ hash: 'JETONOZETI', profileId: 'p1', createdAt: 1 }], ...ek,
});

// Her turden dosya tasiyan veri klasoru
export function ornekVeri(kok) {
  yaz(kok, `sessions/${A}.json`, oturum(A));
  yaz(kok, `sessions/${A}.json.bozuk-2026-11-08T10-15-30-123Z`, '{bozuk');
  yaz(kok, `history/${A}.json`, '{"v":1,"tabs":[]}');
  yaz(kok, `snapshots/${A}/n_round00001.json`, '{"id":"n_round00001","data":{}}');
  yaz(kok, `media/${A}/${MED}`, Buffer.from([0x89, 0x50, 1, 2, 3]));
  yaz(kok, `media/${A}/${MED}.p`, 'kucuk');
  yaz(kok, `media/${A}/${MED}.m`, '{"name":"foto.png"}');
  yaz(kok, `archive/${B}/${B}.json`, oturum(B));
  yaz(kok, `archive/${B}/meta.json`, '{"id":"x"}');
  yaz(kok, `archive/${B}/history.json`, '{}');
  yaz(kok, `archive/${B}/snapshots/n_round00001.json`, '{}');
  yaz(kok, `trash/${C}-2026-11-08T10-15-30-123Z/${C}.json`, oturum(C));
  yaz(kok, `trash/${C}-2026-11-08T10-15-30-123Z/backups/20261108-101530-123.json`, '{"ic":"yedek"}');
  yaz(kok, `migration-backup/${A}-2026-11-08T10-15-30-123Z.json`, oturum(A));
  // girmeyecekler
  yaz(kok, `backups/${A}/20261108-101530-123.json`, '{"ic":"yedek"}');
  yaz(kok, 'icon-cache/1.png', 'IKONICERIGI');
  yaz(kok, 'terrain-cache/1.bin', 'ARAZIICERIGI');
  yaz(kok, '.lock', '{"pid":999999999}');
  yaz(kok, 'kurulum-anahtari.txt', 'KURULUM-ANAHTARI-GIZLI');
  yaz(kok, '.tasindi-kaynak.json', '{"from":"C:/gizli/yol"}');
  yaz(kok, `sessions/${A}.json.123.abcd.tmp`, 'YARIMDOSYA');
  return kok;
}

// Bagimsiz zip okuyucu (merkez dizinden): { ad: { data, mode, method, at, csize } }
export function zipOku(buf) {
  const eocd = buf.length - 22;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const ext = buf.readUInt32LE(p + 38);
    const off = buf.readUInt32LE(p + 42);
    const ad = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const at = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const body = buf.subarray(at, at + csize);
    out[ad] = { data: method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body), mode: ext >>> 16, method, at, csize };
    p += 46 + nlen;
  }
  return out;
}

// Elle kurulan (kotu niyetli de olabilen) zip.
// kayitlar: [{ ad, data, yerelAd?, mode?, flags?, method?, usize?, crc?, body?, off?, yalnizMerkez? }]
export function hamZip(kayitlar) {
  const parts = [];
  const cds = [];
  let at = 0;
  for (const k of kayitlar) {
    const data = Buffer.isBuffer(k.data) ? k.data : Buffer.from(k.data || '');
    const method = k.method ?? 0;
    const body = k.body || (method === 8 ? zlib.deflateRawSync(data) : data);
    const ad = Buffer.from(k.ad, 'utf8');
    const yerel = Buffer.from(k.yerelAd || k.ad, 'utf8');
    const crc = k.crc ?? (zlib.crc32(data) >>> 0);
    const usize = k.usize ?? data.length;
    const flags = k.flags ?? 0x0800;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(usize, 22);
    lh.writeUInt16LE(yerel.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE((3 << 8) | 20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(usize, 24);
    ch.writeUInt16LE(ad.length, 28);
    ch.writeUInt32LE(((k.mode ?? 0o100600) << 16) >>> 0, 38);
    ch.writeUInt32LE(k.off ?? at, 42);
    cds.push(ch, ad);
    if (k.yalnizMerkez) continue; // yalniz merkez dizinde: govdesi baska kaydin icinde (off ile)
    parts.push(lh, yerel, body);
    at += 30 + yerel.length + body.length;
  }
  const cd = Buffer.concat(cds);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(kayitlar.length, 8);
  end.writeUInt16LE(kayitlar.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

// Gecerli manifest ve listeyle yedek kayitlari. dosyalar: [{ path, data, zipAd?, ...ham alanlar }]
export function yedekKayitlari(dosyalar, { liste = (l) => l, manifest = (m) => m, createdAt = 1000, source = 'x' } = {}) {
  const buf = (d) => (Buffer.isBuffer(d.data) ? d.data : Buffer.from(d.data));
  const files = liste(dosyalar.map((d) => ({ path: d.path, size: d.usize ?? buf(d).length, sha256: sha(buf(d)) })));
  const listBuf = Buffer.from(JSON.stringify({ format: LOCAL_BACKUP_FORMAT, files }));
  const m = manifest({
    format: LOCAL_BACKUP_FORMAT, version: 1, createdAt, counts: { open: dosyalar.length, archived: 0, deleted: 0 }, source,
    committees: dosyalar.map((d, i) => ({ id: `k${i}`, where: 'sessions', name: d.path })), listSha256: sha(listBuf),
  });
  return [
    ...dosyalar.map((d) => ({ ...d, ad: d.zipAd ?? `veri/${d.path}`, data: buf(d) })),
    { ad: FILE_LIST, data: listBuf },
    { ad: MANIFEST, data: JSON.stringify(m) },
  ];
}

export async function bekle(kosul, ms = 8000) {
  const son = Date.now() + ms;
  for (;;) {
    const v = await kosul();
    if (v) return v;
    if (Date.now() > son) throw new Error('kosul zamaninda tutmadi');
    await new Promise((r) => setTimeout(r, 20));
  }
}
