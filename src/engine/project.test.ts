import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pattern } from './pattern.ts';
import { checkPattern, checkPatternSettings, exportCsv, exportSvg, parseProject, serializeProject } from './project.ts';

function fixture(): Pattern {
  return {
    id: 'pattern-1',
    name: 'Bracelet',
    width: 3,
    height: 2,
    cells: ['a', 'a', 'b', 'b', 'a', 'a'],
    palette: [{ id: 'a', name: 'Red', hex: '#f00' }, { id: 'b', name: 'Blue', hex: '#123ABC' }],
    startingDirection: 'forward',
  };
}

function csvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' && csv[i + 1] === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; i++;
    } else field += c;
  }
  assert.equal(quoted, false);
  assert.equal(field, '');
  assert.deepEqual(row, []);
  return rows;
}

test('versioned projects round-trip exactly', () => {
  const pattern = fixture();
  const json = serializeProject(pattern);
  assert.equal(JSON.parse(json).version, 1);
  assert.deepEqual(parseProject(json), pattern);
});

test('rejects invalid JSON, schema, versions, and invalid patterns', () => {
  for (const json of ['', '{', 'null', '[]', '{}',
    JSON.stringify({ version: 2, pattern: fixture() }),
    JSON.stringify({ version: 1, pattern: fixture(), extra: true }),
    JSON.stringify({ version: 1, pattern: { ...fixture(), extra: true } }),
    JSON.stringify({ version: 1, pattern: { ...fixture(), cells: ['missing'] } }),
    JSON.stringify({ version: 1, pattern: { ...fixture(), width: 0 } }),
    JSON.stringify({ version: 1, pattern: { ...fixture(), palette: [{ id: 'a', name: 'x', hex: 'red' }] } }),
  ]) assert.throws(() => parseProject(json));
  assert.throws(() => serializeProject({ ...fixture(), cells: [] }));
});

test('bounds project size, cells, palette and text before validation', () => {
  assert.throws(() => parseProject(' '.repeat(8 * 1024 * 1024 + 1)));
  assert.throws(() => parseProject(JSON.stringify({ version: 1, pattern: { ...fixture(), width: 250001, height: 1 } })));
  assert.throws(() => serializeProject({ ...fixture(), name: 'x'.repeat(257) }));
  assert.throws(() => serializeProject({ ...fixture(), palette: Array(4097).fill(fixture().palette[0]) }));
});

test('SVG escapes text and only emits validated palette colors', () => {
  const pattern = fixture();
  pattern.name = `a<&>"'\u0001😀`;
  const svg = exportSvg(pattern);
  assert.match(svg, /<title>a&lt;&amp;&gt;&quot;&apos;�😀<\/title>/u);
  assert.match(svg, /viewBox="0 0 3 2"/);
  assert.equal((svg.match(/<rect /g) ?? []).length, 6);
  assert.match(svg, /x="2" y="0" width="1" height="1" fill="#123ABC"/);
  pattern.palette[0].hex = '#fff" onload="alert(1)';
  assert.throws(() => exportSvg(pattern));
});

test('CSV preserves grid, palette and alternating instruction runs', () => {
  const rows = csvRows(exportCsv(fixture()));
  assert.deepEqual(rows.slice(0, 4), [
    ['Grid'], ['Row', 'Column 1', 'Column 2', 'Column 3'],
    ['1', 'a', 'a', 'b'], ['2', 'b', 'a', 'a'],
  ]);
  assert.deepEqual(rows.slice(10), [
    ['1', 'forward', '1', '2', 'a', '2'],
    ['1', 'forward', '3', '3', 'b', '1'],
    ['2', 'backward', '3', '2', 'a', '2'],
    ['2', 'backward', '1', '1', 'b', '1'],
  ]);
  const reverse = fixture();
  reverse.startingDirection = 'backward';
  assert.deepEqual(csvRows(exportCsv(reverse))[10], ['1', 'backward', '3', '3', 'b', '1']);
});

test('CSV quotes arbitrary text and neutralizes spreadsheet formulas', () => {
  const pattern = fixture();
  pattern.palette[0].id = '=SUM(1,2)';
  pattern.palette[0].name = ' \t@evil,"quoted"\nline';
  pattern.cells = pattern.cells.map(id => id === 'a' ? pattern.palette[0].id : id);
  const rows = csvRows(exportCsv(pattern));
  assert.equal(rows[2][1], "'=SUM(1,2)");
  assert.deepEqual(rows[6], ["'=SUM(1,2)", '\' \t@evil,"quoted"\nline', '#f00']);
  assert.equal(rows[10][4], "'=SUM(1,2)");
});

test('very wide grids export without exceeding argument limits', () => {
  const pattern = fixture();
  pattern.width = 150_000;
  pattern.height = 1;
  pattern.cells = Array(pattern.width).fill('a');
  assert.match(exportCsv(pattern), /"150000","a","150000"/);
});

test('checkPatternSettings checks limits and palette without reading cells', () => {
  const pattern = fixture();
  checkPatternSettings(pattern);
  checkPattern(pattern);
  assert.throws(() => checkPatternSettings({ ...pattern, name: 'x'.repeat(257) }), /Invalid or oversized/);
  assert.throws(() => checkPatternSettings({ ...pattern, palette: [...pattern.palette, { id: 'a', name: 'Twice', hex: '#000000' }] }), /Duplicate/);
  assert.throws(() => checkPatternSettings({ ...pattern, palette: [{ id: 'a', name: 'Bad', hex: 'red' }] }), /hex/);
  assert.throws(() => checkPatternSettings({ ...pattern, cells: pattern.cells.slice(1) }), /cells length/);
  // Cell contents are the caller's responsibility here; the full check still catches them.
  const stray = { ...pattern, cells: pattern.cells.map(() => 'missing') };
  checkPatternSettings(stray);
  assert.throws(() => checkPattern(stray), /unknown palette color/);
});
