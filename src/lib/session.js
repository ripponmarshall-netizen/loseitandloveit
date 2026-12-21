// The live workout: a list of sets in, a timed log out.
//
// Pure, and every action takes the time (ms) as an argument. Nothing counts
// with timers: durations come from timestamps, so the phone can lock, the app
// can be frozen in the background or killed and reopened hours later, and the
// session still adds up. The screen saves the state after every action
// (sessionDraft.js) and calls tick() whenever it wakes.
//
// status: 'ready' (waiting to start a set) -> 'work' -> 'rest' -> 'ready' … -> 'done'
// Each finished set's log keeps its seconds of work and the rest after it.

import { EXERCISE_BY_ID } from '../data/exercises.js'
import { guidedSets, rpeIntensity, sessionKcal } from './calc.js'

const r1 = (n) => Math.round(n * 10) / 10
const secsBetween = (a, b) => Math.max(0, (b - a) / 1000)

/**
 * One step per set. items: [{ ex, sets, reps: [lo, hi] | null, secs, rest,
 * kg, phase, note }]. A circuit goes round the moves set by set.
 */
export function buildSteps(items, { circuit = false } = {}) {
  const out = []
  const one = (it, idx, k) => {
    const info = EXERCISE_BY_ID[it.ex]
    const timed = it.secs > 0 || (!it.reps && info?.mode === 'time')
    out.push({
      ex: it.ex,
      item: idx,
      set: k + 1,
      of: it.sets,
      reps: timed ? null : it.reps || info?.reps || [10, 12],
      secs: timed ? it.secs || info?.secs || 30 : null,
      each: !!info?.each,
      rest: Math.max(0, Math.round(it.rest ?? 60)),
      kg: it.kg > 0 ? it.kg : null,
      phase: it.phase || 'main',
      note: it.note || null,
    })
  }
  const list = items.filter((it) => EXERCISE_BY_ID[it.ex] && it.sets > 0)
  if (circuit) {
    const rounds = Math.max(...list.map((it) => it.sets), 0)
    for (let k = 0; k < rounds; k++) list.forEach((it) => k < it.sets && one(it, items.indexOf(it), k))
  } else list.forEach((it) => Array.from({ length: it.sets }, (_, k) => one(it, items.indexOf(it), k)))
  return out
}

/** Seconds a timed step lasts (both sides when it's done each side). */
export const stepSecs = (step) => (step?.secs ? step.secs * (step.each ? 2 : 1) : 0)

export function startSession({ id, title, date, planId = null, sessionKey = null, items, circuit = false, now }) {
  return {
    v: 1,
    id,
    title,
    date,
    planId,
    sessionKey,
    circuit,
    items: items.map((it) => ({ ...it })),
    steps: buildSteps(items, { circuit }),
    i: 0,
    status: 'ready',
    createdAt: now,
    startedAt: null,
    endedAt: null,
    at: now,
    restUntil: null,
    pausedAt: null,
    pausedMs: 0,
    half: false,
    log: [],
  }
}

export const currentStep = (s) => s.steps[s.i] || null
export const nextStep = (s) => s.steps[s.i + 1] || null
export const isDone = (s) => s.status === 'done'

// Same slot in the plan and still the same exercise: after a swap, the old
// move's reps and weight say nothing about the new one.
const sameMove = (a, b) => a.item === b.item && a.ex === b.ex

/** Reps to suggest for a set: what the last set of this move managed, else the top of the range. */
export function suggestedReps(s, i = s.i) {
  const step = s.steps[i]
  if (!step || !step.reps) return null
  for (let k = i - 1; k >= 0; k--) {
    if (sameMove(s.steps[k], step) && s.log[k] && !s.log[k].skip && s.log[k].reps != null) return s.log[k].reps
  }
  return step.reps[1]
}

