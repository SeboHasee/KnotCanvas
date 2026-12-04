import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

export function Sidebar({ editor }: { editor: Editor }) {
  return <aside className="sidebar">
    <p className="section-label">{t('side.workspace')}</p>
    <button className="nav-active">◈ &nbsp; {t('side.studio')}</button>
    <button onClick={editor.importImage}>▧ &nbsp; {t('side.importImage')}</button>
    <button onClick={editor.openProject}>↗ &nbsp; {t('side.openProject')}</button>
    <div className="side-bottom"><strong>{t('side.madeFor')}</strong><p>{t('side.blurb')}</p></div>
  </aside>
}
