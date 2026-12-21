import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addSet,
  adjustRest,
  beginSet,
  buildSteps,
  completeSet,
  currentStep,
  editSet,
  finishSession,
  pause,
  resume,
  skipExercise,
  skipSet,
  startSession,
  suggestedKg,
  suggestedReps,
  summarise,
  swapExercise,
  tick,
  toWorkout,
} from '../src/lib/session.js'
import { sessionKcal } from '../src/lib/calc.js'

const S = 1000
const T0 = Date.parse('2026-11-29T07:00:00Z')
const items = [
  { ex: 'goblet_squat', sets: 2, reps: [8, 12], rest: 60, kg: 12 },
  { ex: 'plank', sets: 1, secs: 30, rest: 0 },
]
const start = (it = items, o = {}) => startSession({ id: 'w1', title: 'Session A', date: '2026-11-29', items: it, now: T0, ...o })

test('buildSteps: one step per set, straight sets or round by round', () => {
  const steps = buildSteps(items)
  assert.deepEqual(steps.map((s) => [s.ex, s.set, s.of]), [['goblet_squat', 1, 2], ['goblet_squat', 2, 2], ['plank', 1, 1]])
  assert.equal(steps[2].secs, 30)
  assert.equal(steps[0].reps[1], 12)
  const circuit = buildSteps([{ ex: 'bw_squat', sets: 2, reps: [10, 10], rest: 10 }, { ex: 'jumping_jack', sets: 2, secs: 20, rest: 10 }], { circuit: true })
  assert.deepEqual(circuit.map((s) => s.ex), ['bw_squat', 'jumping_jack', 'bw_squat', 'jumping_jack'])
  // Unknown moves are dropped rather than crashing the session.
  assert.equal(buildSteps([{ ex: 'nope', sets: 3 }]).length, 0)
})

test('a full session: work, rest, the timed hold, then done', () => {
  let s = start()
  assert.equal(s.status, 'ready')
  s = beginSet(s, T0 + 10 * S)
  assert.equal(s.status, 'work')
  assert.equal(s.startedAt, T0 + 10 * S)
  s = completeSet(s, T0 + 50 * S, { reps: 12 })
  assert.equal(s.status, 'rest')
  assert.equal(s.restUntil, T0 + 110 * S)
  assert.equal(s.log[0].sec, 40)
  assert.equal(s.log[0].kg, 12)
  // The rest runs out while the phone is in a pocket.
  let r = tick(s, T0 + 200 * S)
  assert.deepEqual(r.events, ['rest_over'])
  s = r.state
  assert.equal(s.status, 'ready')
  s = beginSet(s, T0 + 210 * S)
  assert.equal(s.log[0].rest, 160) // the wait past the timer counts as rest too
  assert.equal(suggestedReps(s), 12)
  s = completeSet(s, T0 + 250 * S, { reps: 10, kg: 14 })
  // No rest after the last squat set before... there is: 60 s.
  assert.equal(s.status, 'rest')
  s = beginSet(s, T0 + 280 * S) // cut the rest short
  assert.equal(s.log[1].rest, 30)
  assert.equal(currentStep(s).ex, 'plank')
  // The timed plank finishes itself, even if the app only wakes later.
  r = tick(s, T0 + 400 * S)
  assert.deepEqual(r.events, ['set_done'])
  s = r.state
  assert.equal(s.status, 'done')
  assert.equal(s.log[2].sec, 30)
  assert.equal(s.endedAt, T0 + 310 * S)
  const sum = summarise(s)
  assert.equal(sum.setsDone, 3)
  assert.equal(sum.activeMin, Math.round(((40 + 40 + 30) / 60) * 10) / 10)
  assert.equal(sum.durationMin, 5)
  assert.deepEqual(sum.exercises.map((x) => [x.ex, x.sets, x.reps]), [['goblet_squat', 2, '10–12'], ['plank', 1, '30s']])
})

test('pausing stops every clock', () => {
  let s = beginSet(start(), T0)
  s = completeSet(s, T0 + 30 * S)
  s = pause(s, T0 + 40 * S)
  // Nothing moves while paused.
  assert.deepEqual(tick(s, T0 + 600 * S).events, [])
  s = resume(s, T0 + 340 * S) // five minutes paused
  assert.equal(s.pausedMs, 300 * S)
  assert.equal(s.restUntil, T0 + 390 * S)
  s = beginSet(s, T0 + 360 * S)
  assert.equal(s.log[0].rest, 30) // 10 s before the pause + 20 s after
  s = finishSession(s, T0 + 400 * S)
  assert.equal(summarise(s).durationMin, Math.round(((400 - 300) / 60) * 10) / 10)
})

test('finishing mid-set counts that set; the wait after the last set does not count', () => {
  let s = beginSet(start(), T0)
  s = completeSet(s, T0 + 40 * S, { reps: 10 })
  s = beginSet(s, T0 + 100 * S)
  s = finishSession(s, T0 + 130 * S)
  assert.equal(s.status, 'done')
  assert.equal(s.log[1].sec, 30)
  assert.equal(s.log[1].rest, 0)
  assert.equal(summarise(s).setsDone, 2)
  // Finishing during a rest: that rest isn't counted.
  let t = beginSet(start(), T0)
  t = completeSet(t, T0 + 40 * S)
  t = finishSession(t, T0 + 400 * S)
  assert.equal(t.log[0].rest, 0)
})