/** Weight to suggest: the last weight used on this move this session, else the plan's. */
export function suggestedKg(s, i = s.i) {
  const step = s.steps[i]
  if (!step) return null
  for (let k = i - 1; k >= 0; k--) {
    if (sameMove(s.steps[k], step) && s.log[k]?.kg > 0) return s.log[k].kg
  }
  return step.kg
}

// The set whose rest is still running (finished, next one not started yet).
const openIndex = (s) => s.log.findIndex((l) => l?.open)

function closeRest(s, now, { zero = false } = {}) {
  const k = openIndex(s)
  if (k < 0) return s
  const log = s.log.slice()
  log[k] = { ...log[k], open: false, rest: zero ? 0 : r1(secsBetween(log[k].doneAt, now)) }
  return { ...s, log }
}

// After a set (done or skipped): rest, the next set, or the end.
function advance(s, now, rest, { auto = true } = {}) {
  const i = s.i + 1
  if (i >= s.steps.length) return finishSession({ ...s, i, status: 'ready' }, now)
  if (rest > 0) return { ...s, i, status: 'rest', restUntil: now + rest * 1000, at: now, half: false }
  // No rest before a timed move (a circuit's next station): straight into it.
  if (auto && s.steps[i].secs) return { ...closeRest({ ...s, i }, now), status: 'work', at: now, restUntil: null, half: false }
  return { ...s, i, status: 'ready', at: now, restUntil: null, half: false }
}

/** Start the current set (from ready, or cutting the rest short). */
export function beginSet(s, now) {
  if (s.pausedAt || (s.status !== 'ready' && s.status !== 'rest')) return s
  const t = closeRest(s, now)
  return { ...t, status: 'work', at: now, restUntil: null, startedAt: t.startedAt ?? now, half: false }
}

/** Finish the set being done. reps and kg default to the suggestions. */
export function completeSet(s, now, { reps, kg } = {}) {
  if (s.status !== 'work') return s
  const step = s.steps[s.i]
  const sec = Math.min(3600, secsBetween(s.at, now))
  const log = s.log.slice()
  log[s.i] = {
    reps: step.reps ? clampReps(reps ?? suggestedReps(s)) : null,
    kg: cleanKg(kg ?? suggestedKg(s)),
    sec: r1(sec),
    rest: 0,
    doneAt: now,
    open: true,
  }
  return advance({ ...s, log }, now, step.rest)
}

/** Skip the current set (or the one about to start). */
export function skipSet(s, now) {
  if (s.status === 'done') return s
  let t = s.status === 'work' ? s : closeRest(s, now)
  const log = t.log.slice()
  log[t.i] = { skip: true, reps: null, kg: null, sec: 0, rest: 0, doneAt: now, open: false }
  t = { ...t, log }
  // Skipping isn't resting: on to the next one, which starts when they're ready.
  return advance(t, now, 0, { auto: false })
}

/** Skip every remaining set of the current move. */
export function skipExercise(s, now) {
  const item = s.steps[s.i]?.item
  let t = s
  while (t.status !== 'done' && t.steps[t.i]?.item === item) t = skipSet(t, now)
  return t
}

export function adjustRest(s, deltaSec, now) {
  if (s.status !== 'rest' || s.pausedAt) return s
  return { ...s, restUntil: Math.max(now, s.restUntil + deltaSec * 1000) }
}

/** Correct a logged set (during the rest, or before finishing). */
export function editSet(s, index, patch) {
  const l = s.log[index]
  if (!l || l.skip) return s
  const log = s.log.slice()
  log[index] = {
    ...l,
    ...('reps' in patch ? { reps: clampReps(patch.reps) } : {}),
    ...('kg' in patch ? { kg: cleanKg(patch.kg) } : {}),
  }
  return { ...s, log }
}

