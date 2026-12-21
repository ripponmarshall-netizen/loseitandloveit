import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../appContext.js'
import { HOME_ACTIVITIES, activityKcal, burnRange, estimateWorkoutKcal, exerciseAllowance, formatLoad, isGuided, kmhToMph, mphToKmh, parseAmount, parseNum, workoutSummary } from '../lib/calc.js'
import { addDays, formatDayLabel, formatShortDate } from '../lib/dates.js'
import { useDay } from '../lib/useDay.js'
import { HOME_PRESETS, TREADMILL_PRESETS } from '../data/workouts.js'
import { WORKOUT_CHOICES, WORKOUT_GROUPS, WORKOUT_TYPE_BY_KEY, workoutTypeForName } from '../data/appleWorkouts.js'
import { Chevron, Icon, Segmented, Sheet, Spinner, useSheetClose } from './ui.jsx'

const r1 = (n) => Math.round(n * 10) / 10
const INTENSITY = [
  ['light', 'Light'],
  ['moderate', 'Moderate'],
  ['hard', 'Hard'],
]

const distanceText = (km, units) => (km ? (units === 'imperial' ? `${r1(kmhToMph(Number(km)))} mi` : `${r1(Number(km))} km`) : null)

// Fields a guided session carries that the edit form doesn't show: kept as they are.
const GUIDED_FIELDS = ['started_at', 'ended_at', 'active_min', 'rpe', 'plan_id', 'session_key']

export function workoutDetail(w, units) {
  if (isGuided(w)) {
    const sets = w.exercises.reduce((a, x) => a + (x.log || []).filter((l) => !l.skip).length, 0)
    return [`${Math.round(w.duration_min)} min`, `${sets} sets`, w.rpe ? `effort ${w.rpe}/10` : null].filter(Boolean).join(' · ')
  }
  if (w.kind === 'other') return [`${Math.round(w.duration_min)} min`, distanceText(w.distance_km, units)].filter(Boolean).join(' · ')
  if (w.kind === 'treadmill') {
    const speed = w.speed_kmh ? (units === 'imperial' ? `${r1(kmhToMph(w.speed_kmh))} mph` : `${r1(w.speed_kmh)} km/h`) : null
    const incline = w.incline_pct ? `${r1(w.incline_pct)}% incline` : null
    return [`${Math.round(w.duration_min)} min`, speed, incline].filter(Boolean).join(' · ')
  }
  const a = HOME_ACTIVITIES[w.activity]
  // "Bodyweight circuit · 30 min · Bodyweight circuit" said the type twice.
  const type = a && a.label.toLowerCase() !== String(w.name || '').trim().toLowerCase() ? a.label : null
  return [`${Math.round(w.duration_min)} min`, type, w.intensity].filter(Boolean).join(' · ')
}

const workoutLook = (w) =>
  isGuided(w) ? { icon: 'dumbbell', color: 'var(--brand)' }
    : w.kind === 'treadmill' ? { icon: 'run', color: 'var(--red)' }
    : w.kind === 'other' ? { icon: 'bolt', color: 'var(--green)' }
      : { icon: w.source === 'apple' ? 'flame' : 'house', color: 'var(--orange)' }

function WorkoutRow({ w, units, onEdit, showDate }) {
  const look = workoutLook(w)
  return (
    <button className="list-row has-icon" onClick={() => onEdit(w)}>
      <span className="row-icon" style={{ '--c': look.color }}>
        <Icon name={look.icon} />
      </span>
      <span className="label">
        <span className="ellipsis d-block">
          {w.name}
          {w.source === 'apple' && <> <span className="badge fitness">Fitness</span></>}
        </span>
        <span className="sub ellipsis">{showDate ? `${formatShortDate(w.log_date)} · ` : ''}{workoutDetail(w, units)}</span>
      </span>
      <span className="entry-kcal">{w.calories_burned}</span>
    </button>
  )
}

