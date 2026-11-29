import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXERCISES, EXERCISE_BY_ID, FLAG_NOTES, GUIDED_PRESETS, KIT, MUSCLES, hasKit } from '../src/data/exercises.js'
import { frameAt, joint, lerpPose, lowest, placeKeys, prepare, renderFrame, segments, solve, LEN } from '../src/lib/pose.js'

const ROLES = new Set(['main', 'accessory', 'core', 'cardio', 'warmup', 'cooldown'])
const finite = (s) => !/NaN|Infinity/.test(String(s))

test('every exercise is complete and points at real exercises', () => {
  const ids = new Set()
  for (const ex of EXERCISES) {
    assert.match(ex.id, /^[a-z0-9_]{2,40}$/, ex.id)
    assert.ok(!ids.has(ex.id), `duplicate ${ex.id}`)
    ids.add(ex.id)
    assert.ok(ex.name && ex.cues.length >= 2 && ex.mistakes.length >= 1, `${ex.id} needs a name, cues and mistakes`)
    assert.ok(ROLES.has(ex.role), `${ex.id} role`)
    assert.ok(ex.met > 1 && ex.met < 15, `${ex.id} met`)
    assert.ok([1, 2, 3].includes(ex.level), `${ex.id} level`)
    assert.ok(ex.tempo > 0.3, `${ex.id} tempo`)
    if (ex.mode === 'time') assert.ok(ex.secs >= 10, `${ex.id} secs`)
    else assert.ok(ex.reps?.length === 2 && ex.reps[0] <= ex.reps[1], `${ex.id} reps`)
    for (const k of ex.kit) assert.ok(KIT[k], `${ex.id} kit ${k}`)
    for (const f of ex.flags) assert.ok(FLAG_NOTES[f], `${ex.id} flag ${f}`)
    for (const m of Object.keys(ex.muscles)) assert.ok(MUSCLES[m], `${ex.id} muscle ${m}`)
    assert.ok(Object.values(ex.muscles).includes(1), `${ex.id} needs a main muscle`)
    if (ex.load) assert.ok(['db', 'stack'].includes(ex.load), `${ex.id} load`)
  }
  for (const ex of EXERCISES) {
    for (const id of [...ex.swaps, ex.easier, ex.harder].filter(Boolean)) assert.ok(EXERCISE_BY_ID[id], `${ex.id} refers to missing ${id}`)
    assert.ok(!ex.swaps.includes(ex.id), `${ex.id} swaps to itself`)
  }
})

test('every animation renders finite paths and fits the box', () => {
  for (const ex of EXERCISES) {
    const p = prepare(ex.anim)
    assert.ok(p.fit.scale > 0.3 && p.fit.scale <= 1.35, `${ex.id} scale ${p.fit.scale}`)
    for (const phase of [0, 0.13, 0.25, 0.5, 0.77, 0.99]) {
      const f = renderFrame(ex.anim, phase, p.fit, p.placed)
      for (const v of [f.far, f.near, f.torso, f.thin, f.thick, f.solid, f.head.cx, f.head.cy]) assert.ok(finite(v), `${ex.id} at ${phase}: ${v}`)
      // Inside the 120 x 100 box (a little slack for line caps).
      for (const n of `${f.far} ${f.near} ${f.torso}`.match(/-?\d+(\.\d+)?/g)) assert.ok(Number(n) > -4 && Number(n) < 124, `${ex.id} leaves the box: ${n}`)
    }
    assert.ok(finite(p.still.props + p.still.pads), ex.id)
  }
})

test('ready-made sessions only use real exercises', () => {
  for (const s of GUIDED_PRESETS) {
    assert.ok(s.items.length >= 1, s.id)
    for (const it of s.items) {
      assert.ok(EXERCISE_BY_ID[it.ex], `${s.id}: ${it.ex}`)
      assert.ok(it.sets >= 1 && (it.secs > 0 || it.reps?.length === 2), `${s.id}: ${it.ex}`)
    }
  }
})

test('hasKit: bodyweight needs nothing; machines need their station', () => {
  assert.equal(hasKit(EXERCISE_BY_ID.bw_squat, []), true)
  assert.equal(hasKit(EXERCISE_BY_ID.goblet_squat, []), false)
  assert.equal(hasKit(EXERCISE_BY_ID.goblet_squat, ['dumbbells']), true)
  assert.equal(hasKit(EXERCISE_BY_ID.db_row, ['dumbbells']), false)
  assert.equal(hasKit(EXERCISE_BY_ID.lat_pulldown, ['low_pulley']), false)
  assert.equal(hasKit(EXERCISE_BY_ID.lat_pulldown, ['high_pulley']), true)
})

// ---------------------------------------------------------------- the rig

test('solve: a standing figure has its head on top and limbs the right length', () => {
  const j = solve({ t: 180, a: [0, 0, 0, 0], l: [0, 0, 0, 0] })
  assert.ok(j.head[1] < j.shoulder[1] && j.shoulder[1] < j.hip[1] && j.hip[1] < j.n.ankle[1])
  assert.ok(Math.abs(j.n.ankle[1] - (LEN.th + LEN.sh)) < 1e-9)
  assert.ok(Math.abs(j.n.wrist[1] - (-LEN.torso + LEN.ua + LEN.fa)) < 1e-9)
  // Toes point forward (+x) in side view.
  assert.ok(j.n.toe[0] > j.n.ankle[0])
})

test('front view: limbs mirror outwards', () => {
  const j = solve({ t: 180, a: [90, 90, 90, 90], l: [0, 0, 0, 0] }, 'front')
  assert.ok(j.n.wrist[0] < j.n.shoulder[0])
  assert.ok(j.f.wrist[0] > j.f.shoulder[0])
})

test('placed keys stand on the floor and keep the fixed joint in place', () => {
  const anim = EXERCISE_BY_ID.bw_squat.anim
  const placed = placeKeys(anim)
  for (const j of placed) {
    assert.ok(Math.abs(lowest(j)) < 1e-9, 'lowest point on the ground')
    assert.ok(Math.abs(joint(j, 'n.ankle')[0]) < 1e-9, 'ankle stays at x = 0')
  }
  // And in between keys too.
  const mid = frameAt(anim, 0.25, placed)
  assert.ok(Math.abs(joint(mid, 'n.ankle')[0]) < 1e-9)
})

test('planted hands stay put through a push-up', () => {
  const anim = EXERCISE_BY_ID.pushup.anim
  const placed = placeKeys(anim)
  const target = joint(placed[0], 'n.wrist')
  for (const phase of [0.1, 0.3, 0.5, 0.8]) {
    const w = joint(frameAt(anim, phase, placed), 'n.wrist')
    assert.ok(Math.hypot(w[0] - target[0], w[1] - target[1]) < 0.5, `wrist moved at ${phase}`)
  }
})

test('lerpPose blends angles and keeps foreshortening', () => {
  const p = lerpPose({ t: 180, a: [0, 0], l: [0, 0] }, { t: 100, a: [[90, 0.5], 40], l: [60, 0] }, 0.5)
  assert.equal(p.t, 140)
  assert.deepEqual(p.a[0], [45, 0.75])
  assert.equal(p.a[1], 20)
  assert.equal(p.l[0], 30)
})

test('segments: there-and-back by default, in order when looping', () => {
  assert.equal(segments({ keys: [{}, {}] }).length, 2)
  assert.equal(segments({ keys: [{}, {}, {}], loop: true }).length, 2)
  assert.equal(segments({ keys: [{}] }).length, 0)
})
