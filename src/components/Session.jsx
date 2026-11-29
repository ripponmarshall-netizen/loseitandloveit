import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../appContext.js'
import { EXERCISE_BY_ID } from '../data/exercises.js'
import { formatLoad, lbToKg, loadStep, roundLoad } from '../lib/calc.js'
import { constraintsFor, targetFor } from '../lib/programme.js'
import * as S from '../lib/session.js'
import { clearDraft, readDraft, uidOf, writeDraft } from '../lib/sessionDraft.js'
import { buzz, createBeeper, keepAwake } from '../lib/workoutDevice.js'
import { ExerciseSheet, ExThumb, FigurePanel, SwapSheet, targetText } from './ExerciseSheet.jsx'
import { Icon, Screen, Sheet, useSheetClose } from './ui.jsx'

const mmss = (sec) => {
  const s = Math.max(0, Math.ceil(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const PHASE = { warmup: ['Warm-up', 'var(--orange)'], main: ['Workout', 'var(--brand)'], cooldown: ['Cool-down', 'var(--indigo)'] }

/** Starting weight when none is known yet: light dumbbells, a light plate. */
const firstLoad = (load, units) => (load === 'stack' ? (units === 'imperial' ? lbToKg(20) : 10) : units === 'imperial' ? lbToKg(10) : 5)

function Stepper({ label, value, onMinus, onPlus }) {
  return (
    <div className="set-field">
      <span className="field-label">{label}</span>
      <div className="stepper">
        <button type="button" aria-label={`Less ${label.toLowerCase()}`} onClick={onMinus}>−</button>
        <span className="stepper-v num" aria-live="polite">{value}</span>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={onPlus}>+</button>
      </div>
    </div>
  )
}

/** Reps and weight of a set already logged, to correct during the rest. */
function SetEditor({ s, index, units, onChange, title }) {
  const l = s.log[index]
  const st = s.steps[index]
  const ex = st && EXERCISE_BY_ID[st.ex]
  if (!l || l.skip || !ex || (!st.reps && !ex.load)) return null
  const step = ex.load ? loadStep(ex.load, units, l.kg || 0) : 0
  return (
    <div className="card compact set-editor">
      <p className="small muted mb-2">{title || `Just done: ${ex.name}, set ${st.set}`}. Correct it if needed.</p>
      <div className="row wrap set-fields">
        {st.reps && <Stepper label="Reps" value={l.reps ?? '—'} onMinus={() => onChange({ reps: Math.max(0, (l.reps ?? 0) - 1) })} onPlus={() => onChange({ reps: (l.reps ?? 0) + 1 })} />}
        {ex.load && (
          <Stepper
            label="Weight"
            value={l.kg ? formatLoad(l.kg, units) : '—'}
            onMinus={() => onChange({ kg: l.kg ? Math.max(0, roundLoad(l.kg - step, ex.load, units)) || null : null })}
            onPlus={() => onChange({ kg: l.kg ? roundLoad(l.kg + step, ex.load, units) : roundLoad(firstLoad(ex.load, units), ex.load, units) })}
          />
        )}
      </div>
    </div>
  )
}

function Progress({ s }) {
  return (
    <div className="sess-progress" aria-label={`Set ${Math.min(s.i + 1, s.steps.length)} of ${s.steps.length}`}>
      {s.steps.map((st, k) => (
        <i key={k} className={s.log[k]?.skip ? 'skip' : s.log[k] ? 'done' : k === s.i ? 'now' : ''} />
      ))}
    </div>
  )
}

function Ring({ fraction, children }) {
  return (
    <div className="sess-ring" style={{ '--p': Math.max(0, Math.min(1, fraction)) }}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="track" cx="60" cy="60" r="52" />
        <circle className="bar" cx="60" cy="60" r="52" pathLength="1" />
      </svg>
      <div className="sess-ring-label">{children}</div>
    </div>
  )
}

const RPE = [
  [1, 'Very easy'], [2, 'Easy'], [3, 'Easy'], [4, 'Moderate'], [5, 'Moderate'],
  [6, 'Moderate'], [7, 'Hard'], [8, 'Hard'], [9, 'Very hard'], [10, 'All out'],
]

function StopRulesSheet({ onClose }) {
  return (
    <Sheet title="Stay safe" onClose={onClose}>
      <div className="nudge urgent">
        <Icon name="alert" size={18} />
        <span>Stop straight away and get help if you have chest pain, pressure or tightness, feel faint or dizzy, get unusually short of breath, or your heart races or flutters. In Jamaica, dial 110 for an ambulance.</span>
      </div>
      <ul className="howto">
        <li>A burn in the muscle is fine. A sharp or joint pain isn’t: stop that move and swap it.</li>
        <li>Breathe out as you push or lift. Never hold your breath.</li>
        <li>In the heat, train early or late, keep water near, and stop if you feel sick or dizzy.</li>
        <li>On insulin or tablets that can cause lows? Check your sugar first and keep something sweet nearby.</li>
      </ul>
    </Sheet>
  )
}

function ExitSheet({ s, onFinish, onLeave, onDiscard, onClose }) {
  const [ref, dismiss] = useSheetClose(onClose)
  const did = s.log.filter((l) => l && !l.skip).length
  return (
    <Sheet ref={ref} title="Stop here?" onClose={onClose}>
      <p className="small muted mb-4">{did ? `${did} set${did === 1 ? '' : 's'} done so far.` : 'Nothing logged yet.'}</p>
      <div className="btn-col">
        {did > 0 && <button type="button" className="btn block" onClick={onFinish}>Finish and save</button>}
        <button type="button" className="btn secondary block" onClick={dismiss}>Keep going</button>
        <button type="button" className="btn gray block" onClick={onLeave}>Leave it for now (resume later)</button>
        <button type="button" className="btn destructive block" onClick={onDiscard}>Discard this workout</button>
      </div>
    </Sheet>
  )
}

/** Finished: how hard was it, then save. */
function FinishPanel({ s, units, onEdit, onSave, busy }) {
  const [rpe, setRpe] = useState(null)
  const [notes, setNotes] = useState('')
  const sum = S.summarise(s)
  const last = s.log.reduce((k, l, i) => (l && !l.skip ? i : k), -1)
  return (
    <div className="sess-finish">
      <div className="center mb-4">
        <span className="finish-badge" aria-hidden="true"><Icon name="check" strokeWidth={3} /></span>
        <h1 className="m-0">Session done</h1>
        <p className="muted m-0">{sum.setsDone} sets · {Math.round(sum.durationMin)} min</p>
      </div>
      {last >= 0 && <SetEditor s={s} index={last} units={units} onChange={(p) => onEdit(last, p)} title="Your last set" />}
      <div className="list-header">How hard was that, overall?</div>
      <div className="rpe-grid" role="radiogroup" aria-label="Effort from 1 to 10">
        {RPE.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={rpe === v} className={`rpe${rpe === v ? ' on' : ''}`} onClick={() => setRpe(v)}>
            <span className="num">{v}</span>
          </button>
        ))}
      </div>
      <p className="list-footer">{rpe ? `${rpe}: ${RPE[rpe - 1][1]}.` : '1 is a gentle walk, 10 is all you had.'} It sharpens the calorie estimate and your next targets.</p>
      <label className="field mt-4">
        <span>Notes (optional)</span>
        <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything hurt? Felt easy?" maxLength={300} />
      </label>
      <div className="btn-col">
        <button type="button" className="btn block" disabled={busy || !rpe} onClick={() => onSave(rpe, notes.trim() || null)}>Save workout</button>
        <button type="button" className="btn plain block" disabled={busy} onClick={() => onSave(null, notes.trim() || null)}>Save without rating</button>
      </div>
    </div>
  )
}

/** Saved: the burn as a range, what was done, what's next, a water top-up. */
function SummaryPanel({ saved, units, onDone }) {
  const { store, bumpData, toast, today } = useApp()
  const { burn, summary, added, next } = saved
  const [water, setWater] = useState(0)
  const hour = new Date().getHours()
  async function addWater(ml) {
    try {
      const [day] = await store.listDailyLogs(added.log_date, added.log_date)
      await store.saveDailyLog(added.log_date, { water_ml: (Number(day?.water_ml) || 0) + ml })
      setWater((w) => w + ml)
      bumpData()
    } catch (e) {
      toast(e.message, 'error')
    }
  }
  return (
    <div className="sess-finish">
      <div className="card tinted burn-card">
        <span className="eyebrow">Estimated burn</span>
        <div className="figure">≈ {burn.kcal} <span className="figure-unit">kcal</span></div>
        <p className="small muted m-0">Likely {burn.low}–{burn.high} kcal, above what you’d burn resting. Worked out from your {summary.activeMin} minutes of timed work, the rests, your effort and your weight. Anyone’s real burn varies about a quarter either way.</p>
      </div>
      <div className="stats">
        <div className="stat"><div className="l">Total</div><div className="v num">{Math.round(summary.durationMin)}<small> min</small></div></div>
        <div className="stat"><div className="l">Working</div><div className="v num">{Math.round(summary.activeMin)}<small> min</small></div></div>
        <div className="stat"><div className="l">Sets</div><div className="v num">{summary.setsDone}</div></div>
      </div>
      <div className="list">
        {summary.exercises.map((x) => {
          const ex = EXERCISE_BY_ID[x.ex]
          const sets = x.log.filter((l) => !l.skip).map((l) => (l.reps != null ? `${l.reps}${l.kg ? ` @ ${formatLoad(l.kg, units)}` : ''}` : `${Math.round(l.sec)} s`))
          return (
            <div key={x.ex} className="list-row ex-row">
              {ex && <ExThumb ex={ex} />}
              <span className="label">
                <span className="ellipsis d-block">{x.name}</span>
                <span className="sub">{sets.join(' · ') || 'Skipped'}</span>
              </span>
            </div>
          )
        })}
      </div>
      {next.length > 0 && (
        <>
          <div className="list-header">Next time</div>
          <div className="card">
            <ul className="howto">
              {next.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </>
      )}
      <div className="list-header">Top up your water{water ? ` · +${water} ml` : ''}</div>
      <div className="row mb-2">
        <button type="button" className="chip tinted" onClick={() => addWater(250)}><Icon name="drop" size={15} /> +250 ml</button>
        <button type="button" className="chip tinted" onClick={() => addWater(500)}><Icon name="drop" size={15} /> +500 ml</button>
      </div>
      {added.log_date === today && hour >= 10 && hour < 16 && <p className="list-footer">Training in the heat of the day: drink a bit more than usual.</p>}
      <p className="list-footer">Wore your Apple Watch? Open this workout from Workouts and type its Active Calories under “Use your own number”.</p>
      <div className="btn-col mt-4">
        <button type="button" className="btn block" onClick={onDone}>Done</button>
      </div>
    </div>
  )
}

/**
 * The live workout. Every tap is saved on the phone straight away (see
 * lib/sessionDraft.js), and the clocks run on timestamps, so locking the
 * phone, a call or closing the app loses nothing.
 */
export function SessionScreen({ draft, back, onClose }) {
  const { store, units, currentWeightKg, profile, bumpData, toast, session, openScreen } = useApp()
  const uid = uidOf(session)
  const [s, setS] = useState(() => draft || readDraft(uid))
  const sRef = useRef(s)
  const [now, setNow] = useState(() => Date.now())
  const [panel, setPanel] = useState(null) // 'exit' | 'stop' | { how } | { swap }
  const [saved, setSaved] = useState(null)
  const [busy, setBusy] = useState(false)
  const [sound, setSound] = useState(true)
  const beeper = useMemo(() => createBeeper(), [])
  const ticked = useRef('')
  const weightKg = currentWeightKg || Number(profile.start_weight_kg)

  const close = useCallback(() => (back ? openScreen(back) : onClose()), [back, openScreen, onClose])
  const update = useCallback(
    (fn) => {
      const cur = sRef.current
      if (!cur) return
      const next = fn(cur, Date.now())
      if (next === cur) return
      sRef.current = next
      setS(next)
      writeDraft(uid, next)
    },
    [uid],
  )

  useEffect(() => keepAwake(), [])
  useEffect(() => () => beeper.close(), [beeper])
  useEffect(() => {
    beeper.enabled = sound
  }, [beeper, sound])

  // Catch up with the clock four times a second (and straight away when the app comes back).
  useEffect(() => {
    const signal = (e) => {
      if (e === 'switch') {
        beeper.beep('switch')
        buzz([80, 60, 80])
      } else {
        beeper.beep('done')
        buzz(200)
      }
    }
    const run = () => {
      const t = Date.now()
      setNow(t)
      const cur = sRef.current
      if (!cur || cur.status === 'done') return
      const { state, events } = S.tick(cur, t)
      if (events.length) {
        sRef.current = state
        setS(state)
        writeDraft(uid, state)
        events.forEach(signal)
        return
      }
      // 3, 2, 1 before a rest or a timed set ends.
      const step = cur.steps[cur.i]
      const end = cur.pausedAt ? null : cur.status === 'rest' ? cur.restUntil : cur.status === 'work' && step?.secs ? cur.at + S.stepSecs(step) * 1000 : null
      if (end) {
        const left = Math.ceil((end - t) / 1000)
        const k = `${cur.i}:${cur.status}:${left}`
        if (left >= 1 && left <= 3 && ticked.current !== k) {
          ticked.current = k
          beeper.beep('tick')
        }
      }
    }
    const id = setInterval(run, 250)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', run)
    }
  }, [uid, beeper])

  if (!s) {
    return (
      <Screen title="Workout" onClose={onClose}>
        <p className="muted">That workout has already been saved or discarded.</p>
      </Screen>
    )
  }

  const t = s.pausedAt ?? now
  const step = S.currentStep(s)
  const ex = step && EXERCISE_BY_ID[step.ex]
  const elapsed = s.startedAt ? (t - s.startedAt - s.pausedMs) / 1000 : 0
  const open = s.log.findIndex((l) => l?.open)
  const [phaseLabel, phaseColor] = PHASE[step?.phase] || PHASE.main

  async function save(rpe, notes) {
    setBusy(true)
    try {
      const row = S.toWorkout(sRef.current, { weightKg, rpe, notes })
      const { burn, summary, ...toSave } = row
      const added = await store.addWorkout(toSave)
      // What to aim for next time, from this session.
      const c = constraintsFor(profile.training_prefs, profile)
      const next = sRef.current.items
        .filter((it) => it.phase !== 'warmup' && it.phase !== 'cooldown')
        .map((it) => targetFor({ ...it, phase: 'main', kg: null }, [added], { units, c }))
        .map((x) => x.why && `${EXERCISE_BY_ID[x.ex]?.name}: ${x.why}`)
        .filter((x) => x && !/First time/.test(x))
      clearDraft(uid)
      bumpData()
      setSaved({ added, burn, summary, next })
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const finishNow = () => {
    setPanel(null)
    update((x, n) => S.finishSession(x, n))
  }
  const onX = () => {
    if (saved) return close()
    if (!s.log.some(Boolean) && !s.startedAt) {
      clearDraft(uid)
      return close()
    }
    setPanel('exit')
  }

  const target = () => {
    if (!step || !ex) return ''
    const kg = S.suggestedKg(s)
    return [targetText(ex, { reps: step.reps, secs: step.secs }), ex.load ? (kg ? formatLoad(kg, units) : 'pick a weight') : null].filter(Boolean).join(' · ')
  }

  let body
  if (saved) {
    body = <SummaryPanel saved={saved} units={units} onDone={close} />
  } else if (s.status === 'done') {
    body = <FinishPanel s={s} units={units} busy={busy} onEdit={(i, p) => update((x) => S.editSet(x, i, p))} onSave={save} />
  } else {
    const timed = !!step?.secs
    const total = S.stepSecs(step)
    const setLeft = s.status === 'work' && timed ? (s.at + total * 1000 - t) / 1000 : 0
    const restLeft = s.status === 'rest' ? (s.restUntil - t) / 1000 : 0
    const restTotal = s.status === 'rest' ? Math.max(1, (s.restUntil - s.at) / 1000) : 1
    const rest = s.status === 'rest'
    body = (
      <div className="sess">
        <Progress s={s} />
        {s.pausedAt && (
          <div className="card tinted paused-card">
            <span className="headline">Paused</span>
            <button type="button" className="btn sm" onClick={() => update((x, n) => S.resume(x, n))}>
              <Icon name="play" size={16} /> Resume
            </button>
          </div>
        )}
        {rest ? (
          <>
            <span className="eyebrow sess-eyebrow">Rest</span>
            <Ring fraction={restLeft / restTotal}>
              <span className="sess-time num">{mmss(restLeft)}</span>
            </Ring>
            <div className="row sess-rest-btns">
              <button type="button" className="btn gray sm" onClick={() => update((x, n) => S.adjustRest(x, -15, n))}>−15 s</button>
              <button type="button" className="btn gray sm" onClick={() => update((x, n) => S.adjustRest(x, 15, n))}>+15 s</button>
            </div>
            {open >= 0 && <SetEditor s={s} index={open} units={units} onChange={(p) => update((x) => S.editSet(x, open, p))} />}
            <button type="button" className="card up-next" onClick={() => setPanel({ how: step.ex })}>
              <ExThumb ex={ex} />
              <span className="grow">
                <span className="eyebrow d-block">Up next · set {step.set} of {step.of}</span>
                <span className="headline d-block ellipsis">{ex.name}</span>
                <span className="small muted d-block">{target()}</span>
              </span>
            </button>
            <div className="btn-col">
              <button type="button" className="btn block" onClick={() => { beeper.unlock(); update((x, n) => S.beginSet(x, n)) }}>
                <Icon name="play" size={18} /> Start next set
              </button>
              <button type="button" className="btn plain block" onClick={() => update((x) => S.addSet(x))}>
                <Icon name="plus" size={16} /> One more set of {EXERCISE_BY_ID[s.steps[s.i - 1]?.ex]?.name || 'that'}
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="eyebrow sess-eyebrow" style={{ '--c': phaseColor }}>{phaseLabel} · set {step.set} of {step.of}</span>
            <h1 className="sess-name">{ex.name}</h1>
            <p className="sess-target">{target()}</p>
            {step.note && <p className="small muted center">{step.note}</p>}
            <FigurePanel ex={ex} big />
            <p className="sess-cue">{ex.cues[0]}</p>
            {s.status === 'work' && timed ? (
              <Ring fraction={setLeft / Math.max(1, total)}>
                <span className="sess-time num">{mmss(setLeft)}</span>
                {step.each && <span className="caption muted">{s.half ? 'Second side' : 'First side'}</span>}
              </Ring>
            ) : s.status === 'work' ? (
              <div className="sess-clock">
                <span className="sess-time num">{mmss((t - s.at) / 1000)}</span>
                <span className="caption muted">this set</span>
              </div>
            ) : null}
            {open >= 0 && s.status === 'ready' && <SetEditor s={s} index={open} units={units} onChange={(p) => update((x) => S.editSet(x, open, p))} />}
            <div className="btn-col">
              {s.status === 'ready' && (
                <button type="button" className="btn block" onClick={() => { beeper.unlock(); beeper.beep('go'); update((x, n) => S.beginSet(x, n)) }}>
                  <Icon name="play" size={18} /> {s.startedAt ? 'Start set' : 'Start workout'}
                </button>
              )}
              {s.status === 'work' && (
                <button type="button" className={`btn block${timed ? ' secondary' : ''}`} onClick={() => update((x, n) => S.completeSet(x, n))}>
                  <Icon name="check" size={18} strokeWidth={2.6} /> {timed ? 'Done early' : 'Done'}
                </button>
              )}
            </div>
            <div className="row sess-links">
              <button type="button" className="link small" onClick={() => setPanel({ how: step.ex })}>How to</button>
              <button type="button" className="link small" onClick={() => setPanel({ swap: step.ex })}>Swap</button>
              <button type="button" className="link small" onClick={() => update((x, n) => S.skipSet(x, n))}>Skip set</button>
              {step.of - step.set > 0 && <button type="button" className="link small" onClick={() => update((x, n) => S.skipExercise(x, n))}>Skip move</button>}
            </div>
          </>
        )}
        <button type="button" className="link small stop-link" onClick={() => setPanel('stop')}>
          <Icon name="alert" size={15} /> When to stop
        </button>
      </div>
    )
  }

  const action = saved || s.status === 'done' ? null : (
    <div className="row">
      <button type="button" className="icon-btn quiet" aria-label={sound ? 'Mute beeps' : 'Turn beeps on'} onClick={() => setSound((v) => !v)}>
        <Icon name={sound ? 'volume' : 'mute'} />
      </button>
      {s.startedAt && (
        <button type="button" className="icon-btn quiet" aria-label={s.pausedAt ? 'Resume' : 'Pause'} onClick={() => update((x, n) => (x.pausedAt ? S.resume(x, n) : S.pause(x, n)))}>
          <Icon name={s.pausedAt ? 'play' : 'pause'} />
        </button>
      )}
    </div>
  )

  return (
    <Screen title={s.title} eyebrow={s.startedAt && !saved && s.status !== 'done' ? `${mmss(elapsed)} so far` : 'Workout'} onClose={onX} closeLabel="Stop or leave the workout" action={action} className="session-screen" scrollKey={`${s.i}:${s.status}:${!!saved}`}>
      <div onPointerDown={() => beeper.unlock()}>{body}</div>
      {panel === 'stop' && <StopRulesSheet onClose={() => setPanel(null)} />}
      {panel === 'exit' && (
        <ExitSheet
          s={s}
          onClose={() => setPanel(null)}
          onFinish={finishNow}
          onLeave={() => {
            setPanel(null)
            onClose()
          }}
          onDiscard={() => {
            clearDraft(uid)
            setPanel(null)
            toast('Workout discarded')
            close()
          }}
        />
      )}
      {panel?.how && (
        <ExerciseSheet
          id={panel.how}
          onClose={() => setPanel(null)}
          onSwap={s.status !== 'done' ? (id) => { update((x) => S.swapExercise(x, id)); setPanel(null) } : undefined}
        />
      )}
      {panel?.swap && <SwapSheet id={panel.swap} onClose={() => setPanel(null)} onPick={(id) => { update((x) => S.swapExercise(x, id)); setPanel(null) }} />}
    </Screen>
  )
}
