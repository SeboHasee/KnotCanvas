import type { Materials } from '../engine/pattern'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

export function StatusBar({ editor, materials }: { editor: Editor; materials: Materials }) {
  // While an image is previewed the bar describes the preview, which is what the canvas shows.
  const { view: pattern, previewing, cursor, message } = editor
  return <div className="status">
    <span>{t('status.size', { width: pattern.width, height: pattern.height })}</span>
    <span>{t('status.knots', { count: (previewing ? pattern.width * pattern.height : materials.totalKnots).toLocaleString() })}</span>
    <span>{t('status.colors', { count: pattern.palette.length })}</span>
    <span>{previewing ? t('status.preview') : cursor && t('status.cursor', cursor)}</span>
    <span className="status-message" role="status">{message}</span>
  </div>
}
