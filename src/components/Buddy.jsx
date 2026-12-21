import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../appContext.js'
import { EXERCISE_BY_ID, GUIDED_PRESETS, GYM_STATIONS, KIT } from '../data/exercises.js'
import { ageFromBirthYear, CONDITIONS, cleanConditions, formatLoad, inputToKg, weightValue, weightUnit } from '../lib/calc.js'
import { addDays } from '../lib/dates.js'
import { requestWorkoutPlan } from '../lib/ai.js'
import {
  blockOver,
  blockWeek,
  buildPlan,
  constraintsFor,
  guidedPerWeek,
  historyFor,
  libraryFor,
  nextSessionKey,
  presetToRun,
  sessionMinutes,
  sessionToRun,
  vetPlan,
  weekProgress,
} from '../lib/programme.js'
import { startSession } from '../lib/session.js'
import { readDraft, uidOf, writeDraft } from '../lib/sessionDraft.js'
import { ExRow, kitText, targetText } from './ExerciseSheet.jsx'
import { Icon, ListRow, MenuRow, Screen, Segmented, Spinner, ToggleRow } from './ui.jsx'

// The health check: plain-language versions of the usual pre-exercise
// screening questions. Any "yes" keeps the plan gentle until a doctor says otherwise.
const SCREEN_QUESTIONS = [
  ['heart', 'Has a doctor said you have a heart condition, or to exercise only with medical supervision?'],
  ['chest_pain', 'Do you get chest pain or pressure when you’re active, or have you had chest pain at rest in the last month?'],
  ['dizzy', 'Do you lose your balance from dizziness, or have you fainted in the last year?'],
  ['bp', 'Is your blood pressure high and not yet under control?'],
  ['pregnant', 'Are you pregnant, or have you had a baby in the last 6 months?'],
  ['joint', 'Has a doctor told you to avoid some kinds of exercise, or do you have a bone, joint or back problem that activity makes worse?'],
  ['surgery', 'Have you had surgery in the last 3 months?'],
]
const GOALS = [['lose_fat', 'Lose fat, keep muscle'], ['strength', 'Get stronger'], ['fitness', 'Fitter heart and lungs'], ['move_more', 'Just move more']]
const LEVELS = [['new', 'New to it'], ['some', 'Some'], ['regular', 'Regular']]
const LIMITS = [['knees', 'Knees'], ['back', 'Lower back'], ['shoulders', 'Shoulders'], ['wrists', 'Wrists'], ['floor', 'Getting down to the floor']]
const DEFAULT_PREFS = { kit: [], days: 3, minutes: 30, goal: 'lose_fat', level: 'new', quiet: false, limits: [], db_max_kg: null, notes: null, screen: null }

const toggle = (list = [], v, on) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v))

// ---------------------------------------------------------------- setup

function HealthStep({ prefs, onNext }) {
  const [flags, setFlags] = useState(prefs.screen?.flags || [])
  return (
    <>
      <p className="muted">A few safety questions first, the same kind a gym asks. Answer for how things are now.</p>
      <div className="list">
        {SCREEN_QUESTIONS.map(([k, q]) => (
          <ToggleRow key={k} label={q} checked={flags.includes(k)} onChange={(on) => setFlags((f) => toggle(f, k, on))} />
        ))}
      </div>
      {flags.length > 0 ? (
        <div className="nudge care mt-4">
          <Icon name="alert" size={18} />
          <span>Please check with your doctor before you start. Until you change these answers, your plans stay gentle: easy effort, no jumping and no long holds.</span>
        </div>
      ) : (
        <p className="list-footer">All “no”: good to go. You can change these answers any time.</p>
      )}
      <div className="btn-col mt-4">
        <button type="button" className="btn block" onClick={() => onNext({ screen: { at: new Date().toISOString(), flags } })}>Next</button>
      </div>
    </>
  )
}

