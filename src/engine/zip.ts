/**
 * Minimal ZIP reader and writer for project files. No dependencies; compression
 * uses the platform's CompressionStream, available in browsers, WebView2 and Node.
 *
 * The reader is deliberately strict. It accepts only what the writer produces
 * plus ordinary archives made by common tools, and enforces limits before and
 * while inflating so a hostile file cannot exhaust memory or smuggle paths.
 */

export type ZipEntry = { name: string; data: Uint8Array; compress?: boolean };

export type ZipLimits = {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  maxNameLength: number;
};

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 64,
  maxEntryBytes: 32 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
  maxNameLength: 128,
};

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const STORED = 0;
const DEFLATED = 8;
// 1980-01-01 00:00, so identical projects produce identical bytes.
const DOS_TIME = 0;
const DOS_DATE = 0x21;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** True when the bytes start with a ZIP local-file signature. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Entry names are relative, forward-slash, plain ASCII paths with no `.` or `..` segments. */
export function isSafeEntryName(name: string, maxLength = DEFAULT_ZIP_LIMITS.maxNameLength): boolean {
  if (name.length === 0 || name.length > maxLength) return false;
  if (!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(name)) return false;
  return name.split('/').every(segment => segment !== '.' && segment !== '..');
}

async function transform(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Failures surface through the readable side; these must not become unhandled rejections.
  void writer.write(data as BufferSource).catch(() => {});
  void writer.close().catch(() => {});
  const reader = (stream.readable as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new Error('Archive entry is larger than declared');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

/** Build a ZIP archive. Entries are deflated unless `compress` is false. */
export async function zipWrite(entries: ZipEntry[], limits: ZipLimits = DEFAULT_ZIP_LIMITS): Promise<Uint8Array> {
  if (entries.length > limits.maxEntries) throw new Error('Too many archive entries');
  const names = new Set<string>();
  const encoder = new TextEncoder();
  const prepared: { name: Uint8Array; method: number; crc: number; packed: Uint8Array; size: number }[] = [];
  let total = 0;
  for (const entry of entries) {
    if (!isSafeEntryName(entry.name, limits.maxNameLength)) throw new Error(`Unsafe archive entry name: ${entry.name}`);
    if (names.has(entry.name)) throw new Error(`Duplicate archive entry: ${entry.name}`);
    names.add(entry.name);
    if (entry.data.length > limits.maxEntryBytes) throw new Error(`Archive entry is too large: ${entry.name}`);
    total += entry.data.length;
    if (total > limits.maxTotalBytes) throw new Error('Archive is too large');
    let method = STORED;
    let packed = entry.data;
    if (entry.compress !== false && entry.data.length > 0) {
      const deflated = await transform(entry.data, new CompressionStream('deflate-raw'), Number.MAX_SAFE_INTEGER);
      if (deflated.length < entry.data.length) { method = DEFLATED; packed = deflated; }
    }
    prepared.push({ name: encoder.encode(entry.name), method, crc: crc32(entry.data), packed, size: entry.data.length });
  }

  const localSize = prepared.reduce((sum, e) => sum + 30 + e.name.length + e.packed.length, 0);
  const centralSize = prepared.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let offset = 0;
  const offsets: number[] = [];
  for (const e of prepared) {
    offsets.push(offset);
    view.setUint32(offset, LOCAL_SIGNATURE, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, e.method, true);
    view.setUint16(offset + 10, DOS_TIME, true);
    view.setUint16(offset + 12, DOS_DATE, true);
    view.setUint32(offset + 14, e.crc, true);
    view.setUint32(offset + 18, e.packed.length, true);
    view.setUint32(offset + 22, e.size, true);
    view.setUint16(offset + 26, e.name.length, true);
    view.setUint16(offset + 28, 0, true);
    out.set(e.name, offset + 30);
    out.set(e.packed, offset + 30 + e.name.length);
    offset += 30 + e.name.length + e.packed.length;
  }
  const centralStart = offset;
  prepared.forEach((e, index) => {
    view.setUint32(offset, CENTRAL_SIGNATURE, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 10, e.method, true);
    view.setUint16(offset + 12, DOS_TIME, true);
    view.setUint16(offset + 14, DOS_DATE, true);
    view.setUint32(offset + 16, e.crc, true);
    view.setUint32(offset + 20, e.packed.length, true);
    view.setUint32(offset + 24, e.size, true);
    view.setUint16(offset + 28, e.name.length, true);
    // extra, comment, disk, internal attrs, external attrs are zero
    view.setUint32(offset + 42, offsets[index], true);
    out.set(e.name, offset + 46);
    offset += 46 + e.name.length;
  });
  view.setUint32(offset, END_SIGNATURE, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralSize, true);
  view.setUint32(offset + 16, centralStart, true);
  return out;
}

/** Read every entry of a ZIP archive, enforcing the limits. Directory entries are skipped. */
export async function zipRead(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Promise<Map<string, Uint8Array>> {
  const fail = (message: string): never => { throw new Error(`Invalid project archive: ${message}`); };
  if (!looksLikeZip(bytes)) fail('not a ZIP file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // The end record is at the very end unless the archive has a comment (at most 65,535 bytes).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === END_SIGNATURE && i + 22 + view.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0) fail('missing end record');
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) fail('multi-disk archives are not supported');
  const count = view.getUint16(end + 10, true);
  if (count !== view.getUint16(end + 8, true)) fail('inconsistent entry count');
  const centralSize = view.getUint32(end + 12, true);
  const centralStart = view.getUint32(end + 16, true);
  if (count === 0xffff || centralSize === 0xffffffff || centralStart === 0xffffffff) fail('ZIP64 archives are not supported');
  if (count > limits.maxEntries) fail('too many entries');
  if (centralStart + centralSize > end) fail('directory is out of range');

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const directory: { name: string; method: number; crc: number; packedSize: number; size: number; localOffset: number }[] = [];
  const names = new Set<string>();
  let offset = centralStart;
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > centralStart + centralSize || view.getUint32(offset, true) !== CENTRAL_SIGNATURE) fail('damaged directory');
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const packedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const next = offset + 46 + nameLength + extraLength + commentLength;
    if (next > centralStart + centralSize) fail('damaged directory');
    let name = '';
    try {
      name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    } catch {
      fail('entry name is not valid UTF-8');
    }
    offset = next;
    if (flags & 0x1) fail('encrypted entries are not supported');
    if (name.endsWith('/') && size === 0) {
      if (!isSafeEntryName(name.slice(0, -1), limits.maxNameLength)) fail('unsafe entry name');
      continue;
    }
    if (!isSafeEntryName(name, limits.maxNameLength)) fail('unsafe entry name');
    if (names.has(name)) fail(`duplicate entry ${name}`);
    names.add(name);
    if (method !== STORED && method !== DEFLATED) fail(`unsupported compression in ${name}`);
    if (packedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) fail('ZIP64 archives are not supported');
    if (size > limits.maxEntryBytes) fail(`${name} is too large`);
    total += size;
    if (total > limits.maxTotalBytes) fail('contents are too large');
    if (method === STORED && packedSize !== size) fail(`inconsistent size for ${name}`);
    directory.push({ name, method, crc, packedSize, size, localOffset });
  }
  if (offset !== centralStart + centralSize) fail('damaged directory');

  const result = new Map<string, Uint8Array>();
  for (const entry of directory) {
    const local = entry.localOffset;
    if (local + 30 > centralStart || view.getUint32(local, true) !== LOCAL_SIGNATURE) fail(`damaged entry ${entry.name}`);
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (dataStart + entry.packedSize > centralStart) fail(`${entry.name} is out of range`);
    const packed = bytes.subarray(dataStart, dataStart + entry.packedSize);
    let data: Uint8Array;
    if (entry.method === STORED) {
      data = packed.slice();
    } else {
      try {
        data = await transform(packed, new DecompressionStream('deflate-raw'), entry.size);
      } catch {
        data = fail(`${entry.name} could not be decompressed`);
      }
    }
    if (data.length !== entry.size) fail(`inconsistent size for ${entry.name}`);
    if (crc32(data) !== entry.crc) fail(`checksum mismatch in ${entry.name}`);
    result.set(entry.name, data);
  }
  return result;
}
