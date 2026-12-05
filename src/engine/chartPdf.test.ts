import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildChart } from './chart.ts'
import { chartPdf, drawChartPage, layoutChartPdf, PDF_CELL_MM, type ChartPdfOptions } from './chartPdf.ts'
import { DEFAULT_CONSTRUCTION, type ConstructionSettings } from './construction.ts'
import { MAX_PAGE_MM, pdfString, textWidth } from './pdf.ts'
import type { Pattern } from './pattern.ts'

const options = (change: Partial<ChartPdfOptions> = {}): ChartPdfOptions => ({
  name: 'Test', mode: 'colorCodes', knotLines: true, countLines: true, key: true,
  labels: { title: 'Working chart', facts: 'facts', axes: 'axes', key: 'Color key', footer: 'footer' }, ...change,
})

/** `width` × `height` knots in `colors` colours, with no symmetry. */
function pattern(width: number, height: number, colors = 3): Pattern {
  const palette = Array.from({ length: colors }, (_, index) => ({
    id: `c${index}`, name: `Color ${index}`, hex: `#${(index * 40 % 256).toString(16).padStart(2, '0')}${index % 2 ? 'ff' : '00'}80`,
  }))
  const cells = Array.from({ length: width * height }, (_, index) => `c${(index * 7 + Math.floor(index / width)) % colors}`)
  return { id: 'p', name: 'Test', width, height, cells, palette, startingDirection: 'forward' }
}

const text = (bytes: Uint8Array) => Array.from(bytes, byte => String.fromCharCode(byte)).join('')

