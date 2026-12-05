import { useEffect, useMemo, useRef } from 'react'
import { knottingView } from './engine/construction'
import { calculateMaterials } from './engine/pattern'
import { CanvasToolbar } from './components/CanvasToolbar'
import { Inspector } from './components/Inspector'
import { InstructionsView } from './components/InstructionsView'
import { PatternCanvas } from './components/PatternCanvas'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TopBar } from './components/TopBar'
import { t } from './i18n'
import { platform } from './platform'
import { useEditor } from './state/useEditor'

function App() {
  const editor = useEditor(platform)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { undo, redo, save, openProject, setTool, zoomBy } = editor

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key === 's') { event.preventDefault(); void save() }
        if (key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
        if (key === 'y') { event.preventDefault(); redo() }
        if (key === 'o') { event.preventDefault(); void openProject() }
      } else {
        if (key === 'b') setTool('pencil')
        if (key === 'g') setTool('fill')
        if (key === 'i') setTool('eyedropper')
        if (key === '+' || key === '=') zoomBy(25)
        if (key === '-') zoomBy(-25)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [openProject, redo, save, setTool, undo, zoomBy])

  // Counts follow the pattern as it is knotted, not as it is drawn.
  const materials = useMemo(
    () => calculateMaterials(knottingView(editor.pattern, editor.construction)),
    [editor.pattern, editor.construction],
  )

  return <div className="app" data-platform={platform.kind}>
    <TopBar editor={editor} />
    <div className="workspace">
      <Sidebar editor={editor} />
      <main className="center">
        <CanvasToolbar editor={editor} />
        {editor.previewing && <p className="preview-banner">{t('preview.banner')}</p>}
        <PatternCanvas editor={editor} canvasRef={canvasRef} />
        <StatusBar editor={editor} materials={materials} />
      </main>
      <Inspector editor={editor} materials={materials} canvasRef={canvasRef} />
    </div>
    {editor.showInstructions && <InstructionsView editor={editor} materials={materials} />}
  </div>
}

export default App
