import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { ConstructionSettings } from '../engine/construction'
import type { ConversionOptions } from '../engine/conversion'
import type { Materials, Pattern } from '../engine/pattern'
import { MAX_NAME_LENGTH, MAX_PALETTE, dimensionsAllowed } from '../editor/tools'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

type PanelProps = { editor: Editor }

function longHex(hex: string): string {
  return hex.length === 7 ? hex : `#${hex.slice(1).split('').map(part => part + part).join('')}`
}

function DimensionsPanel({ editor }: PanelProps) {
  const { width, height, setWidth, setHeight, createNew, recoveryBlocked, replaceRecovery } = editor
  const allowed = dimensionsAllowed(width, height)
  return <div className="panel">
    <h3>{t('dimensions.title')}</h3>
    <div className="fields">
      <label>{t('dimensions.width')} <input type="number" min="1" max="4096" value={width} aria-invalid={!allowed} onChange={event => setWidth(Number(event.target.value))} /></label>
      <label>{t('dimensions.height')} <input type="number" min="1" max="4096" value={height} aria-invalid={!allowed} onChange={event => setHeight(Number(event.target.value))} /></label>
    </div>
    <p className={allowed ? 'hint' : 'hint warning'}>{t(allowed ? 'dimensions.limits' : 'dimensions.invalid')}</p>
    <button className="wide" onClick={createNew} disabled={!allowed}>{t('dimensions.new')}</button>
    {recoveryBlocked && <button className="wide" onClick={replaceRecovery}>{t('dimensions.replaceRecovery')}</button>}
  </div>
}

function PalettePanel({ editor }: PanelProps) {
  const { pattern, selected, setSelected, addColor, editColor } = editor
  const color = pattern.palette.find(item => item.id === selected)
  return <div className="panel">
    <div className="panel-title"><h3>{t('palette.title')}</h3><button onClick={addColor} disabled={pattern.palette.length >= MAX_PALETTE}>{t('palette.add')}</button></div>
    <div className="palette">
      {pattern.palette.map(item => <button key={item.id} className={`swatch ${selected === item.id ? 'selected' : ''}`} style={{ background: item.hex }} title={item.name} aria-label={t('palette.select', { name: item.name })} onClick={() => setSelected(item.id)} />)}
    </div>
    {color && <div className="color-edit">
      <input aria-label={t('palette.value')} type="color" value={longHex(color.hex)} onChange={event => editColor(color.id, { hex: event.target.value })} />
      <input aria-label={t('palette.name')} maxLength={MAX_NAME_LENGTH} value={color.name} onChange={event => editColor(color.id, { name: event.target.value })} />
    </div>}
  </div>
}

function SourcePreview({ image, name }: { image: HTMLImageElement; name: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const scale = Math.min(1, 240 / image.naturalWidth, 120 / image.naturalHeight)
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  }, [image])
  return <canvas ref={ref} className="source-preview" role="img" aria-label={t('convert.preview', { name })} />
}

function ConversionPanel({ editor }: PanelProps) {
  const { source, busy, colors, setColors, algorithm, setAlgorithm, dithering, setDithering, importImage, clearImage, convert } = editor
  return <div className="panel">
    <h3>{t('convert.title')}</h3>
    {source
      ? <>
        <SourcePreview image={source.image} name={source.name} />
        <p className="hint">{t('convert.source', { name: source.name, width: source.image.naturalWidth, height: source.image.naturalHeight })}</p>
      </>
      : <p className="hint">{t('convert.hint')}</p>}
    <div className="button-row">
      <button className="wide" onClick={importImage}>{t(source ? 'convert.chooseOther' : 'convert.choose')}</button>
      {source && <button onClick={clearImage}>{t('convert.clear')}</button>}
    </div>
    <div className="fields">
      <label>{t('convert.colors')} <input type="number" min="2" max="256" value={colors} onChange={event => setColors(Number(event.target.value))} /></label>
      <label>{t('convert.palette')} <select value={algorithm} onChange={event => setAlgorithm(event.target.value as ConversionOptions['algorithm'])}>
        <option value="median-cut">{t('convert.medianCut')}</option>
        <option value="kmeans">{t('convert.kmeans')}</option>
      </select></label>
    </div>
    <label>{t('convert.dithering')} <select value={dithering} onChange={event => setDithering(event.target.value as ConversionOptions['dithering'])}>
      <option value="none">{t('convert.ditherNone')}</option>
      <option value="floyd-steinberg">{t('convert.ditherFloyd')}</option>
      <option value="ordered">{t('convert.ditherOrdered')}</option>
    </select></label>
    <button className="wide primary" disabled={!source || busy} aria-busy={busy} onClick={convert}>{t(busy ? 'convert.busy' : 'convert.run')}</button>
    {!source && <p className="hint">{t('convert.needImage')}</p>}
  </div>
}