function KitStep({ prefs, units, onNext, onBack }) {
  const [kit, setKit] = useState(prefs.kit || [])
  const [gym, setGym] = useState((prefs.kit || []).some((k) => GYM_STATIONS.includes(k)))
  const [max, setMax] = useState(prefs.db_max_kg ? String(Math.round(weightValue(prefs.db_max_kg, units))) : '')
  const has = (k) => kit.includes(k)
  const set = (k) => (on) => setKit((x) => toggle(x, k, on))
  const done = () => {
    const kitOut = gym ? kit : kit.filter((k) => !GYM_STATIONS.includes(k))
    const kg = max ? inputToKg(max, units) : null
    onNext({ kit: kitOut, db_max_kg: has('dumbbells') && kg > 0 ? kg : null })
  }
  return (
    <>
      <p className="muted">What do you have at home? Bodyweight moves are always on the menu.</p>
      <div className="list">
        <ToggleRow icon="dumbbell" color="var(--orange)" label="Dumbbells" checked={has('dumbbells')} onChange={set('dumbbells')} />
        {has('dumbbells') && (
          <label className="list-row">
            <span className="label">Heaviest pair ({weightUnit(units)})</span>
            <input className="input medium" inputMode="decimal" placeholder="optional" value={max} onChange={(e) => setMax(e.target.value)} aria-label={`Heaviest dumbbell in ${weightUnit(units)}`} />
          </label>
        )}
        <ToggleRow icon="grid" color="var(--teal)" label={KIT.chair.label} checked={has('chair')} onChange={set('chair')} />
        <ToggleRow icon="bolt" color="var(--pink)" label={KIT.rope.label} checked={has('rope')} onChange={set('rope')} />
        <ToggleRow icon="house" color="var(--indigo)" label="Home multi-gym (weight stack)" sub="Pick the stations yours has" checked={gym} onChange={setGym} />
      </div>
      {gym && (
        <>
          <div className="list-header">Stations</div>
          <div className="list">
            {GYM_STATIONS.map((k) => (
              <ToggleRow key={k} label={KIT[k].label} checked={has(k)} onChange={set(k)} />
            ))}
          </div>
        </>
      )}
      <div className="btn-col mt-4">
        <button type="button" className="btn block" onClick={done}>Next</button>
        <button type="button" className="btn plain block" onClick={onBack}>Back</button>
      </div>
    </>
  )
}

