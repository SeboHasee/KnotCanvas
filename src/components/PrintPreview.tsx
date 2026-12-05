import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Chart, ChartColor } from '../engine/chart'
import {
  MAX_CELL_MM, MAX_SHEETS, MIN_CELL_MM, SHEET, fitCell, layoutTiles, pageSize, paginate, paginateByLines,
} from '../engine/printLayout'
import type { Orientation, PageSetup, Paper, Tile, TileLayout } from '../engine/printLayout'
import { lineWeight, rulerLabels } from '../editor/rulers'
import { t } from '../i18n'
import type { MessageKey } from '../i18n'
import type { Pattern } from '../engine/pattern'
import type { ChartMode, Editor } from '../state/useEditor'

type TileStyle = ChartMode | 'mask'
type Options = PageSetup & {
  overview: boolean
  working: boolean
  key: boolean
  checklist: boolean
  mask: boolean
  template: boolean
  /** Printed size of one knot on the working chart and the counting mask, in millimetres. */
  cell: number
  style: ChartMode
  maskCodes: boolean
  centreLines: boolean
  /** Size of one knot measured from the maker's swatch, in millimetres. Zero until entered. */
  knotWidth: number
  knotHeight: number
}

const DEFAULTS: Options = {
  paper: 'a4', orientation: 'portrait', overview: true, working: true, key: true, checklist: false, mask: false, template: false,
  cell: 5, style: 'colorCodes', maskCodes: true, centreLines: true, knotWidth: 0, knotHeight: 0,
}
// The choices are kept while the application runs, so the preview reopens as it was left.
let remembered = DEFAULTS

const OVERLAP = 2
const MAP_LIMIT = { columns: 24, rows: 12 } as const
/** Free space under the lines of explanation, and the padding at the top of a sheet's body, in millimetres. */
const NOTE_GAP_MM = 2.5
const BODY_PAD_MM = 1.5
/** Height of the measurement bar and its instruction on a swatch-scaled sheet. */
const MEASURE_MM = 12
const KEY_ROW_MM = 8
const CHECK_LINE_MM = 5.2
const CHECK_CHAR_MM = 1.7
/** Colours the overview page can list beside the picture; more go on the colour key pages only. */
const OVERVIEW_KEY_LIMIT = 24
const number = (value: number) => Number(value.toFixed(3))

function Chip({ color }: { color: ChartColor }) {
  return <span className="chip" style={{ background: color.hex, color: color.light ? '#16161d' : '#ffffff' }}>{color.code}</span>
}

function KeyList({ colors }: { colors: ChartColor[] }) {
  return <ul className="sheet-key">
    {colors.map(color => <li key={color.id}><Chip color={color} /><span className="key-name">{color.name}</span><span className="key-count">{color.count.toLocaleString()}</span></li>)}
  </ul>
}

/** One printed sheet at its real size. */
function Sheet({ setup, title, name, page, pages, aside, children }: {
  setup: PageSetup; title: string; name: string; page: number; pages: number; aside?: ReactNode; children: ReactNode
}) {
  const size = pageSize(setup)
  return <section className={`sheet ${setup.paper}-${setup.orientation}`} style={{ width: `${size.width}mm`, height: `${size.height}mm`, padding: `${SHEET.margin}mm` }}>
    <header className="sheet-header" style={{ height: `${SHEET.header}mm` }}>
      <div><h3>{title}</h3><p className="sheet-name">{name}</p></div>
      {aside}
    </header>
    <div className="sheet-body">{children}</div>
    <footer className="sheet-footer" style={{ height: `${SHEET.footer}mm` }}>
      <span>{t('print.footer', { name })}</span><span>{t('print.pageOf', { page, pages })}</span>
    </footer>
  </section>
}

/** The grid of sheets with this sheet filled in. */
function PageMap({ layout, tile }: { layout: TileLayout; tile: Tile }) {
  // With very many sheets the boxes would be too small to read; the position is also given in words.
  if (layout.columns > MAP_LIMIT.columns || layout.rows > MAP_LIMIT.rows) return null
  const gap = .5
  const height = Math.min(3.6, (SHEET.header - 3 - gap * (layout.rows - 1)) / layout.rows)
  const width = Math.min(3, height * .85)
  return <div className="page-map" role="img" aria-label={t('print.mapLabel', { column: tile.column + 1, columns: layout.columns, row: tile.row + 1, rows: layout.rows })}
    style={{ gridTemplateColumns: `repeat(${layout.columns}, ${number(width)}mm)`, gridAutoRows: `${number(height)}mm`, gap: `${gap}mm` }}>
    {layout.tiles.map(other => <span key={other.index} className={other.index === tile.index ? 'here' : ''} />)}
  </div>
}

