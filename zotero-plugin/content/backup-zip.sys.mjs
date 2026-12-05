// Zip archives for Nodus for Zotero backups, with no dependency: written and read one entry
// at a time, so a large backup never sits whole in memory.
//
// Deflate comes from the platform (CompressionStream "deflate-raw"); a caller without it
// in its global scope (a Gecko system module) passes `env` from a window. Names are UTF-8
// (flag bit 11). ZIP64 records are written only when an entry, an offset or the entry
// count needs them, so ordinary backups stay readable by every unzip tool.

const SIG_LOCAL = 0x04034b50, SIG_CENTRAL = 0x02014b50, SIG_END = 0x06054b50;
const SIG_END64 = 0x06064b50, SIG_LOC64 = 0x07064b50;
const MAX32 = 0xffffffff, MAX16 = 0xffff;
export const STORED = 0, DEFLATE = 8;

// Already-compressed data gains nothing from deflate: store it.
const NO_DEFLATE = /\.(zip|gz|tgz|xz|zst|7z|xpi|jpe?g|png|webp|gif|avif|mp3|m4a|aac|ogg|opus|flac|mp4|webm|mov|pdf|epub|docx|xlsx|pptx|f32)$/i;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes, crc = 0) {
  let c = (crc ^ MAX32) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ MAX32) >>> 0;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function streams(env) {
  const g = env || globalThis;
  if (!g.CompressionStream || !g.DecompressionStream || !g.Blob || !g.Response) throw new Error("ZIP_NO_DEFLATE");
  return g;
}
async function pipe(bytes, transform, env) {
  const g = streams(env);
  const out = new g.Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new g.Response(out).arrayBuffer());
}
export const deflateRaw = (bytes, env) => pipe(bytes, new (streams(env).CompressionStream)("deflate-raw"), env);
export const inflateRaw = (bytes, env) => pipe(bytes, new (streams(env).DecompressionStream)("deflate-raw"), env);