function ConstructionPanel({ editor, materials }: PanelProps & { materials: Materials }) {
  const { pattern, construction, setConstruction, setStartingDirection, showInstructions, setShowInstructions } = editor
  const columns = construction.baseStringAxis === 'columns'
  return <div className="panel">
    <h3>{t('construction.title')}</h3>
    <p className="hint">{t('construction.summary', { baseStrings: materials.baseStrings, knotRows: materials.totalKnots / materials.baseStrings, colorChanges: materials.colorChanges })}</p>
    <label>{t('construction.axis')} <select value={construction.baseStringAxis} onChange={event => setConstruction({ baseStringAxis: event.target.value as ConstructionSettings['baseStringAxis'] })}>
      <option value="columns">{t('construction.axisColumns')}</option>
      <option value="rows">{t('construction.axisRows')}</option>
    </select></label>
    <label>{t('construction.from')} <select value={construction.buildFrom} onChange={event => setConstruction({ buildFrom: event.target.value as ConstructionSettings['buildFrom'] })}>
      <option value="start">{t(columns ? 'construction.fromTop' : 'construction.fromLeft')}</option>
      <option value="end">{t(columns ? 'construction.fromBottom' : 'construction.fromRight')}</option>
    </select></label>
    <label>{t('construction.firstRow')} <select value={pattern.startingDirection} onChange={event => setStartingDirection(event.target.value as Pattern['startingDirection'])}>
      <option value="forward">{t('construction.forward')}</option>
      <option value="backward">{t('construction.backward')}</option>
    </select></label>
    <button className="wide" onClick={() => setShowInstructions(!showInstructions)}>{t(showInstructions ? 'construction.hide' : 'construction.show')}</button>
  </div>
}

function ExportPanel({ editor, canvasRef }: PanelProps & { canvasRef: RefObject<HTMLCanvasElement | null> }) {
  return <div className="panel">
    <h3>{t('export.title')}</h3>
    <div className="export-buttons">
      <button onClick={editor.exportSvgFile}>{t('export.svg')}</button>
      <button onClick={editor.exportCsvFile}>{t('export.csv')}</button>
      <button onClick={() => editor.exportPngFile(canvasRef.current)}>{t('export.png')}</button>
      <button onClick={editor.print}>{t('export.print')}</button>
    </div>
  </div>
}

type Props = { editor: Editor; materials: Materials; canvasRef: RefObject<HTMLCanvasElement | null> }

export function Inspector({ editor, materials, canvasRef }: Props) {
  return <aside className="inspector">
    <div className="inspector-heading"><div><p className="section-label">{t('inspector.yourDesign')}</p><h2>{t('inspector.setup')}</h2></div><span className="badge">{t('inspector.badge')}</span></div>
    <DimensionsPanel editor={editor} />
    <PalettePanel editor={editor} />
    <ConversionPanel editor={editor} />
    <ConstructionPanel editor={editor} materials={materials} />
    <ExportPanel editor={editor} canvasRef={canvasRef} />
  </aside>
}
