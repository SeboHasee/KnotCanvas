import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

export function StatusBar({ editor }: { editor: Editor }) {
  const { pattern, chart, cursor, message } = editor
  const knot = cursor && cursor.x <= pattern.width && cursor.y <= pattern.height ? chart.knotFor(cursor.x - 1, cursor.y - 1) : null
  return <div className="status">
    <span>{t('status.size', { width: pattern.width, height: pattern.height })}</span>
    <span>{t('status.knots', { count: chart.totalKnots.toLocaleString() })}</span>
    <span>{t('status.colors', { count: pattern.palette.length })}</span>
    <span>{cursor && knot && t('status.cursor', { x: cursor.x, y: cursor.y, string: knot.string + 1, row: knot.row + 1 })}</span>
    <span className="status-message" role="status">{message}</span>
  </div>
}
