import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXERCISE_BY_ID, GUIDED_PRESETS } from '../src/data/exercises.js'
import {
  allowed,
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
  substitute,
  targetFor,
  vetPlan,
  weekProgress,
} from '../src/lib/programme.js'
import { lbToKg } from '../src/lib/calc.js'

const TODAY = '2026-11-30'
const prefs = (o = {}) => ({ kit: [], days: 3, minutes: 30, goal: 'lose_fat', level: 'some', quiet: false, limits: [], screen: { at: '2026-11-29T10:00:00Z', flags: [] }, ...o })
const everyItem = (plan) => plan.sessions.flatMap((s) => s.items)

test('constraints: no jumping, body limits, the health check and conditions', () => {
  const quiet = constraintsFor(prefs({ quiet: true }))
  assert.ok(quiet.avoid.has('jump'))
  assert.equal(allowed(EXERCISE_BY_ID.jumping_jack, quiet), false)
  assert.equal(substitute('jumping_jack', quiet), 'step_jack')

  const knees = constraintsFor(prefs({ limits: ['knees', 'wrists'] }))
  assert.equal(allowed(EXERCISE_BY_ID.bw_squat, knees), false)
  assert.equal(allowed(EXERCISE_BY_ID.pushup, knees), false)
  assert.equal(substitute('pushup', knees), 'incline_pushup')

  const flagged = constraintsFor(prefs({ level: 'regular', screen: { at: '2026-11-29T10:00:00Z', flags: ['bp'] } }))
  assert.equal(flagged.gentle, true)
  assert.equal(flagged.maxLevel, 1)
  assert.ok(flagged.avoid.has('hold'))
  assert.equal(flagged.rpeCap, 6)

  const bp = constraintsFor(prefs(), { conditions: ['hypertension'] })
  assert.equal(allowed(EXERCISE_BY_ID.wall_sit, bp), false)
  assert.equal(allowed(EXERCISE_BY_ID.plank, bp), false)
  assert.ok(bp.notes.some((n) => /breath/.test(n)))
  assert.ok(constraintsFor(prefs(), { glp1_med: 'semaglutide' }).notes.some((n) => /GLP-1/.test(n)))

  // Kit: machines only with their station.
  assert.equal(allowed(EXERCISE_BY_ID.lat_pulldown, constraintsFor(prefs())), false)
  assert.equal(allowed(EXERCISE_BY_ID.lat_pulldown, constraintsFor(prefs({ kit: ['high_pulley'] }))), true)
})

test('buildPlan: bodyweight only, 3 days: two full-body sessions with warm-up and cool-down, all allowed', () => {
  const p = prefs()
  const plan = buildPlan({ prefs: p, today: TODAY })
  const c = constraintsFor(p)
  assert.equal(plan.sessions.length, 2)
  assert.equal(plan.days_per_week, 3)
  assert.equal(plan.weeks, 4)
  assert.equal(plan.starts_on, TODAY)
  for (const s of plan.sessions) {
    assert.equal(s.items[0].phase, 'warmup')
    assert.equal(s.items.at(-1).phase, 'cooldown')
    assert.ok(s.items.filter((i) => i.phase === 'main').length >= 3)
    assert.equal(new Set(s.items.map((i) => i.ex)).size, s.items.length, 'no move twice in a session')
    assert.ok(sessionMinutes(s.items) <= 36, `${s.name} is ${sessionMinutes(s.items)} min`)
  }
  for (const it of everyItem(plan)) assert.ok(allowed(EXERCISE_BY_ID[it.ex], c), it.ex)
})

test('buildPlan: dumbbells and a multi-gym use the machines and weights', () => {
  const p = prefs({ kit: ['dumbbells', 'chair', 'high_pulley', 'low_pulley', 'chest_press', 'leg_ext', 'leg_curl'], minutes: 45 })
  const ids = everyItem(buildPlan({ prefs: p, today: TODAY })).map((i) => i.ex)
  assert.ok(ids.includes('chest_press'))
  assert.ok(ids.includes('lat_pulldown'))
  assert.ok(ids.includes('goblet_squat'))
})

test('buildPlan: 4 days is an upper/lower split; quiet and gentle plans are respected', () => {
  const split = buildPlan({ prefs: prefs({ days: 4, kit: ['dumbbells'] }), today: TODAY })
  assert.deepEqual(split.sessions.map((s) => s.key), ['A', 'B', 'C', 'D'])
  assert.match(split.title, /Upper and lower/)
  const quiet = buildPlan({ prefs: prefs({ quiet: true, minutes: 45 }), today: TODAY })
  for (const it of everyItem(quiet)) assert.ok(!EXERCISE_BY_ID[it.ex].flags.includes('jump'), it.ex)
  const gentle = buildPlan({ prefs: prefs({ screen: { at: '2026-11-29T10:00:00Z', flags: ['heart'] } }), today: TODAY })
  for (const it of everyItem(gentle)) {
    assert.ok(it.sets <= 2, `${it.ex} has ${it.sets} sets`)
    assert.equal(EXERCISE_BY_ID[it.ex].level, 1)
  }
})

