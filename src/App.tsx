import { useEffect } from 'react'
import { CanvasToolbar } from './components/CanvasToolbar'
import { Inspector } from './components/Inspector'
import { PatternCanvas } from './components/PatternCanvas'
import { PngExport } from './components/PngExport'
import { PrintPreview } from './components/PrintPreview'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TopBar } from './components/TopBar'
import { t } from './i18n'
import { platform } from './platform'
import { useEditor } from './state/useEditor'

function App() {
  const editor = useEditor(platform)
  const { undo, redo, save, openProject, setTool, zoomBy, printOpen, pngOpen } = editor

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      // The print preview and the PNG choices cover the editor; their own keys are handled there.
      if (printOpen || pngOpen) return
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
  }, [openProject, pngOpen, printOpen, redo, save, setTool, undo, zoomBy])

  const banner = !editor.adjusting ? null
    : !editor.knotsAllowed || !editor.colorsAllowed ? t('adjust.bannerInvalid')
    : editor.conversionPending ? t('adjust.bannerUpdating')
    : editor.conversionError ? t('adjust.bannerFailed')
    : t('adjust.banner')

  return <div className="app" data-platform={platform.kind}>
    <TopBar editor={editor} />
    <div className="workspace">
      <Sidebar editor={editor} />
      <main className="center">
        <CanvasToolbar editor={editor} />
        {banner && <p className="preview-banner">{banner}</p>}
        <PatternCanvas editor={editor} />
        <StatusBar editor={editor} />
      </main>
      <Inspector editor={editor} />
    </div>
    {printOpen && <PrintPreview editor={editor} />}
    {pngOpen && <PngExport editor={editor} />}
  </div>
}

export default App
