import { t } from '../i18n'
import type { MessageKey } from '../i18n'
import type { ChartMode, Editor, Tool } from '../state/useEditor'

const TOOLS: { tool: Tool; icon: string; label: MessageKey; title: MessageKey }[] = [
  { tool: 'pencil', icon: '✎', label: 'tool.brush', title: 'tool.brushTitle' },
  { tool: 'fill', icon: '◩', label: 'tool.fill', title: 'tool.fillTitle' },
  { tool: 'eyedropper', icon: '⌁', label: 'tool.pick', title: 'tool.pickTitle' },
]

export function CanvasToolbar({ editor }: { editor: Editor }) {
  const { tool, setTool, showKnotLines, setShowKnotLines, showCountLines, setShowCountLines, showNumbers, setShowNumbers, chartMode, setChartMode, zoom, zoomMode, zoomBy, zoomFit, zoomActual } = editor
  return <div className="canvas-toolbar">
    <div className="tool-group">
      {TOOLS.map(item => <button key={item.tool} className={tool === item.tool ? 'active' : ''} onClick={() => setTool(item.tool)} title={t(item.title)}>{item.icon} <span>{t(item.label)}</span></button>)}
    </div>
    <div className="tool-group">
      <label title={t('tool.knotLinesTitle')}><input type="checkbox" checked={showKnotLines} onChange={event => setShowKnotLines(event.target.checked)} /> {t('tool.knotLines')}</label>
      <label title={t('tool.countLinesTitle')}><input type="checkbox" checked={showCountLines} onChange={event => setShowCountLines(event.target.checked)} /> {t('tool.countLines')}</label>
      <label title={t('tool.numbersTitle')}><input type="checkbox" checked={showNumbers} onChange={event => setShowNumbers(event.target.checked)} /> {t('tool.numbers')}</label>
      <select className="chart-mode" aria-label={t('tool.chartMode')} title={t('tool.chartMode')} value={chartMode} onChange={event => setChartMode(event.target.value as ChartMode)}>
        <option value="color">{t('tool.modeColor')}</option>
        <option value="colorCodes">{t('tool.modeColorCodes')}</option>
        <option value="codes">{t('tool.modeCodes')}</option>
      </select>
      <button onClick={() => zoomBy(-25)} aria-label={t('tool.zoomOut')}>−</button>
      <span className="zoom-value">{zoomMode === 'fit' ? t('tool.zoomFitted') : `${zoom}%`}</span>
      <button onClick={() => zoomBy(25)} aria-label={t('tool.zoomIn')}>+</button>
      <button className={zoomMode === 'fit' ? 'active' : ''} onClick={zoomFit} title={t('tool.fitTitle')}>{t('tool.fit')}</button>
      <button onClick={zoomActual} title={t('tool.actualTitle')}>{t('tool.actual')}</button>
    </div>
  </div>
}