/** Swap the current move (and its remaining sets) for another. */
export function swapExercise(s, exId) {
  const info = EXERCISE_BY_ID[exId]
  const cur = s.steps[s.i]
  if (!info || !cur) return s
  const timed = info.mode === 'time'
  const steps = s.steps.map((st, k) =>
    k >= s.i && st.item === cur.item
      ? { ...st, ex: exId, reps: timed ? null : info.reps, secs: timed ? info.secs : null, each: !!info.each, kg: null }
      : st,
  )
  const items = s.items.map((it, k) => (k === cur.item ? { ...it, ex: exId, kg: null } : it))
  return { ...s, steps, items }
}

/** One more set of the move just done (or being done), after its other sets. */
export function addSet(s) {
  if (s.status === 'done') return s
  const k = s.status === 'work' ? s.i : Math.max(0, s.i - 1)
  const base = s.steps[k]
  if (!base) return s
  let last = -1
  s.steps.forEach((st, idx) => {
    if (st.item === base.item) last = idx
  })
  // Never before the set being done: an extra set is always still to come.
  const at = Math.max(last + 1, s.status === 'work' ? s.i + 1 : s.i)
  const steps = [...s.steps.slice(0, at), { ...base }, ...s.steps.slice(at)]
  const of = steps.filter((st) => st.item === base.item).length
  let n = 0
  return { ...s, steps: steps.map((st) => (st.item === base.item ? { ...st, set: ++n, of } : st)) }
}

export function pause(s, now) {
  if (s.pausedAt || s.status === 'done') return s
  return { ...s, pausedAt: now }
}

/** Carry on: the clocks move on by however long it was paused. */
export function resume(s, now) {
  if (!s.pausedAt) return s
  const d = Math.max(0, now - s.pausedAt)
  const k = openIndex(s)
  const log = s.log.slice()
  if (k >= 0) log[k] = { ...log[k], doneAt: log[k].doneAt + d }
  return {
    ...s,
    log,
    pausedAt: null,
    pausedMs: s.pausedMs + (s.startedAt ? d : 0),
    at: s.at + d,
    restUntil: s.restUntil ? s.restUntil + d : null,
  }
}

/**
 * Catch up with the clock. Returns { state, events }: 'rest_over' when a rest
 * ends, 'set_done' when a timed set runs out, 'switch' halfway through a
 * timed each-side set.
 */
export function tick(s, now) {
  let state = s
  const events = []
  for (let guard = 0; guard < 20 && !state.pausedAt; guard++) {
    const step = state.steps[state.i]
    if (state.status === 'rest' && now >= state.restUntil) {
      state = { ...state, status: 'ready', at: state.restUntil, restUntil: null }
      events.push('rest_over')
    } else if (state.status === 'work' && step?.secs) {
      const end = state.at + stepSecs(step) * 1000
      if (step.each && !state.half && now >= state.at + step.secs * 1000 && now < end) {
        state = { ...state, half: true }
        events.push('switch')
      } else if (now >= end) {
        state = completeSet(state, end)
        events.push('set_done')
      } else break
    } else break
  }
  return { state, events }
}

/** End the session. A set in progress counts as done. */
export function finishSession(s, now) {
  if (s.status === 'done') return s
  let t = s
  if (t.pausedAt) t = resume(t, t.pausedAt) // the time paused doesn't count
  const end = s.pausedAt ?? now
  if (t.status === 'work') {
    const step = t.steps[t.i]
    const stop = step.secs ? Math.min(end, t.at + stepSecs(step) * 1000) : end
    const log = t.log.slice()
    log[t.i] = { reps: step.reps ? clampReps(suggestedReps(t)) : null, kg: cleanKg(suggestedKg(t)), sec: r1(secsBetween(t.at, stop)), rest: 0, doneAt: stop, open: false }
    t = { ...t, log }
  }
  // The wait after the last set isn't part of the workout.
  t = closeRest(t, end, { zero: true })
  return { ...t, status: 'done', endedAt: end, restUntil: null }
}