function dosDateTime(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

class Bytes {
  constructor(size) { this.buf = new Uint8Array(size); this.view = new DataView(this.buf.buffer); this.at = 0; }
  u16(v) { this.view.setUint16(this.at, v, true); this.at += 2; return this; }
  u32(v) { this.view.setUint32(this.at, v >>> 0, true); this.at += 4; return this; }
  u64(v) { this.view.setUint32(this.at, v % 0x100000000, true); this.view.setUint32(this.at + 4, Math.floor(v / 0x100000000), true); this.at += 8; return this; }
  raw(b) { this.buf.set(b, this.at); this.at += b.length; return this; }
}

/** A zip entry name must be relative and stay inside the archive. */
export function safeEntryName(name) {
  const s = String(name || "");
  if (!s || s.length > 1024 || s.startsWith("/") || /^[A-Za-z]:/.test(s) || s.includes("\\") || s.includes("\0")) return false;
  return s.split("/").every((part, i, all) => part !== ".." && part !== "." && (part !== "" || i === all.length - 1));
}

/**
 * Writes a zip through `sink(bytes)` (called in order; the caller appends to a file).
 * add() takes one whole entry; finish() writes the central directory.
 */
export class ZipWriter {
  constructor(sink, { env } = {}) {
    this.sink = sink; this.env = env; this.offset = 0; this.entries = []; this.names = new Set(); this.done = false;
  }
  async write(bytes) { await this.sink(bytes); this.offset += bytes.length; }
  async add(name, data, { mtime, compress } = {}) {
    if (this.done) throw new Error("ZIP_FINISHED");
    if (!safeEntryName(name)) throw new Error("ZIP_BAD_NAME");
    if (this.names.has(name)) throw new Error("ZIP_DUPLICATE_NAME");
    const bytes = typeof data === "string" ? encoder.encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
    const crc = crc32(bytes);
    let method = STORED, body = bytes;
    if ((compress ?? !NO_DEFLATE.test(name)) && bytes.length > 64) {
      const packed = await deflateRaw(bytes, this.env);
      if (packed.length < bytes.length) { method = DEFLATE; body = packed; }
    }
    const nameBytes = encoder.encode(name);
    const { time, date } = dosDateTime(mtime);
    const big = bytes.length >= MAX32 || body.length >= MAX32;
    const extra = big ? new Bytes(20).u16(0x0001).u16(16).u64(bytes.length).u64(body.length).buf : new Uint8Array(0);
    const head = new Bytes(30 + nameBytes.length + extra.length)
      .u32(SIG_LOCAL).u16(big ? 45 : 20).u16(0x0800).u16(method).u16(time).u16(date).u32(crc)
      .u32(big ? MAX32 : body.length).u32(big ? MAX32 : bytes.length).u16(nameBytes.length).u16(extra.length)
      .raw(nameBytes).raw(extra);
    const offset = this.offset;
    await this.write(head.buf);
    await this.write(body);
    this.names.add(name);
    this.entries.push({ nameBytes, crc, csize: body.length, usize: bytes.length, method, time, date, offset });
    return { name, size: bytes.length, stored: body.length, method };
  }
  async finish() {
    if (this.done) throw new Error("ZIP_FINISHED");
    this.done = true;
    const cdStart = this.offset;
    for (const e of this.entries) {
      const needU = e.usize >= MAX32, needC = e.csize >= MAX32, needO = e.offset >= MAX32;
      const n64 = (needU ? 8 : 0) + (needC ? 8 : 0) + (needO ? 8 : 0);
      const extra = new Bytes(n64 ? 4 + n64 : 0);
      if (n64) { extra.u16(0x0001).u16(n64); if (needU) extra.u64(e.usize); if (needC) extra.u64(e.csize); if (needO) extra.u64(e.offset); }
      const rec = new Bytes(46 + e.nameBytes.length + extra.buf.length)
        .u32(SIG_CENTRAL).u16(n64 ? 45 : 20).u16(n64 ? 45 : 20).u16(0x0800).u16(e.method).u16(e.time).u16(e.date).u32(e.crc)
        .u32(needC ? MAX32 : e.csize).u32(needU ? MAX32 : e.usize).u16(e.nameBytes.length).u16(extra.buf.length).u16(0)
        .u16(0).u16(0).u32(0).u32(needO ? MAX32 : e.offset).raw(e.nameBytes).raw(extra.buf);
      await this.write(rec.buf);
    }
    const cdSize = this.offset - cdStart, count = this.entries.length;
    if (count >= MAX16 || cdStart >= MAX32 || cdSize >= MAX32) {
      const end64At = this.offset;
      await this.write(new Bytes(56).u32(SIG_END64).u64(44).u16(45).u16(45).u32(0).u32(0).u64(count).u64(count).u64(cdSize).u64(cdStart).buf);
      await this.write(new Bytes(20).u32(SIG_LOC64).u32(0).u64(end64At).u32(1).buf);
    }
    await this.write(new Bytes(22).u32(SIG_END).u16(0).u16(0).u16(Math.min(count, MAX16)).u16(Math.min(count, MAX16))
      .u32(Math.min(cdSize, MAX32)).u32(Math.min(cdStart, MAX32)).u16(0).buf);
    return this.offset;
  }
}

const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const u64 = (b, i) => u32(b, i) + u32(b, i + 4) * 0x100000000;

/**
 * Opens a zip through `read(offset, length)` → Uint8Array and its total `size`.
 * Returns its entries and readEntry(entry), which checks the CRC.
 */
export async function openZip(read, size, { env, maxEntries = 500000 } = {}) {
  if (!(size >= 22)) throw new Error("ZIP_NOT_A_ZIP");
  const tailLen = Math.min(size, 22 + MAX16);
  const tailAt = size - tailLen;
  const tail = await read(tailAt, tailLen);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === SIG_END) { end = i; break; }
  if (end < 0) throw new Error("ZIP_NOT_A_ZIP");
  let count = u16(tail, end + 10), cdSize = u32(tail, end + 12), cdStart = u32(tail, end + 16);
  if (count === MAX16 || cdSize === MAX32 || cdStart === MAX32) {
    const loc = end - 20;
    if (loc < 0 || u32(tail, loc) !== SIG_LOC64) throw new Error("ZIP_CORRUPT");
    const end64At = u64(tail, loc + 8);
    const rec = await read(end64At, 56);
    if (u32(rec, 0) !== SIG_END64) throw new Error("ZIP_CORRUPT");
    count = u64(rec, 32); cdSize = u64(rec, 40); cdStart = u64(rec, 48);
  }
  if (count > maxEntries || cdStart + cdSize > size) throw new Error("ZIP_CORRUPT");
  const cd = await read(cdStart, cdSize);
  const entries = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.length || u32(cd, p) !== SIG_CENTRAL) throw new Error("ZIP_CORRUPT");
    const flags = u16(cd, p + 8), method = u16(cd, p + 10), crc = u32(cd, p + 16);
    let csize = u32(cd, p + 20), usize = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
    let offset = u32(cd, p + 42);
    const nameRaw = cd.subarray(p + 46, p + 46 + nameLen);
    const name = flags & 0x0800 ? decoder.decode(nameRaw) : String.fromCharCode(...nameRaw);
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    while (x + 4 <= xEnd) {
      const id = u16(cd, x), len = u16(cd, x + 2);
      if (id === 0x0001) {
        let q = x + 4;
        if (usize === MAX32) { usize = u64(cd, q); q += 8; }
        if (csize === MAX32) { csize = u64(cd, q); q += 8; }
        if (offset === MAX32) { offset = u64(cd, q); q += 8; }
      }
      x += 4 + len;
    }
    if (flags & 0x0001) throw new Error("ZIP_ENCRYPTED");
    entries.push({ name, method, crc, size: usize, compressedSize: csize, offset, dir: name.endsWith("/") });
    p = xEnd + commentLen;
  }
  async function readEntry(entry) {
    const head = await read(entry.offset, 30);
    if (u32(head, 0) !== SIG_LOCAL) throw new Error("ZIP_CORRUPT");
    const dataAt = entry.offset + 30 + u16(head, 26) + u16(head, 28);
    if (dataAt + entry.compressedSize > size) throw new Error("ZIP_CORRUPT");
    const raw = await read(dataAt, entry.compressedSize);
    let bytes;
    if (entry.method === STORED) bytes = raw;
    else if (entry.method === DEFLATE) bytes = await inflateRaw(raw, env);
    else throw new Error("ZIP_UNSUPPORTED_METHOD");
    if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw new Error("ZIP_CRC_MISMATCH");
    return bytes;
  }
  return { entries, readEntry, find: (name) => entries.find((e) => e.name === name) || null };
}
