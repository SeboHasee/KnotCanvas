import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, isSafeEntryName, looksLikeZip, zipRead, zipWrite } from './zip.ts';

const text = (value: string) => new TextEncoder().encode(value);
const read = (data: Uint8Array) => new TextDecoder().decode(data);

/** Hand-build an archive so tests can lie in the headers. */
function craft(entries: { name: string; method: number; packed: Uint8Array; size: number; crc: number; flags?: number }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = text(e.name);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, e.flags ?? 0, true); lv.setUint16(8, e.method, true);
    lv.setUint32(14, e.crc, true); lv.setUint32(18, e.packed.length, true); lv.setUint32(22, e.size, true); lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const header = new Uint8Array(46 + name.length);
    const cv = new DataView(header.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(8, e.flags ?? 0, true); cv.setUint16(10, e.method, true);
    cv.setUint32(16, e.crc, true); cv.setUint32(20, e.packed.length, true); cv.setUint32(24, e.size, true);
    cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
    header.set(name, 46);
    parts.push(local, e.packed);
    central.push(header);
    offset += local.length + e.packed.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) { out.set(part, at); at += part.length; }
  return out;
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(text('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test('round trip preserves names, order and bytes, compressed or stored', async () => {
  const big = new Uint8Array(100_000).fill(7);
  const archive = await zipWrite([
    { name: 'mimetype', data: text('application/x-test'), compress: false },
    { name: 'a/b.json', data: text('{"x":1}') },
    { name: 'cells/layer-1.bin', data: big },
    { name: 'empty', data: new Uint8Array() },
  ]);
  assert.equal(looksLikeZip(archive), true);
  assert.ok(archive.length < 10_000, 'repetitive data is deflated');
  assert.equal(read(archive.subarray(30, 38)), 'mimetype');
  const entries = await zipRead(archive);
  assert.deepEqual([...entries.keys()], ['mimetype', 'a/b.json', 'cells/layer-1.bin', 'empty']);
  assert.equal(read(entries.get('a/b.json')!), '{"x":1}');
  assert.deepEqual(entries.get('cells/layer-1.bin'), big);
  assert.equal(entries.get('empty')!.length, 0);
});

test('output is deterministic', async () => {
  const make = () => zipWrite([{ name: 'a', data: text('hello hello hello hello') }]);
  assert.deepEqual(await make(), await make());
});

