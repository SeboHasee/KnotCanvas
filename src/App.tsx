import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent } from 'react'
import { calculateMaterials, createPattern, generateInstructions } from './engine/pattern'
import type { Pattern } from './engine/pattern'
import { convertImage } from './engine/conversion'
import type { ConversionOptions } from './engine/conversion'
import { exportCsv, exportSvg, parseProject, serializeProject } from './engine/project'

const RECOVERY_KEY = 'knotcanvas-recovery-v1'
const MAX_CELLS = 250_000
const MAX_AXIS = 4096

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function initialPattern(): { pattern: Pattern; recoveryBlocked: boolean } {
  try {
    const saved = localStorage.getItem(RECOVERY_KEY)
    if (saved) {
      const pattern = parseProject(saved)
      if (pattern.width > MAX_AXIS || pattern.height > MAX_AXIS) throw new Error('Recovery exceeds the canvas limit.')
      return { pattern, recoveryBlocked: false }
    }
  } catch {
    return { pattern: createPattern(24, 32), recoveryBlocked: true }
  }
  return { pattern: createPattern(24, 32), recoveryBlocked: false }
}

function App() {
  const [initial] = useState(initialPattern)
  const [pattern, setPattern] = useState<Pattern>(initial.pattern)
  const [recoveryBlocked, setRecoveryBlocked] = useState(initial.recoveryBlocked)
  const patternRef = useRef(pattern)
  const [past, setPast] = useState<Pattern[]>([])
  const [future, setFuture] = useState<Pattern[]>([])
  const [selected, setSelected] = useState(pattern.palette[0].id)
  const [tool, setTool] = useState<'pencil' | 'fill' | 'eyedropper'>('pencil')
  const [zoom, setZoom] = useState(100)
  const [showGrid, setShowGrid] = useState(true)
  const [cursor, setCursor] = useState('')
  const [message, setMessage] = useState(initial.recoveryBlocked ? 'Recovery data could not be read. It has not been overwritten; save a project file to protect your work.' : 'Recovery is stored locally in this browser.')
  const [width, setWidth] = useState(pattern.width)
  const [height, setHeight] = useState(pattern.height)
  const [colors, setColors] = useState(8)
  const [algorithm, setAlgorithm] = useState<ConversionOptions['algorithm']>('median-cut')
  const [dithering, setDithering] = useState<ConversionOptions['dithering']>('none')
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const [sourceName, setSourceName] = useState('')
  const [showInstructions, setShowInstructions] = useState(false)
  const [dirty, setDirty] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const openRef = useRef<HTMLInputElement>(null)
  const imageRef = useRef<HTMLInputElement>(null)
  const painting = useRef(false)
  const strokeStarted = useRef(false)
  const lastCell = useRef<{ x: number; y: number } | null>(null)

  const update = useCallback((next: Pattern, history = true) => {
    try {
      serializeProject(next)
    } catch (error) {
      setMessage(`Change not applied: ${error instanceof Error ? error.message : 'Invalid project'}`)
      return false
    }
    if (history) {
      const current = patternRef.current
      setPast(previous => [...previous.slice(-49), current])
      setFuture([])
    }
    patternRef.current = next
    setPattern(next)
    setDirty(true)
    return true
  }, [])

  const undo = useCallback(() => {
    if (!past.length) return
    const last = past[past.length - 1]
    const current = patternRef.current
    setFuture(next => [...next, current])
    patternRef.current = last
    setPattern(last)
    setWidth(last.width)
    setHeight(last.height)
    setPast(past.slice(0, -1))
    setDirty(true)
  }, [past])
  const redo = useCallback(() => {
    if (!future.length) return
    const last = future[future.length - 1]
    const current = patternRef.current
    setPast(next => [...next, current])
    patternRef.current = last
    setPattern(last)
    setWidth(last.width)
    setHeight(last.height)
    setFuture(future.slice(0, -1))
    setDirty(true)
  }, [future])

  useEffect(() => {
    if (recoveryBlocked) return
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(RECOVERY_KEY, serializeProject(pattern))
      } catch {
        setMessage('Local recovery could not be saved. Export a project file to protect your work.')
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [pattern, recoveryBlocked])

  useEffect(() => {
    if (!pattern.palette.some(color => color.id === selected)) setSelected(pattern.palette[0].id)
  }, [pattern, selected])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const cell = Math.max(1, Math.min(16, Math.floor(4096 / Math.max(pattern.width, pattern.height))))
    canvas.width = pattern.width * cell
    canvas.height = pattern.height * cell
    const palette = new Map(pattern.palette.map(color => [color.id, color.hex]))
    for (let y = 0; y < pattern.height; y++) {
      for (let x = 0; x < pattern.width; x++) {
        context.fillStyle = palette.get(pattern.cells[y * pattern.width + x]) ?? '#ffffff'
        context.fillRect(x * cell, y * cell, cell, cell)
      }
    }
    if (showGrid && cell >= 4) {
      context.strokeStyle = 'rgba(0,0,0,.2)'
      context.lineWidth = 1
      context.beginPath()
      for (let x = 0; x <= pattern.width; x++) { context.moveTo(x * cell + .5, 0); context.lineTo(x * cell + .5, canvas.height) }
      for (let y = 0; y <= pattern.height; y++) { context.moveTo(0, y * cell + .5); context.lineTo(canvas.width, y * cell + .5) }
      context.stroke()
    }
  }, [pattern, showGrid])

  const save = useCallback(() => {
    try {
      download(`${patternRef.current.name.replace(/[\\/:*?"<>|]/g, '_') || 'pattern'}.knotcanvas`, serializeProject(patternRef.current), 'application/json')
      setDirty(false)
      setMessage('Project downloaded. Keep the file to reopen it later.')
    } catch (error) {
      setMessage(`Could not save project: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }, [])

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return
      if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() === 's') { event.preventDefault(); save() }
        if (event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
        if (event.key.toLowerCase() === 'o') { event.preventDefault(); openRef.current?.click() }
      } else {
        if (event.key.toLowerCase() === 'b') setTool('pencil')
        if (event.key.toLowerCase() === 'g') setTool('fill')
        if (event.key.toLowerCase() === 'i') setTool('eyedropper')
        if (event.key === '+' || event.key === '=') setZoom(value => Math.min(400, value + 25))
        if (event.key === '-') setZoom(value => Math.max(25, value - 25))
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [redo, save, undo])

  function replace(next: Pattern) {
    if (update(next)) {
      setSelected(next.palette[0].id)
      setWidth(next.width)
      setHeight(next.height)
      return true
    }
    return false
  }

  function confirmReplacement() {
    return window.confirm('Replace the current pattern? Export your project first if you need to keep it. You can also undo this change in this session.')
  }

  function createNew() {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width > MAX_AXIS || height > MAX_AXIS || width * height > MAX_CELLS) {
      setMessage('Enter dimensions up to 4,096 per side and 250,000 cells total.')
      return
    }
    if (confirmReplacement()) replace(createPattern(width, height))
  }

  async function openProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !confirmReplacement()) return
    try {
      if (file.size > 24 * 1024 * 1024) throw new Error('Project file is too large to open safely.')
      const next = parseProject(await file.text())
      if (next.width > MAX_AXIS || next.height > MAX_AXIS) throw new Error('Project exceeds the 4,096-cell per-side canvas limit.')
      if (replace(next)) setMessage('Project opened.')
    } catch (error) {
      setMessage(`Could not open project: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  function importImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { setSource(image); setSourceName(file.name); URL.revokeObjectURL(url) }
    image.onerror = () => { URL.revokeObjectURL(url); setMessage('This image could not be decoded by your browser.') }
    image.src = url
  }

  function convert() {
    if (!source) return
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width > MAX_AXIS || height > MAX_AXIS || width * height > MAX_CELLS || !Number.isSafeInteger(colors) || colors < 2 || colors > 256) {
      setMessage('Use dimensions up to 4,096 per side and 250,000 cells total, and 2–256 colors.')
      return
    }
    if (!confirmReplacement()) return
    try {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas is unavailable.')
      // Fit the image inside the target, preserving its aspect ratio.
      const scale = Math.min(width / source.width, height / source.height)
      context.drawImage(source, (width - source.width * scale) / 2, (height - source.height * scale) / 2, source.width * scale, source.height * scale)
      const result = convertImage(context.getImageData(0, 0, width, height).data, width, height, { width, height, maxColors: colors, algorithm, dithering })
      if (replace({ ...createPattern(width, height, sourceName.slice(0, 256) || 'Converted image'), ...result })) {
        setMessage('Image converted. The result is editable in the grid.')
      }
    } catch (error) {
      setMessage(`Conversion failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  function paint(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left) / rect.width * patternRef.current.width)
    const y = Math.floor((event.clientY - rect.top) / rect.height * patternRef.current.height)
    if (x < 0 || y < 0 || x >= patternRef.current.width || y >= patternRef.current.height) { lastCell.current = null; return }
    setCursor(`${x + 1}, ${y + 1}`)
    if (!painting.current) return
    const current = patternRef.current
    const index = y * current.width + x
    if (tool === 'eyedropper') { setSelected(current.cells[index]); painting.current = false; return }
    const cells = current.cells.slice()
    if (tool === 'fill') {
      if (cells[index] === selected) return
      const target = cells[index]
      const stack = [index]
      cells[index] = selected
      while (stack.length) {
        const n = stack.pop()!
        const cx = n % current.width
        const cy = Math.floor(n / current.width)
        const neighbors = [cx > 0 ? n - 1 : -1, cx + 1 < current.width ? n + 1 : -1, cy > 0 ? n - current.width : -1, cy + 1 < current.height ? n + current.width : -1]
        for (const neighbor of neighbors) if (neighbor >= 0 && cells[neighbor] === target) { cells[neighbor] = selected; stack.push(neighbor) }
      }
      painting.current = false
    } else {
      const from = lastCell.current ?? { x, y }
      let px = from.x
      let py = from.y
      const dx = Math.abs(x - px)
      const dy = Math.abs(y - py)
      const sx = px < x ? 1 : -1
      const sy = py < y ? 1 : -1
      let error = dx - dy
      while (true) {
        cells[py * current.width + px] = selected
        if (px === x && py === y) break
        const twice = 2 * error
        if (twice > -dy) { error -= dy; px += sx }
        if (twice < dx) { error += dx; py += sy }
      }
      lastCell.current = { x, y }
    }
    if (cells.some((color, i) => color !== current.cells[i]) && update({ ...current, cells }, !strokeStarted.current)) strokeStarted.current = true
  }

  function addColor() {
    const ids = new Set(pattern.palette.map(color => color.id))
    let number = 1
    while (ids.has(`color-${number}`)) number++
    const id = `color-${number}`
    if (update({ ...pattern, palette: [...pattern.palette, { id, name: `Color ${pattern.palette.length + 1}`, hex: '#865cf5' }] })) setSelected(id)
  }

  const materials = calculateMaterials(pattern)
  const rows = showInstructions ? generateInstructions(pattern) : []

  return <div className="app">
    <header className="topbar">
      <div className="brand"><span className="brandmark">✳</span><div><strong>KnotCanvas</strong><small>TURN EVERY IDEA INTO A PATTERN</small></div></div>
      <input className="project-name" aria-label="Project name" maxLength={256} value={pattern.name} onChange={event => update({ ...pattern, name: event.target.value.trim() ? event.target.value : 'Untitled Pattern' })} />
      <span className="save-state">{dirty ? 'Unsaved changes' : 'Saved / recovered'}</span>
      <div className="top-actions"><button onClick={undo} disabled={!past.length}>Undo</button><button onClick={redo} disabled={!future.length}>Redo</button><button onClick={save} className="primary">Save project</button></div>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <p className="section-label">WORKSPACE</p>
        <button className="nav-active">◈ &nbsp; Design studio</button>
        <button onClick={() => imageRef.current?.click()}>▧ &nbsp; Import image</button>
        <button onClick={() => openRef.current?.click()}>↗ &nbsp; Open project</button>
        <input ref={openRef} type="file" accept=".knotcanvas,application/json" hidden onChange={openProject} />
        <input ref={imageRef} type="file" accept="image/*" hidden onChange={importImage} />
        <div className="side-bottom"><strong>Made for makers.</strong><p>Every cell is one visible knot. Create something beautiful.</p></div>
      </aside>
      <main className="center">
        <div className="canvas-toolbar">
          <div className="tool-group">
            <button className={tool === 'pencil' ? 'active' : ''} onClick={() => setTool('pencil')} title="Brush (B)">✎ <span>Brush</span></button>
            <button className={tool === 'fill' ? 'active' : ''} onClick={() => setTool('fill')} title="Fill (G)">◩ <span>Fill</span></button>
            <button className={tool === 'eyedropper' ? 'active' : ''} onClick={() => setTool('eyedropper')} title="Eyedropper (I)">⌁ <span>Pick</span></button>
          </div>
          <div className="tool-group"><label><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} /> Grid</label><button onClick={() => setZoom(Math.max(25, zoom - 25))}>−</button><span>{zoom}%</span><button onClick={() => setZoom(Math.min(400, zoom + 25))}>+</button></div>
        </div>
        <div className="canvas-area">
          <canvas ref={canvasRef} aria-label="Pattern canvas" style={{ width: `${pattern.width * 16 * zoom / 100}px`, height: `${pattern.height * 16 * zoom / 100}px` }}
            onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); painting.current = true; strokeStarted.current = false; lastCell.current = null; paint(event) }}
            onPointerMove={paint} onPointerUp={() => { painting.current = false }} onPointerCancel={() => { painting.current = false }} onPointerLeave={() => setCursor('')} />
        </div>
        <div className="status"><span>{pattern.width} × {pattern.height} knots</span><span>{materials.totalKnots.toLocaleString()} knots</span><span>{pattern.palette.length} colors</span><span>{cursor && `Column, row: ${cursor}`}</span><span className="status-message">{message}</span></div>
      </main>
      <aside className="inspector">
        <div className="inspector-heading"><div><p className="section-label">YOUR DESIGN</p><h2>Pattern setup</h2></div><span className="badge">ALPHA</span></div>
        <div className="panel"><h3>Dimensions</h3><div className="fields"><label>Width <input type="number" min="1" value={width} onChange={event => setWidth(Number(event.target.value))} /></label><label>Height <input type="number" min="1" value={height} onChange={event => setHeight(Number(event.target.value))} /></label></div><button className="wide" onClick={createNew}>New blank pattern</button>{recoveryBlocked && <button className="wide" onClick={() => { if (window.confirm('Replace the unreadable local recovery data with the current pattern?')) setRecoveryBlocked(false) }}>Replace unreadable recovery</button>}</div>
        <div className="panel"><div className="panel-title"><h3>Palette</h3><button onClick={addColor} disabled={pattern.palette.length >= 4096}>+ Add</button></div><div className="palette">{pattern.palette.map(color => <button key={color.id} className={`swatch ${selected === color.id ? 'selected' : ''}`} style={{ background: color.hex }} title={color.name} aria-label={`Select ${color.name}`} onClick={() => setSelected(color.id)} />)}</div>{pattern.palette.filter(color => color.id === selected).map(color => <div className="color-edit" key={color.id}><input aria-label="Color value" type="color" value={color.hex.length === 7 ? color.hex : `#${color.hex.slice(1).split('').map(part => part + part).join('')}`} onChange={event => update({ ...pattern, palette: pattern.palette.map(item => item.id === selected ? { ...item, hex: event.target.value } : item) })} /><input aria-label="Color name" maxLength={256} value={color.name} onChange={event => update({ ...pattern, palette: pattern.palette.map(item => item.id === selected ? { ...item, name: event.target.value.trim() ? event.target.value : 'Color' } : item) })} /></div>)}</div>
        <div className="panel"><h3>Image to alpha</h3><p className="hint">{source ? `${sourceName} · ${source.width} × ${source.height}` : 'Import an image to create an editable pattern.'}</p><button className="wide" onClick={() => imageRef.current?.click()}>Choose image</button><div className="fields"><label>Colors <input type="number" min="2" max="256" value={colors} onChange={event => setColors(Number(event.target.value))} /></label><label>Palette <select value={algorithm} onChange={event => setAlgorithm(event.target.value as ConversionOptions['algorithm'])}><option value="median-cut">Median cut</option><option value="kmeans">K-means</option></select></label></div><label>Dithering <select value={dithering} onChange={event => setDithering(event.target.value as ConversionOptions['dithering'])}><option value="none">None</option><option value="floyd-steinberg">Floyd–Steinberg</option><option value="ordered">Ordered</option></select></label><button className="wide primary" disabled={!source} onClick={convert}>Convert to pattern</button></div>
        <div className="panel"><h3>Construction</h3><p className="hint">{materials.baseStrings} base strings · {materials.colorChanges} within-row color changes</p><label>First row <select value={pattern.startingDirection} onChange={event => update({ ...pattern, startingDirection: event.target.value as Pattern['startingDirection'] })}><option value="forward">Left to right</option><option value="backward">Right to left</option></select></label><button className="wide" onClick={() => setShowInstructions(!showInstructions)}>{showInstructions ? 'Hide instructions' : 'Show instructions'}</button></div>
        <div className="panel"><h3>Export</h3><div className="export-buttons"><button onClick={() => download('pattern.svg', exportSvg(pattern), 'image/svg+xml')}>SVG</button><button onClick={() => download('pattern.csv', exportCsv(pattern), 'text/csv')}>CSV</button><button onClick={() => canvasRef.current?.toBlob(blob => { if (blob) download('pattern.png', blob, 'image/png') })}>PNG</button><button onClick={() => { setShowInstructions(true); setTimeout(() => window.print(), 100) }}>Print / PDF</button></div></div>
      </aside>
    </div>
    {showInstructions && <section className="instructions"><div className="instruction-heading"><div><p className="section-label">CONSTRUCTION GUIDE</p><h2>{pattern.name}</h2><p>{pattern.width} base strings · {materials.totalKnots} visible knots</p></div><button onClick={() => setShowInstructions(false)}>Close</button></div><p>Rows are listed in knotting order. Change working colors where the run changes; use your chosen alpha technique.</p>{rows.map((row, index) => <p key={index}><strong>Row {index + 1} {row.direction === 'forward' ? '→' : '←'}</strong> &nbsp; {row.runs.map(run => `${run.length} × ${run.colorName}`).join(' · ')}</p>)}</section>}
  </div>
}

export default App