/** The day's workouts plus an Add button (in the Workouts sheet). */
function ExerciseCard({ workouts, error, onAdd, onEdit, allowance, isToday }) {
  const { units } = useApp()
  const burned = workouts.reduce((s, w) => s + (Number(w.calories_burned) || 0), 0)
  return (
    <section>
      <div className="list-header">Exercise{burned > 0 ? ` · ${burned} kcal` : ''}</div>
      <div className="list">
        {error && <div className="list-row small danger-text">{error}</div>}
        {workouts.map((w) => (
          <WorkoutRow key={w.id} w={w} units={units} onEdit={onEdit} />
        ))}
        <button className="list-row has-icon add-row" style={{ '--c': 'var(--red)' }} onClick={onAdd} aria-label="Add workout">
          <span className="row-icon" aria-hidden="true">
            <Icon name="plus" strokeWidth={2.8} />
          </span>
          <span className="label">{workouts.length ? 'Add another workout' : 'Log a workout'}</span>
        </button>
      </div>
      {burned > 0 && (
        <div className="list-footer">
          {allowance > 0
            ? `${allowance} kcal added to ${isToday ? 'today’s' : 'that day’s'} food target (Settings → Exercise calories).`
            : 'Not added to your food target: your activity level already allows for training.'}
        </div>
      )}
    </section>
  )
}

/**
 * The Workouts section: the day's sessions, Apple Fitness import and the last
 * 30 days. Opened from the Dashboard, so the Dashboard itself stays small.
 */
export function WorkoutsSheet({ date, onClose }) {
  const { store, units, profile, today, openSheet, openScreen, dataVersion, bumpData, toast } = useApp()
  const day = useDay(date)
  const [repeating, setRepeating] = useState(false)
  const [recent, setRecent] = useState(null)
  const isToday = date === today
  const workouts = day?.workouts || []
  const burned = workouts.reduce((s, w) => s + (Number(w.calories_burned) || 0), 0)
  const allowance = exerciseAllowance(burned, profile.exercise_eatback_pct)

  useEffect(() => {
    let cancelled = false
    store
      .listWorkouts(addDays(today, -29), today)
      .then((w) => !cancelled && setRecent(w))
      .catch(() => !cancelled && setRecent([]))
    return () => {
      cancelled = true
    }
  }, [store, today, dataVersion])

  const others = (recent || []).filter((w) => w.log_date !== date).sort((a, b) => (a.log_date < b.log_date ? 1 : a.log_date > b.log_date ? -1 : 0))
  const month = workoutSummary(recent || [])
  const edit = (w) => openSheet('workout', { date: w.log_date, workout: w })
  // The most recent session up to this day, to log again in one tap.
  const last = [...(recent || []), ...workouts]
    .filter((w) => w.log_date <= date)
    .sort((a, b) => (a.log_date !== b.log_date ? (a.log_date < b.log_date ? 1 : -1) : String(b.created_at || '').localeCompare(String(a.created_at || ''))))[0]

  async function repeat() {
    if (!last || repeating) return
    setRepeating(true)
    try {
      const added = await store.repeatWorkout(last.id, date)
      bumpData()
      toast(`${added.name} logged again`, 'info', {
        label: 'Undo',
        run: async () => {
          try {
            await store.deleteWorkout(added.id)
            bumpData()
          } catch (e) {
            toast(e.message, 'error')
          }
        },
      })
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setRepeating(false)
    }
  }

  return (
    <Sheet title={`Workouts${isToday ? '' : ` · ${formatDayLabel(date, today)}`}`} onClose={onClose}>
      <button type="button" className="repeat-card buddy-card mb-4" onClick={() => openScreen('buddy')}>
        <span className="repeat-icon" aria-hidden="true"><Icon name="dumbbell" strokeWidth={2.4} /></span>
        <span className="grow">
          <span className="eyebrow">Workout buddy</span>
          <span className="repeat-title ellipsis">{profile.training_prefs ? 'Your plan and next session' : 'Get a plan made for you'}</span>
          <span className="repeat-sub ellipsis">Moving demos, a timer for every set, burn from what you did</span>
        </span>
        <span className="repeat-go">Open</span>
      </button>
      <ExerciseCard workouts={workouts} error={day?.workoutError} allowance={allowance} isToday={isToday} onAdd={() => openSheet('workout', { date })} onEdit={edit} />

      {last && (
        <button type="button" className="repeat-card" disabled={repeating} onClick={repeat} style={{ '--c': workoutLook(last).color }}>
          <span className="repeat-icon" aria-hidden="true"><Icon name="refresh" strokeWidth={2.4} /></span>
          <span className="grow">
            <span className="eyebrow">Repeat last</span>
            <span className="repeat-title ellipsis">{last.name}</span>
            <span className="repeat-sub ellipsis">
              {Math.round(last.duration_min)} min · {last.calories_burned} kcal · {last.log_date === date ? 'earlier today' : formatShortDate(last.log_date)}
            </span>
          </span>
          <span className="repeat-go">Log</span>
        </button>
      )}

      <div className="list mt-4">
        <button className="list-row has-icon" onClick={() => openSheet('workout', { date, preset: { kind: 'other' } })}>
          <span className="row-icon" style={{ '--c': 'var(--indigo)' }} aria-hidden="true">
            <Icon name="grid" strokeWidth={2.2} />
          </span>
          <span className="label">
            Browse {WORKOUT_CHOICES.length} workout types
            <span className="sub">Cycling, swimming, dance, cricket, tennis…</span>
          </span>
          <Chevron />
        </button>
        <button className="list-row has-icon" onClick={() => openSheet('appleImport')}>
          <span className="row-icon fitness-icon" aria-hidden="true">
            <Icon name="heart" strokeWidth={2.4} />
          </span>
          <span className="label">
            Import from Apple Fitness
            <span className="sub">Search your Health export and pick workouts</span>
          </span>
          <Chevron />
        </button>
      </div>

      <div className="list-header">
        Last 30 days{month.sessions ? <span className="no-caps"> · {month.sessions} sessions · {month.minutes} min · {month.kcal.toLocaleString('en-GB')} kcal</span> : ''}
      </div>
      {recent === null ? (
        <div className="loading-block"><Spinner /></div>
      ) : others.length ? (
        <div className="list">
          {others.slice(0, 40).map((w) => (
            <WorkoutRow key={w.id} w={w} units={units} onEdit={edit} showDate />
          ))}
        </div>
      ) : (
        <p className="list-footer">Nothing else in the last 30 days yet.</p>
      )}
    </Sheet>
  )
}

