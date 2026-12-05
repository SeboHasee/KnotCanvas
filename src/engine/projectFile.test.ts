import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CONSTRUCTION } from './construction.ts';
import type { Pattern } from './pattern.ts';
import { createPattern } from './pattern.ts';
import { serializeProject } from './project.ts';
import { PROJECT_MIME_TYPE, decodeProjectFile, encodeProjectFile, type ProjectDocument } from './projectFile.ts';
import { zipRead, zipWrite, type ZipEntry } from './zip.ts';

const text = (value: string) => new TextEncoder().encode(value);
const json = (data: Uint8Array) => JSON.parse(new TextDecoder().decode(data)) as Record<string, unknown>;

function sample(): ProjectDocument {
  const pattern: Pattern = {
    id: 'pattern-1', name: 'Blüte ✳', width: 3, height: 2,
    cells: ['a', 'a', 'b', 'b', 'c', 'a'],
    palette: [{ id: 'a', name: 'Red', hex: '#f00' }, { id: 'b', name: 'Blue', hex: '#123ABC' }, { id: 'c', name: 'Green', hex: '#0f0' }],
    startingDirection: 'backward',
  };
  return { pattern, construction: { baseStringAxis: 'rows', buildFrom: 'end', knotAspectRatio: 1.2, technique: { id: 'multi-colour', settings: { straightEdges: true } } } };
}

/** Re-pack a valid file with some entries replaced or removed. */
async function tamper(change: (entries: Map<string, Uint8Array>) => void): Promise<Uint8Array> {
  const entries = await zipRead(await encodeProjectFile(sample(), '0.1.0'));
  change(entries);
  return zipWrite([...entries].map(([name, data]): ZipEntry => ({ name, data, compress: name !== 'mimetype' })));
}
const patchJson = (name: string, patch: (value: Record<string, unknown>) => void) => (entries: Map<string, Uint8Array>) => {
  const value = json(entries.get(name)!);
  patch(value);
  entries.set(name, text(JSON.stringify(value)));
};

test('version 2 round trip preserves the pattern and construction settings', async () => {
  const bytes = await encodeProjectFile(sample(), '0.1.0');
  const decoded = await decodeProjectFile(bytes);
  assert.equal(decoded.sourceVersion, 2);
  assert.deepEqual(decoded.pattern, sample().pattern);
  assert.deepEqual(decoded.construction, sample().construction);
  assert.deepEqual(await encodeProjectFile(sample(), '0.1.0'), bytes, 'encoding is deterministic');
});

test('the container has the documented layout', async () => {
  const bytes = await encodeProjectFile(sample(), '0.1.0');
  assert.equal(new TextDecoder().decode(bytes.subarray(30, 38)), 'mimetype');
  assert.equal(new TextDecoder().decode(bytes.subarray(38, 38 + PROJECT_MIME_TYPE.length)), PROJECT_MIME_TYPE);
  const entries = await zipRead(bytes);
  assert.deepEqual([...entries.keys()], ['mimetype', 'manifest.json', 'design.json', 'construction.json', 'cells/layer-1.bin']);
  assert.deepEqual(json(entries.get('manifest.json')!), {
    format: 'knotcanvas', formatVersion: 2, requires: [], app: { name: 'KnotCanvas', version: '0.1.0' }, id: 'pattern-1', name: 'Blüte ✳',
  });
  assert.deepEqual(json(entries.get('construction.json')!), {
    baseStringAxis: 'rows', buildFrom: 'end', knotAspectRatio: 1.2, technique: { id: 'multi-colour', settings: { straightEdges: true } }, firstRowDirection: 'left',
  });
  // Little-endian 16-bit palette indices, row-major: a a b / b c a
  assert.deepEqual([...entries.get('cells/layer-1.bin')!], [0, 0, 0, 0, 1, 0, 1, 0, 2, 0, 0, 0]);
});

test('the saved version 1 fixture migrates without loss', async () => {
  const bytes = new Uint8Array(readFileSync(new URL('./fixtures/v1-heart.knotcanvas', import.meta.url)));
  const decoded = await decodeProjectFile(bytes);
  assert.equal(decoded.sourceVersion, 1);
  assert.deepEqual(decoded.construction, DEFAULT_CONSTRUCTION);
  assert.deepEqual(decoded.pattern, {
    id: 'fixture-v1', name: 'Hërz ♥ v1', width: 4, height: 3,
    cells: ['w', 'r', 'r', 'w', 'r', 'r', 'r', 'r', 'w', 'r', 'k', 'w'],
    palette: [{ id: 'w', name: 'White', hex: '#FFFFFF' }, { id: 'r', name: 'Red', hex: '#f00' }, { id: 'k', name: 'Black', hex: '#000000' }, { id: 'unused', name: 'Unused', hex: '#123456' }],
    startingDirection: 'backward',
  });
  // Saving as version 2 and reopening gives the same document, and the version 1 text is recoverable from it.
  const again = await decodeProjectFile(await encodeProjectFile(decoded, '0.1.0'));
  assert.deepEqual(again.pattern, decoded.pattern);
  assert.equal(serializeProject(again.pattern), new TextDecoder().decode(bytes));
});