/** One sheet's part of the chart as a drawing in millimetres, with numbers on all four sides. */
function TileChart({ chart, tile, cellWidth, cellHeight, style, codes, centreLines, registration }: {
  chart: Chart; tile: Tile; cellWidth: number; cellHeight: number; style: TileStyle; codes: boolean; centreLines: boolean; registration: boolean
}) {
  const { strings, rows } = tile
  const columns = strings.to - strings.from + 1
  const count = rows.to - rows.from + 1
  const gridWidth = columns * cellWidth
  const gridHeight = count * cellHeight
  const left = SHEET.rulerSide
  const top = SHEET.rulerEnd
  const width = gridWidth + 2 * SHEET.rulerSide
  const height = gridHeight + 2 * SHEET.rulerEnd
  const filled = style === 'color' || style === 'colorCodes'
  const singleCodes = chart.used.every(color => color.code.length === 1)
  const fontSize = Math.min(cellWidth, cellHeight) * (singleCodes ? .66 : .46)

  const fills: ReactNode[] = []
  const texts: ReactNode[] = []
  for (let r = rows.from; r <= rows.to; r++) {
    const y = top + (r - rows.from) * cellHeight
    let runStart = strings.from
    let runColor = chart.colorAt(r, strings.from)
    // Codes on dark knots are white and on light knots black; each group is one text element per row.
    const groups: Record<'dark' | 'light', { x: number[]; text: string[] }> = { dark: { x: [], text: [] }, light: { x: [], text: [] } }
    for (let s = strings.from; s <= strings.to + 1; s++) {
      const color = s <= strings.to ? chart.colorAt(r, s) : null
      if (color && codes) {
        const group = groups[filled && !color.light ? 'light' : 'dark']
        group.x.push(number(left + (s - strings.from + .5) * cellWidth))
        group.text.push(color.code)
      }
      if (color === runColor) continue
      if (filled) fills.push(<rect key={`${r}-${runStart}`} x={number(left + (runStart - strings.from) * cellWidth)} y={number(y)} width={number((s - runStart) * cellWidth)} height={number(cellHeight)} fill={runColor.hex} />)
      if (color) { runStart = s; runColor = color }
    }
    for (const tone of ['dark', 'light'] as const) {
      const group = groups[tone]
      if (group.text.length === 0) continue
      const textY = number(y + cellHeight / 2)
      const fill = tone === 'dark' ? '#000000' : '#ffffff'
      if (singleCodes) {
        // One character per position: the list of x values places each code in its own knot.
        texts.push(<text key={`${r}-${tone}`} x={group.x.join(' ')} y={textY} fill={fill}>{group.text.join('')}</text>)
      } else {
        group.text.forEach((code, index) => texts.push(<text key={`${r}-${tone}-${index}`} x={group.x[index]} y={textY} fill={fill}>{code}</text>))
      }
    }
  }

  // Lines between knots: light for each, heavier after every fifth and tenth, counted over the whole chart.
  const lines: Record<1 | 5 | 10, string> = { 1: '', 5: '', 10: '' }
  for (let s = strings.from; s < strings.to; s++) {
    const x = number(left + (s - strings.from + 1) * cellWidth)
    lines[lineWeight(s + 1)] += `M${x} ${top}V${number(top + gridHeight)}`
  }
  for (let r = rows.from; r < rows.to; r++) {
    const y = number(top + (r - rows.from + 1) * cellHeight)
    lines[lineWeight(r + 1)] += `M${left} ${y}H${number(left + gridWidth)}`
  }

  const stringLabels = rulerLabels(strings.from + 1, strings.to + 1, cellWidth, 6)
  const rowLabels = rulerLabels(rows.from + 1, rows.to + 1, cellHeight, 3.4)
  const arrow = Math.min(1.7, cellHeight * .42)
  const arrows: ReactNode[] = []
  for (let r = rows.from; r <= rows.to; r++) {
    const y = top + (r - rows.from + .5) * cellHeight
    // The arrow sits on the side where the row starts and points the way it travels.
    arrows.push(chart.directionOf(r) === 'forward'
      ? <path key={r} d={`M${number(left - 2.1)} ${number(y - arrow)}L${number(left - .4)} ${number(y)}L${number(left - 2.1)} ${number(y + arrow)}Z`} />
      : <path key={r} d={`M${number(left + gridWidth + 2.1)} ${number(y - arrow)}L${number(left + gridWidth + .4)} ${number(y)}L${number(left + gridWidth + 2.1)} ${number(y + arrow)}Z`} />)
  }

  const startString = chart.directionOf(0) === 'forward' ? 0 : chart.baseStrings - 1
  const hasStart = rows.from === 0 && startString >= strings.from && startString <= strings.to
  const centreX = chart.baseStrings / 2
  const centreY = chart.knotRows / 2
  const corners = [[left, top], [left + gridWidth, top], [left, top + gridHeight], [left + gridWidth, top + gridHeight]]

  return <svg className="tile-chart" width={`${number(width)}mm`} height={`${number(height)}mm`} viewBox={`0 0 ${number(width)} ${number(height)}`}>
    <rect x={left} y={top} width={number(gridWidth)} height={number(gridHeight)} fill="#ffffff" />
    {fills}
    <g className="tile-codes" fontSize={number(fontSize)}>{texts}</g>
    <path d={lines[1]} className={filled ? 'line-knot on-color' : 'line-knot'} />
    <path d={lines[5]} className="line-five" />
    <path d={lines[10]} className="line-ten" />
    {strings.repeated > 0 && <rect className="repeat-band" x={left} y={top} width={number(strings.repeated * cellWidth)} height={number(gridHeight)} />}
    {rows.repeated > 0 && <rect className="repeat-band" x={left} y={top} width={number(gridWidth)} height={number(rows.repeated * cellHeight)} />}
    {centreLines && centreX > strings.from && centreX < strings.to + 1 &&
      <path className="centre-line" d={`M${number(left + (centreX - strings.from) * cellWidth)} ${top - 2}V${number(top + gridHeight + 2)}`} />}
    {centreLines && centreY > rows.from && centreY < rows.to + 1 &&
      <path className="centre-line" d={`M${left - 2} ${number(top + (centreY - rows.from) * cellHeight)}H${number(left + gridWidth + 2)}`} />}
    <rect className="tile-border" x={left} y={top} width={number(gridWidth)} height={number(gridHeight)} />
    <g className="tile-numbers">
      {stringLabels.map(n => {
        const x = number(left + (n - strings.from - .5) * cellWidth)
        return <g key={n}><text x={x} y={number(top - 2.3)}>{n}</text><text x={x} y={number(top + gridHeight + 2.5)}>{n}</text></g>
      })}
      {rowLabels.map(n => {
        const y = number(top + (n - rows.from - .5) * cellHeight)
        return <g key={n}><text className="row-left" x={number(left - 3.2)} y={y}>{n}</text><text className="row-right" x={number(left + gridWidth + 3.2)} y={y}>{n}</text></g>
      })}
    </g>
    <g className="tile-arrows">{arrows}</g>
    {hasStart && <circle className="start-mark" cx={number(left + (startString - strings.from + .5) * cellWidth)} cy={number(top - 4.9)} r="1" />}
    {registration && corners.map(([x, y], index) => <g key={index} className="registration">
      <circle cx={number(x)} cy={number(y)} r="1.6" /><path d={`M${number(x - 3)} ${number(y)}H${number(x + 3)}M${number(x)} ${number(y - 3)}V${number(y + 3)}`} />
    </g>)}
  </svg>
}