/** A guided session's sets, as logged (edit the name, notes or calories; the sets stay as done). */
function GuidedSets({ workout, units }) {
  return (
    <>
      <div className="grid2 mb-4">
        <div className="mini-stat"><span className="l">Total</span><span className="v num">{Math.round(workout.duration_min)} min</span></div>
        <div className="mini-stat"><span className="l">Working</span><span className="v num">{workout.active_min != null ? `${Math.round(workout.active_min)} min` : '—'}</span></div>
      </div>
      <div className="list mb-4">
        {workout.exercises.map((x, i) => {
          const sets = (x.log || []).filter((l) => !l.skip).map((l) => (l.reps != null ? `${l.reps}${l.kg ? ` @ ${formatLoad(l.kg, units)}` : ''}` : `${Math.round(l.sec)} s`))
          return (
            <div key={i} className="list-row">
              <span className="label">
                <span className="ellipsis d-block">{x.name}</span>
                <span className="sub">{sets.join(' · ') || 'Skipped'}</span>
              </span>
            </div>
          )
        })}
      </div>
    </>
  )
}

/**
 * Every workout type Apple's Workout app offers, searchable and grouped, with
 * a rough burn for 30 minutes at your weight.
 */
function WorkoutPicker({ onPick, weightKg }) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('all')
  const query = q.toLowerCase().trim()
  const shown = WORKOUT_CHOICES.filter((c) => (group === 'all' || c.type.group === group) && (!query || `${c.name} ${WORKOUT_GROUPS[c.type.group].label}`.toLowerCase().includes(query)))
  const groups = Object.keys(WORKOUT_GROUPS).filter((g) => shown.some((c) => c.type.group === g))
  return (
    <div className="workout-picker">
      <div className="search-field mb-3">
        <Icon name="search" />
        <input className="input" type="search" placeholder={`Search ${WORKOUT_CHOICES.length} workouts`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search workout types" />
      </div>
      <div className="chips mb-1">
        <button type="button" className={`chip${group === 'all' ? ' tinted' : ''}`} onClick={() => setGroup('all')}>All</button>
        {Object.entries(WORKOUT_GROUPS).map(([g, info]) => (
          <button key={g} type="button" className={`chip${group === g ? ' tinted' : ''}`} style={{ '--c': info.color }} onClick={() => setGroup(group === g ? 'all' : g)}>
            {info.label}
          </button>
        ))}
      </div>
      {groups.map((g) => (
        <div key={g}>
          <div className="list-header">{WORKOUT_GROUPS[g].label}</div>
          <div className="list">
            {shown.filter((c) => c.type.group === g).map((c) => (
              <button key={c.id} type="button" className="list-row has-icon" onClick={() => onPick(c)}>
                <span className="row-icon" style={{ '--c': WORKOUT_GROUPS[g].color }}>
                  <Icon name={WORKOUT_GROUPS[g].icon} strokeWidth={2.2} />
                </span>
                <span className="label">{c.name}</span>
                {weightKg ? <span className="value small num">≈ {activityKcal({ weightKg, minutes: 30, met: c.type.met })} kcal</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}
      {groups.length > 0 && weightKg ? <p className="list-footer">Burn shown for 30 minutes at a moderate effort, for your weight.</p> : null}
      {!groups.length && <p className="list-footer">No workout called “{q}”. Pick Other workout and name it yourself.</p>}
    </div>
  )
}

function emptyForm(kind) {
  return {
    kind,
    name: '',
    duration_min: kind === 'home' ? '20' : '30',
    type: null, // kind 'other': the chosen entry in WORKOUT_TYPES
    speed: '',
    incline_pct: '0',
    mode: 'walk',
    modeTouched: false,
    activity: 'bodyweight',
    intensity: 'moderate',
    exercises: [],
    manualKcal: '',
    notes: '',
  }
}

function fromWorkout(w, units) {
  return {
    ...emptyForm(w.kind),
    name: w.name,
    duration_min: String(Number(w.duration_min)),
    speed: w.speed_kmh ? String(r1(units === 'imperial' ? kmhToMph(Number(w.speed_kmh)) : Number(w.speed_kmh))) : '',
    incline_pct: w.incline_pct != null ? String(Number(w.incline_pct)) : '0',
    mode: w.mode || 'walk',
    modeTouched: true,
    activity: w.activity || 'bodyweight',
    intensity: w.intensity || 'moderate',
    exercises: (w.exercises || []).map((x) => ({ name: x.name, sets: x.sets ?? '', reps: x.reps ?? '' })),
    manualKcal: w.calories_source === 'manual' || w.calories_source === 'device' ? String(w.calories_burned) : '',
    distance_km: w.distance_km,
    type: w.kind === 'other' ? workoutTypeForName(w.name) : null,
    notes: w.notes || '',
  }
}

/** Add or edit a workout. */
function fromPreset(p = {}) {
  const f = emptyForm(p.kind === 'home' || p.kind === 'other' ? p.kind : 'treadmill')
  if (p.typeKey && WORKOUT_TYPE_BY_KEY[p.typeKey]) Object.assign(f, { type: WORKOUT_TYPE_BY_KEY[p.typeKey], choice: p.name || null })
  if (p.duration_min) f.duration_min = String(p.duration_min)
  if (p.mode) Object.assign(f, { mode: p.mode, modeTouched: true })
  if (p.activity) f.activity = p.activity
  return f
}

export function WorkoutSheet({ date, workout, preset, onClose }) {
  const { store, units, currentWeightKg, profile, bumpData, toast, today, openSheet } = useApp()
  const [f, setF] = useState(() => (workout ? fromWorkout(workout, units) : fromPreset(preset)))
  const [busy, setBusy] = useState(false)
  const [sheetRef, dismiss] = useSheetClose(onClose)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e?.target ? e.target.value : e }))
  const imperial = units === 'imperial'
  const weightKg = currentWeightKg || Number(profile.start_weight_kg)

  const speedKmh = f.speed ? (imperial ? mphToKmh(parseAmount(f.speed)) : parseAmount(f.speed)) : 0
  const minutes = parseAmount(f.duration_min)
  const guided = !!workout && isGuided(workout)
  // The exercise list (for each move's MET) loads with the workout buddy; fetch it only when needed.
  const [mets, setMets] = useState(null)
  useEffect(() => {
    if (!guided) return
    let off = false
    import('../data/exercises.js').then((m) => !off && setMets(m.EXERCISE_BY_ID))
    return () => {
      off = true
    }
  }, [guided])

  const record = useMemo(() => {
    const base = {
      kind: f.kind,
      log_date: date,
      duration_min: minutes,
      notes: f.notes.trim() || null,
      ...(workout ? Object.fromEntries(GUIDED_FIELDS.map((k) => [k, workout[k] ?? null])) : {}),
    }
    const w = guided
      ? { ...base, name: f.name.trim() || workout.name, activity: workout.activity, intensity: workout.intensity, exercises: workout.exercises }
      : f.kind === 'other'
        ? {
            ...base,
            name: f.name.trim() || f.choice || workout?.name || f.type?.label || 'Workout',
            activity: f.type?.fallback || f.activity,
            intensity: f.intensity,
            distance_km: f.distance_km ?? null,
            met: f.type?.met,
          }
        : f.kind === 'treadmill'
        ? {
            ...base,
            name: f.name.trim() || (f.mode === 'run' ? 'Treadmill run' : 'Treadmill walk'),
            speed_kmh: speedKmh ? r1(speedKmh) : null,
            incline_pct: parseNum(f.incline_pct) || 0,
            mode: f.mode,
            distance_km: speedKmh && minutes ? Math.round(((speedKmh * minutes) / 60) * 100) / 100 : null,
          }
        : {
            ...base,
            name: f.name.trim() || HOME_ACTIVITIES[f.activity].label,
            activity: f.activity,
            intensity: f.intensity,
            exercises: f.exercises,
          }
    // A guided session's own estimate until its exercises' METs have loaded.
    const estimate = guided && !mets ? Number(workout.calories_burned) || 0 : estimateWorkoutKcal(w, weightKg, mets ? (id) => mets[id]?.met ?? 4 : null)
    const manual = f.manualKcal !== '' && !Number.isNaN(parseNum(f.manualKcal))
    // Apple's own figure stays marked as from the watch until it's changed.
    const fromDevice = workout?.calories_source === 'device' && manual && Math.round(parseNum(f.manualKcal)) === Number(workout.calories_burned)
    return {
      ...w,
      source: workout?.source ?? null,
      calories_burned: manual ? Math.round(parseNum(f.manualKcal)) : estimate,
      calories_source: fromDevice ? 'device' : manual ? 'manual' : 'estimate',
      estimate,
    }
  }, [f, date, minutes, speedKmh, weightKg, workout, guided, mets])

  function onSpeed(e) {
    const v = e.target.value
    setF((s) => {
      const kmh = v ? (imperial ? mphToKmh(parseAmount(v)) : parseAmount(v)) : 0
      return { ...s, speed: v, mode: s.modeTouched ? s.mode : kmh >= 8 ? 'run' : 'walk' }
    })
  }

  function applyTreadmillPreset(p) {
    setF((s) => ({
      ...s,
      name: p.name,
      duration_min: String(p.duration_min),
      speed: String(r1(imperial ? kmhToMph(p.speed_kmh) : p.speed_kmh)),
      incline_pct: String(p.incline_pct),
      mode: p.mode,
      modeTouched: true,
      manualKcal: '',
    }))
  }

  function applyHomePreset(p) {
    setF((s) => ({
      ...s,
      name: p.name,
      activity: p.activity,
      intensity: p.intensity,
      duration_min: String(p.duration_min),
      exercises: p.exercises.map((x) => ({ ...x })),
      manualKcal: '',
    }))
  }

  const setExercise = (i, k, v) =>
    setF((s) => ({ ...s, exercises: s.exercises.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }))

  async function run(fn, msg, action) {
    setBusy(true)
    try {
      await fn()
      bumpData()
      toast(msg, 'info', action)
      dismiss()
    } catch (e) {
      toast(e.message, 'error')
      setBusy(false)
    }
  }

  const { estimate, ...toSave } = record
  // Mirror the table's check constraints so a bad value gets a clear message, not a database error.
  const incline = parseNum(f.incline_pct) || 0
  const problem =
    minutes > 600 ? 'Keep it under 600 minutes.'
      : f.kind === 'treadmill' && speedKmh > 25 ? `Speed looks too high (max ${imperial ? '15.5 mph' : '25 km/h'}).`
        : f.kind === 'treadmill' && (incline < -5 || incline > 40) ? 'Incline should be between −5% and 40%.'
          : f.kind === 'treadmill' && record.distance_km > 100 ? 'Distance looks too long (max 100 km).'
            : f.manualKcal !== '' && (Number.isNaN(parseNum(f.manualKcal)) || parseNum(f.manualKcal) < 0 || parseNum(f.manualKcal) > 5000) ? 'Your own number should be 0–5000 kcal.'
              : null
  const needsSpeed = f.kind === 'treadmill' && !(speedKmh > 0)
  const picking = f.kind === 'other' && !f.type && !workout
  const valid = !problem && minutes > 0 && !needsSpeed && !picking
  const undoDelete = workout && {
    label: 'Undo',
    run: async () => {
      try {
        // Back with its own id (a later Apple import still knows it) and in its old place.
        await store.restoreWorkout(workout)
        bumpData()
      } catch (e) {
        toast(e.message, 'error')
      }
    },
  }

  return (
    <Sheet ref={sheetRef} title={`${workout ? 'Edit' : 'Log'} workout · ${formatDayLabel(date, today)}`} onClose={onClose}>
      {!workout && (
        <div className="mb-3">
          <Segmented
            value={f.kind}
            onChange={(k) => setF((s) => ({ ...emptyForm(k), notes: s.notes }))}
            options={[
              ['treadmill', 'Treadmill'],
              ['home', 'Home'],
              ['other', `All ${WORKOUT_CHOICES.length}`],
            ]}
          />
        </div>
      )}

      {!workout && (
        <button type="button" className="link small fitness-link" onClick={() => openSheet('appleImport')}>
          <Icon name="heart" size={15} strokeWidth={2.4} /> Import from Apple Fitness instead
        </button>
      )}

      {picking ? (
        <WorkoutPicker
          weightKg={weightKg}
          onPick={(c) => setF((st) => ({ ...st, type: c.type, choice: c.name, name: '', manualKcal: '' }))}
        />
      ) : (
        <>
      {f.kind !== 'other' && !guided && <div className="chips mb-3">
        {(f.kind === 'treadmill' ? TREADMILL_PRESETS : HOME_PRESETS).map((p) => (
          <button key={p.name} type="button" className="chip tinted" style={{ '--c': f.kind === 'treadmill' ? 'var(--red)' : 'var(--orange)' }} onClick={() => (f.kind === 'treadmill' ? applyTreadmillPreset(p) : applyHomePreset(p))}>
            {p.name}
          </button>
        ))}
      </div>}

      {f.kind === 'other' && !workout && f.type && (
        <div className="list mb-4">
          <button type="button" className="list-row has-icon" onClick={() => setF((st) => ({ ...st, type: null, choice: null }))}>
            <span className="row-icon" style={{ '--c': WORKOUT_GROUPS[f.type.group].color }}>
              <Icon name={WORKOUT_GROUPS[f.type.group].icon} strokeWidth={2.2} />
            </span>
            <span className="label">
              {f.choice || f.type.label}
              <span className="sub">{WORKOUT_GROUPS[f.type.group].label}</span>
            </span>
            <span className="value action">Change</span>
          </button>
        </div>
      )}

      <label className="field">
        <span>Name (optional)</span>
        <input className="input" value={f.name} onChange={set('name')} placeholder={f.kind === 'treadmill' ? 'Treadmill walk' : f.kind === 'other' ? f.choice || f.type?.label || 'Workout' : 'Home workout'} />
      </label>

      {guided ? (
        <GuidedSets workout={workout} units={units} />
      ) : f.kind === 'other' ? (
        <>
          <div className="grid2">
            <label className="field">
              <span>Minutes</span>
              <input className="input" inputMode="decimal" value={f.duration_min} onChange={set('duration_min')} />
            </label>
            {f.distance_km ? (
              <div className="field">
                <span>Distance</span>
                <div className="input readonly num">{distanceText(f.distance_km, units)}</div>
              </div>
            ) : (
              <label className="field">
                <span>Effort</span>
                <select className="input" value={f.intensity} onChange={set('intensity')}>
                  {INTENSITY.map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      ) : f.kind === 'treadmill' ? (
        <>
          <div className="grid3">
            <label className="field">
              <span>Minutes</span>
              <input className="input" inputMode="decimal" value={f.duration_min} onChange={set('duration_min')} />
            </label>
            <label className="field">
              <span>Speed ({imperial ? 'mph' : 'km/h'})</span>
              <input className="input" inputMode="decimal" value={f.speed} onChange={onSpeed} placeholder={imperial ? '3.5' : '5.6'} />
            </label>
            <label className="field">
              <span>Incline %</span>
              <input className="input" inputMode="decimal" value={f.incline_pct} onChange={set('incline_pct')} />
            </label>
          </div>
          <div className="field">
            <span>Walking or running?</span>
            <Segmented
              value={f.mode}
              onChange={(m) => setF((s) => ({ ...s, mode: m, modeTouched: true }))}
              options={[
                ['walk', 'Walk'],
                ['run', 'Run / jog'],
              ]}
            />
          </div>
          {record.distance_km ? (
            <p className="small muted">
              Distance ≈ {imperial ? `${r1(kmhToMph(record.distance_km))} miles` : `${r1(record.distance_km)} km`}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <label className="field">
            <span>Type</span>
            <select className="input" value={f.activity} onChange={set('activity')}>
              {Object.entries(HOME_ACTIVITIES).map(([k, a]) => (
                <option key={k} value={k}>
                  {a.label}: {a.hint}
                </option>
              ))}
            </select>
          </label>
          <div className="grid2">
            <label className="field">
              <span>Minutes</span>
              <input className="input" inputMode="decimal" value={f.duration_min} onChange={set('duration_min')} />
            </label>
            <label className="field">
              <span>Effort</span>
              <select className="input" value={f.intensity} onChange={set('intensity')}>
                {INTENSITY.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
          </div>
          <span className="field-label">Exercises (optional)</span>
          {f.exercises.map((x, i) => (
            <div key={i} className="row exercise-row">
              <input className="input grow" placeholder="Exercise" value={x.name} onChange={(e) => setExercise(i, 'name', e.target.value)} aria-label="Exercise name" />
              <input className="input narrow" inputMode="numeric" placeholder="sets" value={x.sets} onChange={(e) => setExercise(i, 'sets', e.target.value)} aria-label="Sets" />
              <input className="input medium" placeholder="reps" value={x.reps} onChange={(e) => setExercise(i, 'reps', e.target.value)} aria-label="Reps" />
              <button type="button" className="icon-btn" aria-label="Remove exercise" onClick={() => setF((s) => ({ ...s, exercises: s.exercises.filter((_, j) => j !== i) }))}>
                <Icon name="close" size={18} />
              </button>
            </div>
          ))}
          <button type="button" className="link small mt-1 mb-4" onClick={() => setF((s) => ({ ...s, exercises: [...s.exercises, { name: '', sets: '', reps: '' }] }))}>
            + Add exercise
          </button>
        </>
      )}

      <div className="card tinted workout-estimate" style={{ '--c': 'var(--red)' }}>
        <div className="row between">
          <span className="small">Estimated burn</span>
          {needsSpeed ? (
            <span className="small muted">Enter a speed</span>
          ) : (
            <strong className="figure-sm num">{guided ? `${estimate} kcal (${burnRange(estimate).low}–${burnRange(estimate).high})` : `${estimate} kcal`}</strong>
          )}
        </div>
        <label className="field">
          <span>Use your own number instead (optional)</span>
          <input className="input" inputMode="numeric" placeholder={f.kind === 'treadmill' ? 'e.g. from the treadmill screen' : 'e.g. from your watch'} value={f.manualKcal} onChange={set('manualKcal')} />
        </label>
        <p className="tiny muted mt-2">
          {record.calories_source === 'device'
            ? 'Using Apple’s active energy for this workout: calories above resting, as the app counts them.'
            : guided
              ? 'Net calories above resting, from each timed set and rest, how hard it felt and your weight. Real burn varies about a quarter either way.'
              : f.kind === 'treadmill'
              ? 'Net calories above resting, from the ACSM treadmill equations and your weight. Treadmill screens usually show gross calories and read higher.'
              : 'Net calories above resting, from published MET values for this activity, your effort and your weight.'}
        </p>
      </div>

      <label className="field">
        <span>Notes (optional)</span>
        <input className="input" value={f.notes} onChange={set('notes')} placeholder="How did it feel?" />
      </label>

      {problem && (
        <p className="small danger-text" role="alert">{problem}</p>
      )}
      <div className="btn-col">
        <button
          className="btn block"
          disabled={busy || !valid}
          onClick={() => run(() => (workout ? store.updateWorkout(workout.id, toSave) : store.addWorkout(toSave)), workout ? 'Workout updated' : `Logged · ${toSave.calories_burned} kcal`)}
        >
          {workout ? 'Save' : 'Log workout'}
        </button>
        {workout && (
          <button className="btn destructive block" disabled={busy} onClick={() => run(() => store.deleteWorkout(workout.id), 'Workout deleted', undoDelete)}>
            Delete
          </button>
        )}
      </div>
        </>
      )}
    </Sheet>
  )
}