function WeekStep({ prefs, onNext, onBack, busy }) {
  const [p, setP] = useState({ ...DEFAULT_PREFS, ...prefs })
  const set = (k) => (v) => setP((x) => ({ ...x, [k]: v }))
  return (
    <>
      <div className="list-header">Days a week</div>
      <Segmented value={String(p.days)} onChange={(v) => set('days')(Number(v))} options={[['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]} label="Days a week" />
      <div className="list-header">Minutes a session</div>
      <Segmented value={String(p.minutes)} onChange={(v) => set('minutes')(Number(v))} options={[['20', '20'], ['30', '30'], ['45', '45'], ['60', '60']]} label="Minutes a session" />
      <div className="list-header">How much exercise do you do now?</div>
      <Segmented value={p.level} onChange={set('level')} options={LEVELS} label="Experience" />
      <div className="list mt-4">
        <MenuRow icon="target" color="var(--brand)" label="Main goal" value={p.goal} options={GOALS} onChange={set('goal')} />
        <ToggleRow icon="house" color="var(--purple)" label="No jumping" sub="Neighbours below, or knees that object" checked={p.quiet} onChange={set('quiet')} />
      </div>
      <div className="list-header">Anything that hurts or limits you?</div>
      <div className="list">
        {LIMITS.map(([k, label]) => (
          <ToggleRow key={k} label={label} checked={p.limits.includes(k)} onChange={(on) => set('limits')(toggle(p.limits, k, on))} />
        ))}
      </div>
      <label className="field mt-4">
        <span>Anything else Mimi should know? (optional)</span>
        <textarea className="input" value={p.notes || ''} maxLength={300} onChange={(e) => set('notes')(e.target.value)} placeholder="e.g. old ankle sprain, I work 24-hour shifts" />
      </label>
      <div className="btn-col">
        <button type="button" className="btn block" disabled={busy} onClick={() => onNext({ days: p.days, minutes: p.minutes, level: p.level, goal: p.goal, quiet: p.quiet, limits: p.limits, notes: p.notes })}>
          Save
        </button>
        <button type="button" className="btn plain block" onClick={onBack}>Back</button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Mimi's questions

function QuestionsView({ questions, onAnswer, onCancel, busy }) {
  // Keyed by position: the ids come from the model and might repeat.
  const [ans, setAns] = useState({})
  const pick = (i, q, c) => setAns((a) => ({ ...a, [i]: q.multi ? toggle(a[i], c, !(a[i] || []).includes(c)) : [c] }))
  const ready = questions.every((q, i) => ans[i]?.length)
  return (
    <>
      <p className="muted">Mimi has a couple of questions before making your plan.</p>
      {questions.map((q, i) => (
        <div key={i} className="card q-card">
          <p className="headline mb-3">{q.text}</p>
          <div className="chip-wrap">
            {q.choices.map((c) => (
              <button key={c} type="button" className={`chip${ans[i]?.includes(c) ? ' tinted' : ''}`} aria-pressed={!!ans[i]?.includes(c)} onClick={() => pick(i, q, c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="btn-col">
        <button type="button" className="btn block" disabled={!ready || busy} onClick={() => onAnswer(questions.map((q, i) => ({ question: q.text, answer: ans[i].join(', ') })))}>
          {busy ? <Spinner /> : 'Make my plan'}
        </button>
        <button type="button" className="btn plain block" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- the plan

function WeekDots({ done, target }) {
  return (
    <span className="week-dots" aria-label={`${done} of ${target} sessions this week`}>
      {Array.from({ length: Math.max(target, done) }, (_, i) => (
        <i key={i} className={i < done ? 'on' : ''} />
      ))}
    </span>
  )
}

function SessionCard({ s, onOpen, open, onToggle, onExercise }) {
  return (
    <div className="card plan-session">
      <button type="button" className="plan-session-head" onClick={onToggle} aria-expanded={open}>
        <span className="session-key" aria-hidden="true">{s.key}</span>
        <span className="grow">
          <span className="headline d-block">{s.name}</span>
          <span className="small muted d-block">{s.focus ? `${s.focus} · ` : ''}about {sessionMinutes(s.items)} min</span>
        </span>
        <Icon name={open ? 'up' : 'list'} size={18} />
      </button>
      {open && (
        <div className="inset-list mt-2">
          {s.items.map((it) => {
            const ex = EXERCISE_BY_ID[it.ex]
            if (!ex) return null
            return <ExRow key={it.ex} ex={ex} sub={`${it.phase === 'warmup' ? 'Warm-up · ' : it.phase === 'cooldown' ? 'Stretch · ' : ''}${targetText(ex, { reps: it.reps, secs: it.secs, sets: it.sets })}`} onClick={() => onExercise(it.ex)} />
          })}
          <div className="btn-col mt-3">
            <button type="button" className="btn secondary block" onClick={onOpen}>Do this session now</button>
          </div>
        </div>
      )}
    </div>
  )
}

// Ready-made sessions and the library: there whether or not there's a plan.
function Extras({ workouts, today, c, prefs, onPreset, onLibrary, onSetup }) {
  const perWeek = guidedPerWeek(workouts, today, 4)
  return (
    <>
      <div className="list-header">Quick sessions</div>
      <div className="list">
        {GUIDED_PRESETS.map((p) => {
          const items = presetToRun(p, c)
          if (!items.length) return null
          return <ExRow key={p.id} ex={EXERCISE_BY_ID[items[0].ex]} title={p.name} sub={`${items.length} moves · about ${sessionMinutes(items)} min`} onClick={() => onPreset(p)} />
        })}
      </div>
      <div className="list-header">More</div>
      <div className="list">
        <ListRow icon="list" color="var(--teal)" label="Exercise library" sub={`How to do every move · ${kitText({ kit: prefs?.kit || [] })}`} onClick={onLibrary} />
        <ListRow icon="gear" color="var(--text-2)" label="Your setup" sub="Health check, kit, days and limits" onClick={onSetup} />
      </div>
      <p className="list-footer">Guided sessions a week, last 4 weeks: {perWeek.join(' · ')}.</p>
    </>
  )
}

/**
 * The workout buddy: a plan made for you (by Mimi, or by the app's own rules),
 * the next session to do, how to do every move, and ready-made sessions.
 */
export function BuddyScreen({ onClose }) {
  const app = useApp()
  const { store, profile, saveProfile, units, today, dataVersion, openScreen, openSheet, toast, mode, currentWeightKg, session } = app
  const uid = uidOf(session)
  const prefs = profile.training_prefs || null
  const [plan, setPlan] = useState(undefined)
  const [workouts, setWorkouts] = useState([])
  const [view, setView] = useState(prefs?.screen ? 'plan' : 'health')
  const [busy, setBusy] = useState(false)
  const [questions, setQuestions] = useState(null)
  const [changes, setChanges] = useState([])
  const [openKey, setOpenKey] = useState(null)
  const [kept, setKept] = useState(null) // the current plan, while choosing a new one
  const c = useMemo(() => constraintsFor(prefs, profile), [prefs, profile])
  const ai = mode === 'cloud'

  useEffect(() => {
    let off = false
    Promise.all([store.activePlan(), store.listWorkouts(addDays(today, -120), today)])
      .then(([p, w]) => {
        if (off) return
        setPlan(p)
        setWorkouts(w)
      })
      .catch(() => !off && setPlan(null))
    return () => {
      off = true
    }
  }, [store, today, dataVersion])

  const savePrefs = useCallback(
    async (patch, next) => {
      setBusy(true)
      try {
        await saveProfile({ training_prefs: { ...DEFAULT_PREFS, ...(prefs || {}), ...patch } })
        setView(next)
      } catch (e) {
        toast(e.message, 'error')
      } finally {
        setBusy(false)
      }
    },
    [prefs, saveProfile, toast],
  )

  const go = (draft) => {
    writeDraft(uid, draft)
    openScreen('session', { draft, back: 'buddy' })
  }
  const busyWithOther = () => {
    if (!readDraft(uid)) return false
    toast('Finish or discard the workout you started first.', 'error')
    openScreen('session', { back: 'buddy' })
    return true
  }
  function startPlan(key) {
    if (busyWithOther()) return
    const run = sessionToRun(plan, key, { workouts, today, units, c })
    go(startSession({ id: null, title: run.title, date: today, planId: plan.id, sessionKey: run.key, items: run.items, now: Date.now() }))
  }
  function startPreset(p) {
    if (busyWithOther()) return
    const items = presetToRun(p, c)
    if (!items.length) return toast('Nothing in that session fits your kit and limits.', 'error')
    go(startSession({ id: null, title: p.name, date: today, items, circuit: !!p.circuit, now: Date.now() }))
  }

  async function makeRulesPlan() {
    setBusy(true)
    try {
      setPlan(await store.savePlan(buildPlan({ prefs: prefs || DEFAULT_PREFS, profile, today })))
      setChanges([])
      setView('plan')
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const aiContext = () => {
    const weightKg = currentWeightKg || Number(profile.start_weight_kg)
    const progress = plan ? weekProgress(plan, workouts, today) : null
    return {
      today,
      units: units === 'imperial' ? 'lb' : 'kg',
      person: {
        sex: profile.sex,
        age: ageFromBirthYear(profile.birth_year),
        weight: weightKg ? `${Math.round(weightValue(weightKg, units))} ${weightUnit(units)}` : undefined,
        everyday_activity: profile.activity_level,
        health_conditions: cleanConditions(profile.conditions, profile.sex).map((k) => CONDITIONS[k].short),
        on_glp1_medicine: !!profile.glp1_med,
      },
      setup: {
        kit: (prefs?.kit || []).map((k) => KIT[k]?.label || k),
        heaviest_dumbbells: prefs?.db_max_kg ? formatLoad(prefs.db_max_kg, units) : undefined,
        days_a_week: prefs?.days,
        minutes_a_session: prefs?.minutes,
        goal: GOALS.find(([k]) => k === prefs?.goal)?.[1],
        experience: LEVELS.find(([k]) => k === prefs?.level)?.[1],
        no_jumping: !!prefs?.quiet,
        limits: (prefs?.limits || []).map((k) => LIMITS.find(([x]) => x === k)?.[1] || k),
        notes: prefs?.notes || undefined,
      },
      health_check: c.gentle ? 'some answers were yes: gentle plan only (easy effort, no jumping, no long holds, 2 sets at most per move)' : 'all clear',
      safety_notes: c.notes,
      recent_guided_sessions: historyFor(workouts, { units, limit: 10 }),
      guided_sessions_per_week_last_4: guidedPerWeek(workouts, today, 4),
      current_plan: plan
        ? {
            title: plan.title,
            week: blockWeek(plan, today),
            of_weeks: plan.weeks,
            days_per_week: plan.days_per_week,
            this_week_done: progress?.done,
            sessions: plan.sessions.map((s) => ({ key: s.key, name: s.name, moves: s.items.map((it) => `${it.ex} ${it.sets}x${it.secs ? `${it.secs}s` : it.reps?.join('-')}`) })),
          }
        : undefined,
    }
  }

  async function askMimi({ answers = null, review = false } = {}) {
    setBusy(true)
    try {
      const res = await requestWorkoutPlan({ mode: review ? 'review' : 'plan', context: aiContext(), library: libraryFor(c), answers, allowQuestions: !answers && !review })
      if (res.kind === 'ask' && res.questions?.length && !answers && !review) {
        setQuestions(res.questions)
        setView('ask')
        return
      }
      const { plan: vetted, changes: notes } = vetPlan(res.plan, c, { today, prefs: prefs || DEFAULT_PREFS })
      const saved = review && plan
        ? await store.updatePlan(plan.id, { title: vetted.title, sessions: vetted.sessions, review: res.message || null, reviewed_at: new Date().toISOString() })
        : await store.savePlan({ ...vetted, summary: res.message || vetted.summary })
      setPlan(saved)
      setChanges(notes)
      setQuestions(null)
      setView('plan')
      toast(review ? 'Plan updated' : 'Your plan is ready')
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  // ------------------------------------------------------------ views

  let title = 'Workout buddy'
  let body
  if (view === 'health') {
    title = 'Health check'
    body = <HealthStep prefs={prefs || DEFAULT_PREFS} onNext={(patch) => savePrefs(patch, 'kit')} />
  } else if (view === 'kit') {
    title = 'Your kit'
    body = <KitStep prefs={prefs || DEFAULT_PREFS} units={units} onBack={() => setView('health')} onNext={(patch) => savePrefs(patch, 'week')} />
  } else if (view === 'week') {
    title = 'Your week'
    body = <WeekStep prefs={prefs || DEFAULT_PREFS} busy={busy} onBack={() => setView('kit')} onNext={(patch) => savePrefs(patch, 'plan')} />
  } else if (view === 'ask' && questions) {
    title = 'A few questions'
    body = <QuestionsView questions={questions} busy={busy} onAnswer={(answers) => askMimi({ answers })} onCancel={() => setView('plan')} />
  } else if (plan === undefined) {
    body = <div className="loading-block"><Spinner /></div>
  } else if (!plan) {
    body = (
      <>
        <div className="buddy-intro">
          <span className="tile-icon" aria-hidden="true"><Icon name="dumbbell" /></span>
          <p className="m-0">A 4-week plan for your kit, days and limits. Every move has a moving demo and steps, the session screen times your sets and rests, and the burn comes from what you actually did.</p>
        </div>
        {c.notes.map((n) => (
          <div key={n} className="nudge care"><Icon name="info" size={18} /><span>{n}</span></div>
        ))}
        <div className="btn-col">
          {ai && (
            <button type="button" className="btn block" disabled={busy} onClick={() => askMimi()}>
              {busy ? <Spinner /> : <><Icon name="sparkles" size={18} /> Plan it with Mimi</>}
            </button>
          )}
          <button type="button" className={`btn block${ai ? ' secondary' : ''}`} disabled={busy} onClick={makeRulesPlan}>Use the app’s own plan</button>
          {kept && <button type="button" className="btn plain block" disabled={busy} onClick={() => setPlan(kept)}>Keep my current plan</button>}
        </div>
        <p className="list-footer">{ai ? 'Mimi picks from the app’s exercise list only, and the app checks every plan against your kit and limits. It uses one AI request.' : 'Planning with Mimi needs an account; the app’s own plan works on this phone.'}</p>
        <Extras workouts={workouts} today={today} c={c} prefs={prefs} onPreset={startPreset} onLibrary={() => openSheet('exerciseLibrary')} onSetup={() => setView('health')} />
      </>
    )
  } else {
    const prog = weekProgress(plan, workouts, today)
    const over = blockOver(plan, today)
    const nextKey = nextSessionKey(plan, workouts)
    const next = plan.sessions.find((s) => s.key === nextKey) || plan.sessions[0]
    body = (
      <>
        {changes.length > 0 && (
          <div className="nudge">
            <Icon name="check" size={18} />
            <span>Checked against your kit and limits: {changes.join(' ')}</span>
          </div>
        )}
        {over ? (
          <div className="card tinted">
            <h2>Block finished</h2>
            <p className="small">{plan.weeks} weeks done. Start the next block: it carries on from the weights and reps you’ve logged.</p>
            <div className="btn-col">
              {ai && <button type="button" className="btn block" disabled={busy} onClick={() => askMimi()}>{busy ? <Spinner /> : 'Next block with Mimi'}</button>}
              <button type="button" className={`btn block${ai ? ' secondary' : ''}`} disabled={busy} onClick={makeRulesPlan}>Next block (app’s plan)</button>
            </div>
          </div>
        ) : (
          <button type="button" className="card buddy-next" onClick={() => startPlan(next.key)}>
            <span className="eyebrow">{prog.doneToday ? 'Done today · next time' : 'Next session'} · week {prog.week} of {plan.weeks}</span>
            <span className="title3 d-block">{next.name}</span>
            <span className="small muted d-block">{next.focus ? `${next.focus} · ` : ''}about {sessionMinutes(next.items)} min</span>
            <span className="row between mt-3">
              <span className="row small muted"><WeekDots done={prog.done} target={prog.target} /> {prog.done} of {prog.target} this week</span>
              <span className="repeat-go buddy-go"><Icon name="play" size={15} /> Start</span>
            </span>
          </button>
        )}
        {c.notes.map((n) => (
          <div key={n} className="nudge care"><Icon name="info" size={18} /><span>{n}</span></div>
        ))}
        {plan.review && (
          <div className="nudge">
            <Icon name="sparkles" size={18} />
            <span>{plan.review}</span>
          </div>
        )}

        <div className="list-header">{plan.title}</div>
        {plan.sessions.map((s) => (
          <SessionCard key={s.key} s={s} open={openKey === s.key} onToggle={() => setOpenKey((k) => (k === s.key ? null : s.key))} onOpen={() => startPlan(s.key)} onExercise={(id) => openSheet('exercise', { id })} />
        ))}
        {plan.summary && <p className="list-footer">{plan.summary}</p>}

        <div className="list mt-4">
          {ai && (
            <ListRow icon="sparkles" color="var(--purple)" label={busy ? 'Mimi is looking…' : 'Weekly check-in with Mimi'} sub="She reads your logged sessions and adjusts the plan" onClick={busy ? undefined : () => askMimi({ review: true })} />
          )}
          <ListRow icon="refresh" color="var(--brand)" label="New plan" sub={ai ? 'Start a fresh 4-week block' : 'Rebuild from your setup'} onClick={() => { setKept(plan); setPlan(null) }} />
        </div>
        <Extras workouts={workouts} today={today} c={c} prefs={prefs} onPreset={startPreset} onLibrary={() => openSheet('exerciseLibrary')} onSetup={() => setView('health')} />
      </>
    )
  }

  return (
    <Screen title={title} eyebrow={view === 'plan' && plan ? `Week ${Math.min(blockWeek(plan, today), plan.weeks)} of ${plan.weeks}` : 'Workout buddy'} onClose={onClose} className="buddy-screen" scrollKey={view}>
      {body}
    </Screen>
  )
}