test('buildPlan: a short session is trimmed but keeps its main moves', () => {
  const plan = buildPlan({ prefs: prefs({ minutes: 15, kit: ['dumbbells'] }), today: TODAY })
  for (const s of plan.sessions) {
    assert.ok(s.items.filter((i) => i.phase === 'main').length >= 3)
    assert.ok(sessionMinutes(s.items) <= 18, `${sessionMinutes(s.items)} min`)
  }
})

test('the block: weeks, which session is next, and progress this week', () => {
  const plan = { id: 'p1', starts_on: '2026-11-30', weeks: 4, days_per_week: 3, sessions: [{ key: 'A', items: [] }, { key: 'B', items: [] }] }
  assert.equal(blockWeek(plan, '2026-11-30'), 1)
  assert.equal(blockWeek(plan, '2026-12-07'), 2)
  assert.equal(blockOver(plan, '2026-12-27'), false)
  assert.equal(blockOver(plan, '2026-12-28'), true)
  assert.equal(nextSessionKey(plan, []), 'A')
  const done = [
    { plan_id: 'p1', session_key: 'A', log_date: '2026-11-30', started_at: '2026-11-30T11:00:00Z' },
    { plan_id: 'p1', session_key: 'B', log_date: '2026-12-02', started_at: '2026-12-02T11:00:00Z' },
    { plan_id: 'other', session_key: 'B', log_date: '2026-12-03' },
  ]
  assert.equal(nextSessionKey(plan, done), 'A')
  assert.equal(nextSessionKey(plan, done.slice(0, 1)), 'B')
  assert.deepEqual(weekProgress(plan, done, '2026-12-02'), { week: 1, from: '2026-11-30', to: '2026-12-06', done: 2, target: 3, doneToday: true })
  const guided = { exercises: [{ ex: 'bw_squat', log: [{ reps: 10, sec: 30, rest: 60 }] }] }
  assert.deepEqual(guidedPerWeek([{ ...guided, log_date: '2026-11-29' }, { ...guided, log_date: '2026-11-20' }, { log_date: '2026-11-29', exercises: [] }], '2026-11-29', 3), [0, 1, 1])
})

const did = (ex, sets, o = {}) => ({ log_date: '2026-12-01', started_at: '2026-12-01T11:00:00Z', rpe: o.rpe ?? 7, exercises: [{ ex, log: sets }] })

test('progression: a step up when every set hits the top of the range', () => {
  const item = { ex: 'goblet_squat', phase: 'main', sets: 3, reps: [8, 12], rest: 75 }
  const hist = [did('goblet_squat', [{ reps: 12, kg: 12 }, { reps: 12, kg: 12 }, { reps: 12, kg: 12 }])]
  const t = targetFor(item, hist, { units: 'metric' })
  assert.equal(t.kg, 14)
  assert.match(t.why, /Up to 14 kg/)
  // In pounds: 25 lb dumbbells go up 5 lb.
  const lb = targetFor(item, [did('goblet_squat', [{ reps: 12, kg: lbToKg(25) }, { reps: 12, kg: lbToKg(25) }])], { units: 'imperial' })
  assert.match(lb.why, /30 lb/)
  // Flat out (effort 10) isn't a reason to add weight.
  assert.equal(targetFor(item, [did('goblet_squat', [{ reps: 12, kg: 12 }], { rpe: 10 })], { units: 'metric' }).kg, 12)
})

test('progression: heaviest dumbbells reached means more reps; most sets short means stay or go lighter', () => {
  const item = { ex: 'goblet_squat', phase: 'main', sets: 3, reps: [8, 12], rest: 75 }
  const capped = targetFor(item, [did('goblet_squat', [{ reps: 12, kg: 20 }, { reps: 12, kg: 20 }])], { units: 'metric', c: { gentle: false, dbMaxKg: 20 } })
  assert.equal(capped.kg, 20)
  assert.deepEqual(capped.reps, [10, 14])
  const short = targetFor(item, [did('goblet_squat', [{ reps: 7, kg: 16 }, { reps: 6, kg: 16 }, { reps: 9, kg: 16 }])], { units: 'metric' })
  assert.equal(short.kg, 16)
  const far = targetFor(item, [did('goblet_squat', [{ reps: 4, kg: 16 }, { reps: 3, kg: 16 }])], { units: 'metric' })
  assert.equal(far.kg, 14)
  const mid = targetFor(item, [did('goblet_squat', [{ reps: 10, kg: 16 }, { reps: 9, kg: 16 }])], { units: 'metric' })
  assert.equal(mid.kg, 16)
  assert.match(mid.why, /one more rep/)
})

test('progression: bodyweight adds reps and offers the harder move; holds add time; week 3 adds a set', () => {
  const bw = targetFor({ ex: 'knee_pushup', phase: 'main', sets: 3, reps: [8, 12], rest: 60 }, [did('knee_pushup', [{ reps: 12 }, { reps: 12 }])])
  assert.deepEqual(bw.reps, [10, 14])
  assert.equal(bw.harder, 'pushup')
  const hold = targetFor({ ex: 'plank', phase: 'main', sets: 2, secs: 30, rest: 45 }, [did('plank', [{ sec: 30 }, { sec: 30 }])])
  assert.equal(hold.secs, 35)
  const wk3 = targetFor({ ex: 'goblet_squat', phase: 'main', sets: 3, reps: [8, 12], rest: 75 }, [], { week: 3 })
  assert.equal(wk3.sets, 4)
  assert.match(wk3.why, /First time/)
  assert.equal(targetFor({ ex: 'march', phase: 'warmup', sets: 1, secs: 60 }, [], { week: 3 }).sets, 1)
})