test('version is detected by content, not by name', async () => {
  const v1 = text(`  \n${serializeProject(createPattern(2, 2))}`);
  assert.equal((await decodeProjectFile(v1)).sourceVersion, 1);
  await assert.rejects(decodeProjectFile(text('hello')), /not a KnotCanvas project/);
  await assert.rejects(decodeProjectFile(new Uint8Array([0xff, 0xfe, 0x00])), /not a KnotCanvas project/);
  await assert.rejects(decodeProjectFile(text('{"version":3,"pattern":{}}')), /Unsupported project version/);
  await assert.rejects(decodeProjectFile(await zipWrite([{ name: 'word/document.xml', data: text('<x/>') }])), /not a KnotCanvas project/);
});

test('a project at the cell and palette limits round trips', async () => {
  const pattern = createPattern(500, 500, 'Big');
  pattern.palette = Array.from({ length: 4096 }, (_, i) => ({ id: `color-${i + 1}`, name: `Color ${i + 1}`, hex: '#abcdef' }));
  pattern.cells = pattern.cells.map((_, i) => `color-${(i % 4096) + 1}`);
  const bytes = await encodeProjectFile({ pattern, construction: { ...DEFAULT_CONSTRUCTION } });
  const decoded = await decodeProjectFile(bytes);
  assert.deepEqual(decoded.pattern.cells, pattern.cells);
  assert.equal(decoded.pattern.palette.length, 4096);
});

test('encoding refuses invalid or oversized projects', async () => {
  const construction = { ...DEFAULT_CONSTRUCTION };
  await assert.rejects(encodeProjectFile({ pattern: createPattern(501, 500), construction }), /maximum number of cells/);
  const unknownCell = createPattern(2, 2);
  unknownCell.cells[0] = 'nope';
  await assert.rejects(encodeProjectFile({ pattern: unknownCell, construction }), /unknown palette color/);
  await assert.rejects(encodeProjectFile({ pattern: createPattern(2, 2, 'x'.repeat(257)), construction }), /too long/);
  await assert.rejects(encodeProjectFile({ pattern: createPattern(2, 2), construction: { ...construction, knotAspectRatio: 99 } }), /aspect ratio/);
});

test('files from a newer version or needing unknown features are refused with a clear message', async () => {
  await assert.rejects(decodeProjectFile(await tamper(patchJson('manifest.json', m => { m.formatVersion = 3; }))), /newer version of KnotCanvas/);
  await assert.rejects(decodeProjectFile(await tamper(patchJson('manifest.json', m => { m.requires = ['layers']; }))), /does not support \(layers\)/);
});

test('malformed version 2 files are rejected', async () => {
  const cases: [string, (entries: Map<string, Uint8Array>) => void, RegExp][] = [
    ['wrong mimetype', e => e.set('mimetype', text('application/zip')), /not a KnotCanvas project/],
    ['missing manifest', e => e.delete('manifest.json'), /manifest.json is missing/],
    ['manifest not JSON', e => e.set('manifest.json', text('{')), /not valid JSON/],
    ['extra manifest field', patchJson('manifest.json', m => { m.extra = 1; }), /unexpected manifest fields/],
    ['old format version', patchJson('manifest.json', m => { m.formatVersion = 1; }), /unsupported format version/],
    ['long name', patchJson('manifest.json', m => { m.name = 'x'.repeat(257); }), /bad project name/],
    ['empty name', patchJson('manifest.json', m => { m.name = ' '; }), /non-empty/],
    ['zero width', patchJson('design.json', d => { d.width = 0; }), /bad dimensions/],
    ['too many cells', patchJson('design.json', d => { d.width = 501; d.height = 500; }), /bad dimensions/],
    ['size mismatch', patchJson('design.json', d => { d.width = 4; }), /does not match the dimensions/],
    ['empty palette', patchJson('design.json', d => { d.palette = []; }), /bad palette/],
    ['bad hex', patchJson('design.json', d => { (d.palette as { hex: string }[])[0].hex = 'red'; }), /hex/],
    ['duplicate colour id', patchJson('design.json', d => { (d.palette as { id: string }[])[1].id = 'a'; }), /Duplicate palette/],
    ['two layers', patchJson('design.json', d => { d.layers = [...(d.layers as unknown[]), ...(d.layers as unknown[])]; }), /exactly one layer/],
    ['layer points nowhere', patchJson('design.json', d => { (d.layers as { cells: string }[])[0].cells = 'cells/missing.bin'; }), /does not match the dimensions/],
    ['cell index out of range', e => e.set('cells/layer-1.bin', new Uint8Array([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), /not in the palette/],
    ['transparent cell on the only layer', e => e.set('cells/layer-1.bin', new Uint8Array([255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), /not in the palette/],
    ['missing construction', e => e.delete('construction.json'), /construction.json is missing/],
    ['bad direction', patchJson('construction.json', c => { c.firstRowDirection = 'up'; }), /first-row direction/],
    ['bad axis', patchJson('construction.json', c => { c.baseStringAxis = 'z'; }), /base-string axis/],
  ];
  for (const [label, change, expected] of cases) {
    await assert.rejects(decodeProjectFile(await tamper(change)), expected, label);
  }
});
