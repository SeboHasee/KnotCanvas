import { MAX_NAME_LENGTH } from '../editor/tools'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

export function TopBar({ editor }: { editor: Editor }) {
  const { pattern, dirty, canUndo, canRedo, undo, redo, save, rename } = editor
  return <header className="topbar">
    <div className="brand"><span className="brandmark">✳</span><div><strong>{t('app.name')}</strong><small>{t('app.tagline')}</small></div></div>
    <input className="project-name" aria-label={t('top.projectName')} maxLength={MAX_NAME_LENGTH} value={pattern.name} onChange={event => rename(event.target.value)} />
    <span className="save-state">{t(dirty ? 'top.unsaved' : 'top.saved')}</span>
    <div className="top-actions">
      <button onClick={undo} disabled={!canUndo}>{t('top.undo')}</button>
      <button onClick={redo} disabled={!canRedo}>{t('top.redo')}</button>
      <button onClick={save} className="primary">{t('top.save')}</button>
    </div>
  </header>
}