/** The parts of a written file that decide what a reader shows. */
async function read(bytes: Uint8Array) {
  const file = text(bytes)
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(file)!
  const start = file.indexOf('stream\n') + 7
  const length = Number(/\/Length (\d+)/.exec(file)![1])
  const stream = new Blob([bytes.slice(start, start + length) as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
  return {
    file,
    pages: (file.match(/\/Type \/Page\b/g) ?? []).length,
    count: Number(/\/Count (\d+)/.exec(file)![1]),
    width: Number(box[1]) / 72 * 25.4,
    height: Number(box[2]) / 72 * 25.4,
    content: text(new Uint8Array(await new Response(stream).arrayBuffer())),
  }
}

test('text is measured and encoded for the built-in fonts', () => {
  assert.equal(textWidth('100', 'regular', 10), 16.68)
  assert.equal(textWidth('W', 'bold', 10), 9.44)
  assert.ok(Math.abs(textWidth('mill', 'regular', 10) - 14.99) < 1e-9)
  // A character outside the table is measured at the widest any character can be.
  assert.equal(textWidth('結', 'regular', 10), 10)
  assert.equal(pdfString('a(b)\\c'), '(a\\(b\\)\\\\c)')
  assert.equal(pdfString('é·×–'), '(\\351\\267\\327\\226)')
  assert.equal(pdfString('結び'), '(??)')
})

test('charts of every shape are written as exactly one page', async () => {
  for (const [width, height] of [[4, 3], [300, 12], [12, 300], [200, 150], [4096, 61], [61, 4096], [500, 500]] as const) {
    const chart = buildChart(pattern(width, height, 30), DEFAULT_CONSTRUCTION)
    const pdf = await read(await chartPdf(chart, options()))
    assert.equal(pdf.pages, 1, `${width} × ${height}`)
    assert.equal(pdf.count, 1)
    assert.ok(pdf.file.startsWith('%PDF-1.4') && pdf.file.endsWith('%%EOF\n'))
    const layout = drawChartPage(chart, options()).layout
    assert.ok(Math.abs(pdf.width - layout.page.width) < .01 && Math.abs(pdf.height - layout.page.height) < .01)
    assert.ok(pdf.width <= MAX_PAGE_MM + .01 && pdf.height <= MAX_PAGE_MM + .01, `${width} × ${height} page size`)
    // The whole grid and its numbers lie inside the page.
    assert.ok(layout.grid.x + layout.grid.width + 9 <= layout.page.width + 1e-6)
    assert.ok(layout.grid.y + layout.grid.height + 6 <= layout.page.height + 1e-6)
    if (layout.key) assert.ok(layout.key.x + layout.key.columns * 62 <= layout.page.width + 1e-6)
    assert.equal(layout.cell, Math.max(width, height) < 900 ? PDF_CELL_MM : layout.cell)
  }
})

test('the file offsets in the cross-reference table point at the objects', async () => {
  const bytes = await chartPdf(buildChart(pattern(6, 4), DEFAULT_CONSTRUCTION), options())
  const file = text(bytes)
  const xref = Number(/startxref\n(\d+)/.exec(file)![1])
  assert.ok(file.slice(xref).startsWith('xref\n0 8\n'))
  const offsets = [...file.slice(xref).matchAll(/(\d{10}) 00000 n /g)].map(match => Number(match[1]))
  assert.equal(offsets.length, 7)
  offsets.forEach((offset, index) => assert.ok(file.slice(offset).startsWith(`${index + 1} 0 obj\n`), `object ${index + 1}`))
})

test('the corner knots, the first and last numbers and the row directions are drawn in maker order', () => {
  const design: Pattern = {
    id: 'p', name: 'Corners', width: 12, height: 3, startingDirection: 'forward',
    palette: ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#808080'].map((hex, index) => ({ id: `c${index}`, name: `Color ${index}`, hex })),
    cells: Array.from({ length: 36 }, (_, index) => index === 0 ? 'c0' : index === 11 ? 'c1' : index === 24 ? 'c2' : index === 35 ? 'c3' : 'c4'),
  }
  const corners = (construction: ConstructionSettings) => {
    const chart = buildChart(design, construction)
    const { page, layout } = drawChartPage(chart, options({ key: false }))
    const content = page.content()
    const { grid, cell } = layout
    const colorAt = (string: number, row: number) => {
      // The fill colour in force when the run covering this knot is drawn.
      let color = ''
      let found = ''
      for (const line of content.split('\n')) {
        const fill = /^([\d.]+ [\d.]+ [\d.]+) rg$/.exec(line)
        if (fill) { color = fill[1]; continue }
        const rect = /^([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f$/.exec(line)
        if (!rect) continue
        const [x, y, width, height] = rect.slice(1).map(Number)
        const cx = grid.x + (string + .5) * cell
        const cy = grid.y + (row + .5) * cell
        if (height === cell && cx > x && cx < x + width && cy > y && cy < y + height) found = color
      }
      return found
    }
    return {
      size: [chart.baseStrings, chart.knotRows],
      colors: [colorAt(0, 0), colorAt(chart.baseStrings - 1, 0), colorAt(0, chart.knotRows - 1), colorAt(chart.baseStrings - 1, chart.knotRows - 1)],
      content, layout,
    }
  }
  const [red, green, blue, yellow] = ['1 0 0', '0 1 0', '0 0 1', '1 1 0']
  const drawn = corners(DEFAULT_CONSTRUCTION)
  assert.deepEqual(drawn.size, [12, 3])
  assert.deepEqual(drawn.colors, [red, green, blue, yellow])
  assert.deepEqual(corners({ ...DEFAULT_CONSTRUCTION, buildFrom: 'end' }).colors, [yellow, blue, green, red])
  const turned = corners({ ...DEFAULT_CONSTRUCTION, baseStringAxis: 'rows', buildFrom: 'start' })
  assert.deepEqual(turned.size, [3, 12])
  assert.deepEqual(turned.colors, [blue, red, yellow, green])
  assert.deepEqual(corners({ ...DEFAULT_CONSTRUCTION, baseStringAxis: 'rows', buildFrom: 'end' }).colors, [green, yellow, red, blue])

  // Numbers 1 and 12 above and below the strings, 1 and 3 on both sides of the rows.
  for (const label of ['(1) Tj', '(12) Tj', '(3) Tj']) assert.ok(drawn.content.split(label).length - 1 >= 2, label)
  // One arrow per knot row; rows 1 and 3 start at the left, row 2 at the right.
  const { grid } = drawn.layout
  const arrows = drawn.content.split('\n').filter(line => line.endsWith(' h f') && line.split(' l').length === 3)
  assert.equal(arrows.length, 3)
  assert.deepEqual(arrows.map(line => Number(line.split(' ')[0]) < grid.x), [true, false, true])
})

test('line layers and codes are drawn only when asked for', () => {
  const chart = buildChart(pattern(20, 20), DEFAULT_CONSTRUCTION)
  const strokes = (change: Partial<ChartPdfOptions>) => {
    const content = drawChartPage(chart, options({ key: false, ...change })).page.content()
    const widths: number[] = []
    let width = 0
    for (const line of content.split('\n')) {
      for (const match of line.matchAll(/([\d.]+) w\b/g)) width = Number(match[1])
      if (line.endsWith(' l S')) widths.push(width)
    }
    return { widths, codes: (content.match(/\(A\) Tj/g) ?? []).length }
  }
  assert.deepEqual(strokes({ knotLines: true, countLines: true }).widths, [.1, .28, .6])
  assert.deepEqual(strokes({ knotLines: false, countLines: true }).widths, [.28, .6])
  // Without counting lines every line between knots is a plain knot line.
  assert.deepEqual(strokes({ knotLines: true, countLines: false }).widths, [.1, .1])
  assert.deepEqual(strokes({ knotLines: false, countLines: false }).widths, [])
  assert.equal(strokes({ mode: 'color' }).codes, 0)
  assert.equal(strokes({ mode: 'colorCodes' }).codes, chart.used[0].count)
  assert.equal(strokes({ mode: 'codes' }).codes, chart.used[0].count)
})

test('a narrow chart gets a page wide enough for every line of text', () => {
  const chart = buildChart(pattern(5, 40), DEFAULT_CONSTRUCTION)
  const labels = { title: 'Counted working chart', facts: 'f'.repeat(120), axes: 'Work the rows downwards. '.repeat(8), key: 'Color key', footer: 'm'.repeat(150) }
  for (const key of [true, false]) {
    for (const name of ['Short', 'W'.repeat(200)]) {
      const { layout } = drawChartPage(chart, options({ key, name, labels }))
      const lines: [string, 'regular' | 'bold', number][] = [
        [`${labels.title} · ${name}`.slice(0, 89), 'bold', 5], [labels.facts, 'regular', 2.9], [labels.axes, 'regular', 2.9], [labels.footer, 'regular', 2.6],
      ]
      for (const [line, font, size] of lines) assert.ok(10 + textWidth(line, font, size) <= layout.page.width - 10 + 1e-6, `${line.slice(0, 12)} key ${key}`)
      assert.ok(layout.page.width <= MAX_PAGE_MM)
    }
  }
})

test('the colour key shares the page with the chart and can be left out', () => {
  const chart = buildChart(pattern(30, 10, 200), DEFAULT_CONSTRUCTION)
  const withKey = layoutChartPdf(chart, true)
  const without = layoutChartPdf(chart, false)
  assert.equal(without.key, null)
  assert.ok(withKey.key && withKey.key.columns * withKey.key.perColumn >= chart.used.length)
  assert.ok(withKey.page.width > without.page.width)
  assert.equal(withKey.cell, without.cell)
  const content = drawChartPage(chart, options()).page.content()
  for (const color of chart.used) assert.ok(content.includes(`(${color.name}) Tj`), color.name)
})