test('sessionToRun swaps moves that no longer fit (kit sold, new limits)', () => {
  const plan = { id: 'p', starts_on: TODAY, weeks: 4, sessions: [{ key: 'A', name: 'Full body A', items: [{ ex: 'goblet_squat', phase: 'main', sets: 3, reps: [8, 12], rest: 75 }, { ex: 'jumping_jack', phase: 'main', sets: 2, secs: 30, rest: 30 }] }] }
  const run = sessionToRun(plan, 'A', { today: '2026-12-01', c: constraintsFor(prefs({ quiet: true })) })
  assert.deepEqual(run.items.map((i) => i.ex), ['bw_squat', 'step_jack'])
  assert.equal(run.week, 1)
  assert.match(run.title, /week 1/)
})

test('ready-made sessions run with safe swaps', () => {
  const hiit = GUIDED_PRESETS.find((p) => p.id === 'hiit_12')
  const items = presetToRun(hiit, constraintsFor(prefs({ quiet: true })))
  for (const it of items) assert.ok(!EXERCISE_BY_ID[it.ex].flags.includes('jump'), it.ex)
  const db = GUIDED_PRESETS.find((p) => p.id === 'db_strength')
  // Without dumbbells, each move falls back to something bodyweight.
  for (const it of presetToRun(db, constraintsFor(prefs()))) assert.deepEqual(EXERCISE_BY_ID[it.ex].kit, [], it.ex)
})

test('vetPlan: unknown moves dropped, unsafe swapped, numbers kept sensible, warm-up added', () => {
  const c = constraintsFor(prefs({ quiet: true, kit: ['dumbbells'] }))
  const raw = {
    title: 'Mimi plan', weeks: 12, days_per_week: 3,
    sessions: [
      { name: 'Full body', items: [
        { ex: 'goblet_squat', phase: 'main', sets: 9, reps: [20, 2], rest: 999 },
        { ex: 'flying_kick', phase: 'main', sets: 3 },
        { ex: 'burpee', phase: 'main', sets: 3, reps: [8, 10], rest: 30 },
        { ex: 'plank', phase: 'main', sets: 2, secs: 500, rest: 30 },
        { ex: 'hamstring_stretch', phase: 'cooldown', sets: 1, secs: 30, rest: 0 },
      ] },
      { name: 'Only stretching', items: [{ ex: 'childs_pose', phase: 'cooldown', sets: 1, secs: 30 }] },
    ],
  }
  const { plan, changes } = vetPlan(raw, c, { today: TODAY })
  assert.equal(plan.source, 'ai')
  assert.equal(plan.weeks, 8)
  assert.equal(plan.sessions.length, 1)
  const items = plan.sessions[0].items
  assert.equal(items[0].phase, 'warmup')
  const squat = items.find((i) => i.ex === 'goblet_squat')
  assert.equal(squat.sets, 5)
  assert.deepEqual(squat.reps, [20, 20])
  assert.equal(squat.rest, 180)
  assert.equal(items.find((i) => i.ex === 'plank').secs, 120)
  assert.ok(!items.some((i) => i.ex === 'burpee'))
  assert.ok(changes.some((t) => /doesn’t know/.test(t)))
  assert.ok(changes.some((t) => /Burpee/.test(t)))
  // A machine move without the machine is swapped for something that needs no kit.
  const swapped = vetPlan({ sessions: [{ name: 'x', items: [{ ex: 'lat_pulldown', sets: 3 }] }] }, constraintsFor(prefs()), { today: TODAY })
  assert.ok(swapped.plan.sessions[0].items.some((i) => i.ex === 'prone_y_raise'))
  assert.throws(() => vetPlan({ sessions: [{ name: 'x', items: [{ ex: 'made_up', sets: 3 }] }] }, constraintsFor(prefs()), { today: TODAY }), /nothing you can do/)
})

test('libraryFor offers Mimi only what this person can do', () => {
  const lib = libraryFor(constraintsFor(prefs({ quiet: true })))
  const ids = lib.map((x) => x.id)
  assert.ok(ids.includes('bw_squat'))
  assert.ok(!ids.includes('jumping_jack'))
  assert.ok(!ids.includes('goblet_squat'))
  assert.ok(lib.every((x) => x.reps || x.secs))
})

test('historyFor summarises guided sessions for Mimi', () => {
  const h = historyFor([did('goblet_squat', [{ reps: 12, kg: 12 }, { skip: true }]), { log_date: '2026-11-01', exercises: [] }], { units: 'metric' })
  assert.equal(h.length, 1)
  assert.deepEqual(h[0].moves, ['goblet_squat: 12 @ 12 kg (1 skipped)'])
})