test('skipping: one set, or the rest of a move', () => {
  let s = skipSet(start(), T0)
  assert.equal(s.log[0].skip, true)
  assert.equal(s.i, 1)
  s = skipExercise(s, T0)
  assert.equal(currentStep(s).ex, 'plank')
  const sum = summarise(finishSession(s, T0 + S))
  assert.equal(sum.setsSkipped, 2)
  assert.equal(sum.setsDone, 0)
})

test('each-side timed sets: halfway says switch, the set lasts both sides', () => {
  let s = startSession({ id: 'w', title: 't', date: '2026-11-29', items: [{ ex: 'side_plank', sets: 1, secs: 20, rest: 0 }], now: T0 })
  s = beginSet(s, T0)
  let r = tick(s, T0 + 21 * S)
  assert.deepEqual(r.events, ['switch'])
  r = tick(r.state, T0 + 41 * S)
  assert.deepEqual(r.events, ['set_done'])
  assert.equal(r.state.log[0].sec, 40)
})

test('rest can be stretched or cut', () => {
  let s = completeSet(beginSet(start(), T0), T0 + 30 * S)
  s = adjustRest(s, 15, T0 + 31 * S)
  assert.equal(s.restUntil, T0 + 105 * S)
  s = adjustRest(s, -600, T0 + 40 * S)
  assert.equal(s.restUntil, T0 + 40 * S)
})

test('editSet corrects reps and weight; suggestions follow the last set', () => {
  let s = completeSet(beginSet(start(), T0), T0 + 30 * S)
  s = editSet(s, 0, { reps: 9, kg: 16 })
  assert.equal(s.log[0].reps, 9)
  assert.equal(s.log[0].kg, 16)
  assert.equal(suggestedReps(s), 9)
  assert.equal(suggestedKg(s), 16)
  assert.equal(editSet(s, 0, { reps: -3 }).log[0].reps, 0)
})

test('swapExercise changes the move for its remaining sets', () => {
  let s = completeSet(beginSet(start(), T0), T0 + 30 * S)
  s = swapExercise(s, 'bw_squat')
  assert.equal(s.steps[0].ex, 'goblet_squat') // already done
  assert.equal(s.steps[1].ex, 'bw_squat')
  assert.equal(s.steps[1].kg, null)
  assert.equal(s.steps[2].ex, 'plank')
  assert.equal(swapExercise(s, 'nope'), s)
})

test('addSet puts one more set after the move’s other sets', () => {
  let s = completeSet(beginSet(start(), T0), T0 + 30 * S) // resting after set 1 of 2
  s = addSet(s)
  assert.deepEqual(s.steps.map((st) => [st.ex, st.set, st.of]), [['goblet_squat', 1, 3], ['goblet_squat', 2, 3], ['goblet_squat', 3, 3], ['plank', 1, 1]])
})

test('toWorkout: a row the workouts table accepts, with the burn from the timed sets', () => {
  let s = beginSet(start(items, { planId: 'p1', sessionKey: 'A' }), T0)
  s = completeSet(s, T0 + 40 * S, { reps: 12 })
  s = beginSet(s, T0 + 100 * S)
  s = completeSet(s, T0 + 140 * S, { reps: 11 })
  s = beginSet(s, T0 + 200 * S)
  s = tick(s, T0 + 260 * S).state
  const w = toWorkout(s, { weightKg: 90, rpe: 7 })
  assert.equal(w.kind, 'home')
  assert.equal(w.activity, 'weights')
  assert.equal(w.intensity, 'moderate')
  assert.equal(w.plan_id, 'p1')
  assert.equal(w.session_key, 'A')
  assert.equal(w.started_at, new Date(T0).toISOString())
  assert.equal(w.exercises[0].log.length, 2)
  const expected = sessionKcal({ weightKg: 90, rpe: 7, sets: [{ met: 7, sec: 40, rest: 60 }, { met: 7, sec: 40, rest: 60 }, { met: 4, sec: 30, rest: 0 }] })
  assert.equal(w.calories_burned, expected.kcal)
  assert.ok(w.duration_min >= 1)
})

test('a move swapped part-way keeps its own sets, and the new one starts fresh', () => {
  let s = startSession({ title: 'A', date: '2026-11-29', items: [{ ex: 'goblet_squat', sets: 3, reps: [8, 12], rest: 0, kg: 12 }], now: T0 })
  s = beginSet(s, T0)
  s = completeSet(s, T0 + 40 * S, { reps: 10, kg: 20 })
  s = swapExercise(s, 'plank')
  assert.equal(suggestedKg(s), null, 'the squat weight is not offered for the new move')
  s = beginSet(s, T0 + 60 * S)
  s = finishSession(s, T0 + 80 * S)
  const { exercises } = summarise(s)
  assert.deepEqual(exercises.map((x) => [x.ex, x.sets]), [['goblet_squat', 1], ['plank', 1]])
})
