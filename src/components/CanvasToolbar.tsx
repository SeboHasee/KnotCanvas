import { t } from '../i18n'
import type { MessageKey } from '../i18n'
import type { Editor, Tool } from '../state/useEditor'

const TOOLS: { tool: Tool; icon: string; label: MessageKey; title: MessageKey }[] = [
  { tool: 'pencil', icon: '✎', label: 'tool.brush', title: 'tool.brushTitle' },
  { tool: 'fill', icon: '◩', label: 'tool.fill', title: 'tool.fillTitle' },
  { tool: 'eyedropper', icon: '⌁', label: 'tool.pick', title: 'tool.pickTitle' },
]

export function CanvasToolbar({ editor }: { editor: Editor }) {
  const { tool, setTool, showGrid, setShowGrid, zoom, zoomBy, previewing } = editor
  return <div className="canvas-toolbar">
    <div className="tool-group">
      {TOOLS.map(item => <button key={item.tool} className={tool === item.tool ? 'active' : ''} onClick={() => setTool(item.tool)} title={t(item.title)} disabled={previewing}>{item.icon} <span>{t(item.label)}</span></button>)}
    </div>
    <div className="tool-group">
      <label><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} /> {t('tool.grid')}</label>
      <button onClick={() => zoomBy(-25)} aria-label={t('tool.zoomOut')} disabled={previewing}>−</button>
      <span>{zoom}%</span>
      <button onClick={() => zoomBy(25)} aria-label={t('tool.zoomIn')} disabled={previewing}>+</button>
    </div>
  </div>
}
