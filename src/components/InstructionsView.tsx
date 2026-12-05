import { knottingView } from '../engine/construction'
import { generateInstructions } from '../engine/pattern'
import type { Materials } from '../engine/pattern'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

/** Row-by-row visible colour runs. Not a physical knotting guide; see docs/CONSTRUCTION_MODEL.md. */
export function InstructionsView({ editor, materials }: { editor: Editor; materials: Materials }) {
  const { pattern, construction, setShowInstructions } = editor
  const rows = generateInstructions(knottingView(pattern, construction))
  return <section className="instructions">
    <div className="instruction-heading">
      <div>
        <p className="section-label">{t('instructions.label')}</p>
        <h2>{pattern.name}</h2>
        <p>{t('instructions.summary', { baseStrings: materials.baseStrings, knotRows: rows.length, knots: materials.totalKnots })}</p>
      </div>
      <button onClick={() => setShowInstructions(false)}>{t('instructions.close')}</button>
    </div>
    <p>{t('instructions.note')}</p>
    {rows.map((row, index) => <p key={index}>
      <strong>{t('instructions.row', { number: index + 1, arrow: row.direction === 'forward' ? '→' : '←' })}</strong> &nbsp; {row.runs.map(run => t('instructions.run', { length: run.length, name: run.colorName })).join(' · ')}
    </p>)}
  </section>
}
