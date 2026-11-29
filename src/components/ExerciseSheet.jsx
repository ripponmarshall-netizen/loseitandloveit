import { useMemo, useState } from 'react'
import { useApp } from '../appContext.js'
import { EXERCISES, EXERCISE_BY_ID, FLAG_NOTES, KIT } from '../data/exercises.js'
import { allowed, constraintsFor, whyNot } from '../lib/programme.js'
import { ExerciseFigure, MuscleMap, endPhase } from './ExerciseFigure.jsx'
import { Chevron, Icon, Sheet } from './ui.jsx'

const LEVEL = ['', 'Beginner', 'Intermediate', 'Advanced']
const GROUPS = [
  ['all', 'All'],
  ['legs', 'Legs'],
  ['push', 'Push'],
  ['pull', 'Pull'],
  ['arms', 'Arms'],
  ['core', 'Core'],
  ['cardio', 'Cardio'],
  ['stretch', 'Warm-up & stretch'],
]
const GROUP_OF = { squat: 'legs', hinge: 'legs', lunge: 'legs', calf: 'legs', push: 'push', push_v: 'push', pull: 'pull', pull_v: 'pull', arms: 'arms', core: 'core', cardio: 'cardio', mobility: 'stretch' }
export const groupOf = (ex) => GROUP_OF[ex.pattern] || 'all'

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** "8–12 reps", "30 s each side"… */
export function targetText(ex, { reps, secs, sets } = {}) {
  const r = reps ?? (ex.mode === 'reps' ? ex.reps : null)
  const t = secs ?? (ex.mode === 'time' ? ex.secs : null)
  const what = t ? `${t} s` : r ? (r[0] === r[1] ? `${r[0]} reps` : `${r[0]}–${r[1]} reps`) : ''
  return `${sets ? `${sets} × ` : ''}${what}${ex.each ? ' each side' : ''}`
}

export const kitText = (ex) => (ex.kit.length ? ex.kit.map((k) => KIT[k]?.label || k).join(' + ') : 'No equipment')

/** A small, still figure for lists. */
export function ExThumb({ ex }) {
  return (
    <span className="ex-thumb" aria-hidden="true">
      <ExerciseFigure ex={ex} playing={false} phase={endPhase(ex) / 2} label="" />
    </span>
  )
}

/** The exercise as a list row: still figure, name, a line of detail. */
export function ExRow({ ex, title, sub, value, onClick, disabled = false }) {
  return (
    <button type="button" className={`list-row ex-row${disabled ? ' off' : ''}`} onClick={onClick} disabled={disabled && !onClick}>
      <ExThumb ex={ex} />
      <span className="label">
        <span className="ellipsis d-block">{title || ex.name}</span>
        {sub && <span className="sub ellipsis">{sub}</span>}
      </span>
      {value && <span className="value small">{value}</span>}
      {onClick && <Chevron />}
    </button>
  )
}

/** The animated figure, or start and finish side by side with Reduce Motion on. */
export function FigurePanel({ ex, big = false }) {
  if (reducedMotion()) {
    return (
      <div className={`fig-card fig-pair${big ? ' big' : ''}`}>
        <figure className="m-0">
          <ExerciseFigure ex={ex} playing={false} phase={0} />
          <figcaption className="caption muted center">Start</figcaption>
        </figure>
        <figure className="m-0">
          <ExerciseFigure ex={ex} playing={false} phase={endPhase(ex)} />
          <figcaption className="caption muted center">Finish</figcaption>
        </figure>
      </div>
    )
  }
  return (
    <div className={`fig-card${big ? ' big' : ''}`}>
      <ExerciseFigure ex={ex} />
    </div>
  )
}

/**
 * How to do an exercise: the moving figure, the muscles it works, the steps,
 * common mistakes, safety notes, and easier or harder versions.
 * onSwap (optional, during a session): offers its swaps.
 */