/** The whole design as drawn, as a picture, with the first knot marked. */
function overviewPicture(pattern: Pattern): string {
  const scale = Math.max(1, Math.min(24, Math.floor(1600 / Math.max(pattern.width, pattern.height))))
  const canvas = document.createElement('canvas')
  canvas.width = pattern.width * scale
  canvas.height = pattern.height * scale
  const context = canvas.getContext('2d')
  if (!context) return ''
  const palette = new Map(pattern.palette.map(color => [color.id, color.hex]))
  for (let y = 0; y < pattern.height; y++) {
    for (let x = 0; x < pattern.width; x++) {
      context.fillStyle = palette.get(pattern.cells[y * pattern.width + x]) ?? '#ffffff'
      context.fillRect(x * scale, y * scale, scale, scale)
    }
  }
  return canvas.toDataURL('image/png')
}

const TURNS: Record<string, MessageKey> = {
  'columns-start': 'print.turnNone', 'columns-end': 'print.turnHalf', 'rows-start': 'print.turnClockwise', 'rows-end': 'print.turnAnticlockwise',
}

function tileNote(tile: Tile): string {
  const notes: string[] = []
  if (tile.strings.repeated > 0) notes.push(t('print.repeatStrings', { from: tile.strings.from + 1, to: tile.strings.from + tile.strings.repeated }))
  if (tile.rows.repeated > 0) notes.push(t('print.repeatRows', { from: tile.rows.from + 1, to: tile.rows.from + tile.rows.repeated }))
  return notes.join(' ')
}