const clampReps = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(200, Math.round(Number(v)))))
const cleanKg = (v) => (v == null || v === '' || !(Number(v) > 0) ? null : Math.min(500, Math.round(Number(v) * 100) / 100))

// ---------------------------------------------------------------- results

const repsText = (logs, step) => {
  const done = logs.filter((l) => !l.skip)
  if (!done.length) return ''
  if (step?.secs) return `${Math.round(done[0].sec / (step.each ? 2 : 1))}s`
  const reps = done.map((l) => l.reps).filter((r) => r != null)
  if (!reps.length) return ''
  const lo = Math.min(...reps)
  const hi = Math.max(...reps)
  return lo === hi ? String(lo) : `${lo}–${hi}`
}

/** What was done: per move, in plan order, plus totals. */
export function summarise(s) {
  const byItem = new Map()
  s.steps.forEach((st, k) => {
    const l = s.log[k]
    if (!l) return
    // Swapped part-way through: the sets before and after belong to different moves.
    const key = `${st.item}|${st.ex}`
    if (!byItem.has(key)) byItem.set(key, { step: st, logs: [] })
    byItem.get(key).logs.push(l)
  })
  const exercises = [...byItem.values()].map(({ step, logs }) => ({
    ex: step.ex,
    name: EXERCISE_BY_ID[step.ex]?.name || step.ex,
    sets: logs.filter((l) => !l.skip).length,
    reps: repsText(logs, step),
    log: logs.map((l) => (l.skip ? { skip: true } : { reps: l.reps, kg: l.kg, sec: l.sec, rest: l.rest })),
  }))
  const done = s.log.filter((l) => l && !l.skip)
  const activeSec = done.reduce((a, l) => a + l.sec, 0)
  const restSec = done.reduce((a, l) => a + l.rest, 0)
  const durationSec = s.startedAt && s.endedAt ? Math.max(0, (s.endedAt - s.startedAt - s.pausedMs) / 1000) : activeSec + restSec
  return {
    exercises: exercises.filter((x) => x.log.length),
    setsDone: done.length,
    setsSkipped: s.log.filter((l) => l?.skip).length,
    setsPlanned: s.steps.length,
    activeMin: r1(activeSec / 60),
    restMin: r1(restSec / 60),
    durationMin: r1(durationSec / 60),
  }
}

const metOf = (id) => EXERCISE_BY_ID[id]?.met ?? 4

// The workouts table's activity for a session: weights if any weight was
// used, mobility if it was all stretching, HIIT if mostly cardio.
function activityOf(exercises) {
  const info = exercises.map((x) => EXERCISE_BY_ID[x.ex]).filter(Boolean)
  if (!info.length) return 'bodyweight'
  if (info.some((x) => x.load)) return 'weights'
  if (info.every((x) => x.role === 'warmup' || x.role === 'cooldown')) return 'mobility'
  if (info.filter((x) => x.role === 'cardio').length * 2 > info.length) return 'hiit'
  return 'bodyweight'
}

/** The row to save in the workouts table, with the burn worked out from the timed sets. */
export function toWorkout(s, { weightKg, rpe = null, notes = null } = {}) {
  const sum = summarise(s)
  const w = {
    kind: 'home',
    log_date: s.date,
    name: s.title,
    duration_min: Math.max(1, sum.durationMin),
    activity: activityOf(sum.exercises),
    intensity: rpeIntensity(rpe),
    exercises: sum.exercises,
    started_at: s.startedAt ? new Date(s.startedAt).toISOString() : null,
    ended_at: s.endedAt ? new Date(s.endedAt).toISOString() : null,
    active_min: sum.activeMin,
    rpe: rpe || null,
    plan_id: s.planId,
    session_key: s.sessionKey,
    notes,
    calories_source: 'estimate',
  }
  const burn = sessionKcal({ weightKg, sets: guidedSets(w, metOf), rpe })
  return { ...w, calories_burned: burn.kcal, burn, summary: sum }
}