export function ExerciseSheet({ id, onSwap, onClose }) {
  const { profile } = useApp()
  const [cur, setCur] = useState(id)
  const ex = EXERCISE_BY_ID[cur] || EXERCISE_BY_ID[id]
  const c = useMemo(() => constraintsFor(profile.training_prefs, profile), [profile])
  if (!ex) return null
  const not = allowed(ex, c) ? null : whyNot(ex, c)
  const link = (exId, label) => {
    const other = EXERCISE_BY_ID[exId]
    if (!other) return null
    const ok = allowed(other, c)
    return <ExRow ex={other} sub={`${label}${ok ? '' : ` · ${whyNot(other, c)}`}`} onClick={() => setCur(exId)} />
  }
  return (
    <Sheet title={ex.name} onClose={onClose} tall>
      <FigurePanel ex={ex} big />
      <div className="chip-wrap mt-3 mb-4">
        <span className="badge">{LEVEL[ex.level]}</span>
        <span className="badge recent">{kitText(ex)}</span>
        <span className="badge recent">{targetText(ex)}</span>
      </div>
      {not && (
        <div className="nudge care">
          <Icon name="alert" size={18} />
          <span>Not in your plans: {not}. Check with your doctor or physio if you’re unsure.</span>
        </div>
      )}

      <div className="list-header">Works</div>
      <div className="card">
        <MuscleMap muscles={ex.muscles} />
      </div>

      <div className="list-header">How to</div>
      <div className="card">
        <ol className="howto">
          {ex.cues.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
      </div>

      <div className="list-header">Watch out for</div>
      <div className="card">
        <ul className="howto">
          {ex.mistakes.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>

      {ex.flags.length > 0 && (
        <div className="stack mt-4">
          {ex.flags.map((f) => (
            <div key={f} className="nudge care m-0">
              <Icon name="info" size={18} />
              <span>{FLAG_NOTES[f]}</span>
            </div>
          ))}
        </div>
      )}

      {(ex.easier || ex.harder) && (
        <>
          <div className="list-header">Make it easier or harder</div>
          <div className="list">
            {ex.easier && link(ex.easier, 'Easier')}
            {ex.harder && link(ex.harder, 'Harder')}
          </div>
        </>
      )}

      {onSwap && (
        <>
          <div className="list-header">Swap it for</div>
          <SwapList ex={ex} c={c} onPick={onSwap} />
        </>
      )}
      <p className="list-footer">Stop if something hurts (a stretch or burn is fine; a sharp or joint pain isn’t).</p>
    </Sheet>
  )
}

/** Moves that can stand in for this one, the safe ones first. */
export function swapOptions(ex, c) {
  const ids = [ex.easier, ...ex.swaps, ...EXERCISES.filter((x) => x.pattern === ex.pattern && x.id !== ex.id).map((x) => x.id)]
  const seen = new Set([ex.id])
  const out = []
  for (const id of ids) {
    if (!id || seen.has(id) || !EXERCISE_BY_ID[id]) continue
    seen.add(id)
    out.push({ ex: EXERCISE_BY_ID[id], ok: allowed(EXERCISE_BY_ID[id], c) })
  }
  return out.sort((a, b) => Number(b.ok) - Number(a.ok)).slice(0, 8)
}

function SwapList({ ex, c, onPick }) {
  const opts = swapOptions(ex, c)
  if (!opts.length) return <p className="list-footer">Nothing similar in the library.</p>
  return (
    <div className="list">
      {opts.map(({ ex: o, ok }) => (
        <ExRow key={o.id} ex={o} sub={ok ? `${targetText(o)} · ${kitText(o)}` : whyNot(o, c)} onClick={ok ? () => onPick(o.id) : undefined} disabled={!ok} />
      ))}
    </div>
  )
}

/** Pick a replacement during a session. */
export function SwapSheet({ id, onPick, onClose }) {
  const { profile } = useApp()
  const c = useMemo(() => constraintsFor(profile.training_prefs, profile), [profile])
  const ex = EXERCISE_BY_ID[id]
  if (!ex) return null
  return (
    <Sheet title={`Swap ${ex.name}`} onClose={onClose}>
      <p className="small muted mb-3">The rest of its sets will use the new move. Your log keeps what you’ve already done.</p>
      <SwapList ex={ex} c={c} onPick={onPick} />
    </Sheet>
  )
}

/** Every exercise, searchable: the ones that fit your kit and limits first. */
export function ExerciseLibrarySheet({ onClose }) {
  const { profile } = useApp()
  const c = useMemo(() => constraintsFor(profile.training_prefs, profile), [profile])
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('all')
  const [mine, setMine] = useState(true)
  const [detail, setDetail] = useState(null)
  const query = q.trim().toLowerCase()
  const shown = EXERCISES.filter((ex) => (group === 'all' || groupOf(ex) === group) && (!mine || allowed(ex, c)) && (!query || `${ex.name} ${kitText(ex)}`.toLowerCase().includes(query)))
  return (
    <Sheet title="Exercise library" onClose={onClose} tall>
      <div className="search-field mb-3">
        <Icon name="search" />
        <input className="input" type="search" placeholder={`Search ${EXERCISES.length} exercises`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search exercises" />
      </div>
      <div className="chips mb-2">
        {GROUPS.map(([g, label]) => (
          <button key={g} type="button" className={`chip${group === g ? ' tinted' : ''}`} onClick={() => setGroup(g)}>
            {label}
          </button>
        ))}
      </div>
      <label className="check-row">
        <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
        Only ones that fit my kit and limits
      </label>
      {shown.length ? (
        <div className="list mt-2">
          {shown.map((ex) => (
            <ExRow key={ex.id} ex={ex} sub={`${targetText(ex)} · ${kitText(ex)}`} onClick={() => setDetail(ex.id)} />
          ))}
        </div>
      ) : (
        <p className="list-footer">{mine ? 'Nothing here fits your kit and limits. Untick the box to see everything.' : `No exercise called “${q}”.`}</p>
      )}
      {detail && <ExerciseSheet id={detail} onClose={() => setDetail(null)} />}
    </Sheet>
  )
}