/** The print preview: every sheet at its real size, exactly as it will be printed or saved as PDF. */
export function PrintPreview({ editor }: { editor: Editor }) {
  const { chart, pattern, construction, closePrintPreview, print } = editor
  const [options, setOptions] = useState(remembered)
  const set = (change: Partial<Options>) => setOptions(current => { remembered = { ...current, ...change }; return remembered })
  const { paper, orientation } = options
  const setup: PageSetup = useMemo(() => ({ paper, orientation }), [orientation, paper])
  const page = pageSize(setup)
  const bodyHeight = page.height - 2 * SHEET.margin - SHEET.header - SHEET.footer
  const bodyWidth = page.width - 2 * SHEET.margin
  const cell = Math.min(MAX_CELL_MM, Math.max(MIN_CELL_MM, options.cell || MIN_CELL_MM))
  const swatchValid = options.knotWidth >= 1 && options.knotWidth <= 30 && options.knotHeight >= 1 && options.knotHeight <= 30

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') closePrintPreview() }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [closePrintPreview])

  const picture = useMemo(() => options.overview ? overviewPicture(pattern) : '', [options.overview, pattern])
  const grid = useMemo(() => layoutTiles(chart.baseStrings, chart.knotRows, { ...setup, cellWidth: cell, cellHeight: cell, overlap: OVERLAP }),
    [cell, chart.baseStrings, chart.knotRows, setup])
  const template = useMemo(() => swatchValid
    ? layoutTiles(chart.baseStrings, chart.knotRows, { ...setup, cellWidth: options.knotWidth, cellHeight: options.knotHeight, overlap: OVERLAP, reserve: MEASURE_MM })
    : null, [chart.baseStrings, chart.knotRows, options.knotHeight, options.knotWidth, setup, swatchValid])
  const keyPages = useMemo(() => paginate(chart.used, Math.floor((bodyHeight - 8) / KEY_ROW_MM) * 2), [chart.used, bodyHeight])
  const checklist = useMemo(() => {
    if (!options.checklist) return null
    const perLine = Math.floor((bodyWidth - 12) / CHECK_CHAR_MM)
    const rows = Array.from({ length: chart.knotRows }, (_, index) => {
      const row = chart.row(index)
      const text = row.runs.map(run => `${run.length}×${run.color.code}`).join(' · ')
      return { row, text, lines: Math.max(1, Math.ceil((text.length + 4) / perLine)) }
    })
    const starts = paginateByLines(rows.map(item => item.lines), Math.floor((bodyHeight - 22) / CHECK_LINE_MM))
    return { rows, starts }
  }, [chart, options.checklist, bodyHeight, bodyWidth])

  const sheets: { key: string; title: string; aside?: ReactNode; body: ReactNode }[] = []
  const tileSheets = (layout: TileLayout, kind: 'working' | 'mask' | 'template') => {
    const cellWidth = kind === 'template' ? options.knotWidth : cell
    const cellHeight = kind === 'template' ? options.knotHeight : cell
    const title = t(kind === 'working' ? 'print.working' : kind === 'mask' ? 'print.mask' : 'print.template')
    for (const tile of layout.tiles) {
      sheets.push({
        key: `${kind}-${tile.index}`,
        title: `${title} · ${t('print.sheetOf', { sheet: tile.index + 1, sheets: layout.tiles.length })}`,
        aside: <PageMap layout={layout} tile={tile} />,
        body: <>
          <p className="sheet-range tile-note" style={{ height: `${SHEET.note - NOTE_GAP_MM}mm`, marginBottom: `${NOTE_GAP_MM - BODY_PAD_MM}mm` }}>{t('print.range', {
            stringFrom: tile.strings.from + 1, stringTo: tile.strings.to + 1, strings: chart.baseStrings,
            rowFrom: tile.rows.from + 1, rowTo: tile.rows.to + 1, rows: chart.knotRows,
            column: tile.column + 1, columns: layout.columns, row: tile.row + 1, sheetRows: layout.rows,
          })} {t('print.arrows')} {tileNote(tile)}</p>
          {kind === 'template' && <div className="measure" style={{ height: `${MEASURE_MM}mm` }}>
            <div className="measure-bar" /><p>{t('print.measure', { width: options.knotWidth, height: options.knotHeight })}</p>
          </div>}
          <TileChart chart={chart} tile={tile} cellWidth={cellWidth} cellHeight={cellHeight}
            style={kind === 'working' ? options.style : 'mask'} codes={kind === 'working' ? options.style !== 'color' : options.maskCodes}
            centreLines={kind !== 'working' && options.centreLines} registration={kind !== 'working'} />
        </>,
      })
    }
  }

  if (options.overview) {
    const key = chart.used.length <= OVERVIEW_KEY_LIMIT
    const area = { width: bodyWidth, height: bodyHeight - 34 - (key ? Math.ceil(chart.used.length / 4) * 6.5 + 4 : 0) }
    const size = Math.min(8, fitCell(pattern.width, pattern.height, area))
    const start = chart.designCell(0, chart.directionOf(0) === 'forward' ? 0 : chart.baseStrings - 1)
    sheets.push({
      key: 'overview', title: t('print.overview'),
      body: <>
        <p className="sheet-range">{t('print.overviewFacts', {
          width: pattern.width, height: pattern.height, baseStrings: chart.baseStrings, knotRows: chart.knotRows,
          knots: chart.totalKnots.toLocaleString(), colors: chart.used.length,
        })}</p>
        <p className="sheet-range">{t(TURNS[`${construction.baseStringAxis}-${construction.buildFrom}`])} {t('print.startMark')}</p>
        <div className="overview-picture" style={{ width: `${number(pattern.width * size)}mm`, height: `${number(pattern.height * size)}mm` }}>
          <img src={picture} alt={t('print.overviewAlt', { name: pattern.name })} />
          <span className="overview-start" style={{ left: `${(start.x + .5) / pattern.width * 100}%`, top: `${(start.y + .5) / pattern.height * 100}%` }} />
        </div>
        <p className="not-to-scale">{t('print.notToScale')}</p>
        {key && <div className="overview-key"><KeyList colors={chart.used} /></div>}
      </>,
    })
  }
  if (options.working) tileSheets(grid, 'working')
  if (options.key) {
    keyPages.forEach((colors, index) => sheets.push({
      key: `key-${index}`, title: keyPages.length > 1 ? `${t('print.key')} · ${t('print.sheetOf', { sheet: index + 1, sheets: keyPages.length })}` : t('print.key'),
      body: <><p className="sheet-range">{t('print.keyNote')}</p><div className="key-columns"><KeyList colors={colors} /></div></>,
    }))
  }
  if (checklist && checklist.starts.length <= MAX_SHEETS) {
    checklist.starts.forEach((from, index) => {
      const to = checklist.starts[index + 1] ?? checklist.rows.length
      sheets.push({
        key: `check-${index}`, title: `${t('print.checklist')} · ${t('print.sheetOf', { sheet: index + 1, sheets: checklist.starts.length })}`,
        body: <>
          <p className="sheet-range">{t('print.checklistNote')}</p>
          <ol className="checklist">
            {checklist.rows.slice(from, to).map(({ row, text }) => <li key={row.number}>
              <span className="tick" /><strong>{row.number} {row.direction === 'forward' ? '→' : '←'}</strong> {text}
            </li>)}
          </ol>
        </>,
      })
    })
  }
  if (options.mask) tileSheets(grid, 'mask')
  if (options.template && template) tileSheets(template, 'template')

  const tooMany = ((options.working || options.mask) && grid.tiles.length === 0) || (options.template && template !== null && template.tiles.length === 0) ||
    (checklist !== null && checklist.starts.length > MAX_SHEETS)
  const toggle = (name: 'overview' | 'working' | 'key' | 'checklist' | 'mask' | 'template' | 'maskCodes' | 'centreLines', label: MessageKey) => (
    <label className="check"><input type="checkbox" checked={options[name]} onChange={event => set({ [name]: event.target.checked })} /> {t(label)}</label>
  )

  return <section className="print-preview" role="dialog" aria-label={t('print.title')}>
    <aside className="print-controls">
      <h2>{t('print.title')}</h2>
      <p className="hint">{t('print.intro')}</p>
      <div className="fields">
        <label>{t('print.paper')} <select value={options.paper} onChange={event => set({ paper: event.target.value as Paper })}>
          <option value="a4">{t('print.a4')}</option>
          <option value="letter">{t('print.letter')}</option>
        </select></label>
        <label>{t('print.orientation')} <select value={options.orientation} onChange={event => set({ orientation: event.target.value as Orientation })}>
          <option value="portrait">{t('print.portrait')}</option>
          <option value="landscape">{t('print.landscape')}</option>
        </select></label>
      </div>
      <h4>{t('print.pages')}</h4>
      {toggle('overview', 'print.overview')}
      {toggle('working', 'print.working')}
      {toggle('key', 'print.key')}
      {toggle('checklist', 'print.checklist')}
      {toggle('mask', 'print.mask')}
      {toggle('template', 'print.template')}
      <h4>{t('print.workingSettings')}</h4>
      <div className="fields">
        <label>{t('print.cell')} <input type="number" min={MIN_CELL_MM} max={MAX_CELL_MM} step="0.5" value={options.cell || ''} onChange={event => set({ cell: Number(event.target.value) })} /></label>
        <label>{t('print.style')} <select value={options.style} onChange={event => set({ style: event.target.value as ChartMode })}>
          <option value="colorCodes">{t('tool.modeColorCodes')}</option>
          <option value="color">{t('tool.modeColor')}</option>
          <option value="codes">{t('tool.modeCodes')}</option>
        </select></label>
      </div>
      <p className="hint">{t('print.cellHint', { min: MIN_CELL_MM, max: MAX_CELL_MM })}</p>
      {(options.mask || options.template) && <>
        <h4>{t('print.maskSettings')}</h4>
        {toggle('maskCodes', 'print.maskCodes')}
        {toggle('centreLines', 'print.centreLines')}
      </>}
      {options.template && <>
        <h4>{t('print.swatch')}</h4>
        <div className="fields">
          <label>{t('print.knotWidth')} <input type="number" min="1" max="30" step="0.1" value={options.knotWidth || ''} aria-invalid={!swatchValid} onChange={event => set({ knotWidth: Number(event.target.value) })} /></label>
          <label>{t('print.knotHeight')} <input type="number" min="1" max="30" step="0.1" value={options.knotHeight || ''} aria-invalid={!swatchValid} onChange={event => set({ knotHeight: Number(event.target.value) })} /></label>
        </div>
        <p className={swatchValid ? 'hint' : 'hint warning'}>{t(swatchValid ? 'print.swatchHint' : 'print.swatchNeeded')}</p>
      </>}
      {tooMany && <p className="hint warning">{t('print.tooMany', { max: MAX_SHEETS })}</p>}
      <p className="hint" role="status">{t('print.total', { pages: sheets.length })}</p>
      <button className="wide primary" onClick={print} disabled={sheets.length === 0}>{t('print.print')}</button>
      <button className="wide" onClick={closePrintPreview}>{t('print.close')}</button>
      <p className="hint">{t('print.scaleHint')}</p>
      <p className="hint">{t('instructions.note')}</p>
    </aside>
    <div className="print-pages">
      {sheets.length === 0 && <p className="hint">{t('print.empty')}</p>}
      {sheets.map((sheet, index) => <Sheet key={sheet.key} setup={setup} title={sheet.title} name={pattern.name} page={index + 1} pages={sheets.length} aside={sheet.aside}>{sheet.body}</Sheet>)}
    </div>
  </section>
}