test('archives interoperate with an independent ZIP implementation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'knotcanvas-zip-'));
  try {
    const ours = join(directory, 'ours.zip');
    writeFileSync(ours, await zipWrite([{ name: 'dir/hello.txt', data: text('hello '.repeat(200)) }, { name: 'raw.bin', data: new Uint8Array([0, 1, 2, 255]), compress: false }]));
    const listing = execFileSync('python3', ['-c', `
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(sorted(z.namelist()), len(z.read('dir/hello.txt')), list(z.read('raw.bin')))
`, ours], { encoding: 'utf8' }).trim();
    assert.equal(listing, "['dir/hello.txt', 'raw.bin'] 1200 [0, 1, 2, 255]");

    const theirs = join(directory, 'theirs.zip');
    execFileSync('python3', ['-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('folder/', '')
    z.writestr('folder/data.json', '{"k":' + '1' * 500 + '}')
    z.writestr(zipfile.ZipInfo('stored.txt'), 'plain')
`, theirs]);
    const entries = await zipRead(new Uint8Array(readFileSync(theirs)));
    assert.deepEqual([...entries.keys()], ['folder/data.json', 'stored.txt']);
    assert.equal(read(entries.get('folder/data.json')!).length, 506);
    assert.equal(read(entries.get('stored.txt')!), 'plain');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('entry names must be plain relative paths', () => {
  for (const good of ['manifest.json', 'cells/layer-1.bin', 'a/b/c_d.e']) assert.equal(isSafeEntryName(good), true, good);
  for (const bad of ['', '/abs', '../up', 'a/../b', 'a//b', 'a/', './a', 'a\\b', 'C:/x', 'ü.json', 'a b', 'x'.repeat(129)]) {
    assert.equal(isSafeEntryName(bad), false, bad);
  }
});

test('writer refuses unsafe, duplicate and excessive entries', async () => {
  await assert.rejects(zipWrite([{ name: '../x', data: text('a') }]), /Unsafe/);
  await assert.rejects(zipWrite([{ name: 'x', data: text('a') }, { name: 'x', data: text('b') }]), /Duplicate/);
  await assert.rejects(zipWrite([{ name: 'x', data: new Uint8Array(11) }], { maxEntries: 4, maxEntryBytes: 10, maxTotalBytes: 100, maxNameLength: 16 }), /too large/);
  await assert.rejects(zipWrite(Array.from({ length: 5 }, (_, i) => ({ name: `f${i}`, data: text('a') })), { maxEntries: 4, maxEntryBytes: 10, maxTotalBytes: 100, maxNameLength: 16 }), /Too many/);
});

test('reader rejects path traversal, duplicates, encryption and unknown compression', async () => {
  const ok = { method: 0, packed: text('hi'), size: 2, crc: crc32(text('hi')) };
  await assert.rejects(zipRead(craft([{ ...ok, name: '../evil' }])), /unsafe entry name/);
  await assert.rejects(zipRead(craft([{ ...ok, name: '/etc/passwd' }])), /unsafe entry name/);
  await assert.rejects(zipRead(craft([{ ...ok, name: 'a' }, { ...ok, name: 'a' }])), /duplicate entry/);
  await assert.rejects(zipRead(craft([{ ...ok, name: 'a', flags: 1 }])), /encrypted/);
  await assert.rejects(zipRead(craft([{ ...ok, name: 'a', method: 12 }])), /unsupported compression/);
  assert.equal((await zipRead(craft([{ ...ok, name: 'a' }]))).size, 1);
});

test('reader enforces entry-count and size limits from the directory', async () => {
  const limits = { maxEntries: 2, maxEntryBytes: 10, maxTotalBytes: 15, maxNameLength: 16 };
  const entry = (name: string, length: number) => {
    const data = new Uint8Array(length).fill(65);
    return { name, method: 0, packed: data, size: length, crc: crc32(data) };
  };
  await assert.rejects(zipRead(craft([entry('a', 1), entry('b', 1), entry('c', 1)]), limits), /too many entries/);
  await assert.rejects(zipRead(craft([entry('a', 11)]), limits), /too large/);
  await assert.rejects(zipRead(craft([entry('a', 8), entry('b', 8)]), limits), /contents are too large/);
  await assert.rejects(zipRead(craft([entry('long-name-over-limit', 1)]), limits), /unsafe entry name/);
});

test('reader stops inflating when an entry is larger than it declares', async () => {
  const bomb = new Uint8Array(1_000_000);
  const packed = new Uint8Array(deflateRawSync(bomb));
  assert.ok(packed.length < 2000);
  await assert.rejects(zipRead(craft([{ name: 'bomb', method: 8, packed, size: 100, crc: crc32(bomb) }])), /could not be decompressed/);
});

test('reader rejects wrong sizes, bad checksums, corrupt data and truncation', async () => {
  const data = text('hello world, hello world, hello world');
  const packed = new Uint8Array(deflateRawSync(data));
  await assert.rejects(zipRead(craft([{ name: 'a', method: 8, packed, size: data.length + 5, crc: crc32(data) }])), /inconsistent size/);
  await assert.rejects(zipRead(craft([{ name: 'a', method: 8, packed, size: data.length, crc: 1 }])), /checksum mismatch/);
  await assert.rejects(zipRead(craft([{ name: 'a', method: 0, packed: data, size: data.length - 1, crc: crc32(data) }])), /inconsistent size/);
  await assert.rejects(zipRead(craft([{ name: 'a', method: 8, packed: new Uint8Array([255, 255, 255, 255]), size: 10, crc: 0 }])), /could not be decompressed/);
  const good = await zipWrite([{ name: 'a', data }]);
  await assert.rejects(zipRead(good.subarray(0, good.length - 5)), /missing end record/);
  await assert.rejects(zipRead(text('{"version":1}')), /not a ZIP file/);
  const shifted = good.slice();
  new DataView(shifted.buffer).setUint32(shifted.length - 6, 0xfffffff0, true);
  await assert.rejects(zipRead(shifted), /out of range/);
});
