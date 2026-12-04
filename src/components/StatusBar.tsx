import type { Materials } from '../engine/pattern'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

export function StatusBar({ editor, materials }: { editor: Editor; materials: Materials }) {
  const { pattern, cursor, message } = editor
  return <div className="status">
    <span>{t('status.size', { width: pattern.width, height: pattern.height })}</span>
    <span>{t('status.knots', { count: materials.totalKnots.toLocaleString() })}</span>
    <span>{t('status.colors', { count: pattern.palette.length })}</span>
    <span>{cursor && t('status.cursor', cursor)}</span>
    <span className="status-message" role="status">{message}</span>
  </div>
}
