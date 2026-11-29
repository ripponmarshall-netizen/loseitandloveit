// The workout buddy's brain, without the AI: what's safe for this person,
// a balanced 4-week block built from the exercise library, which session is
// next, and how each exercise progresses from what was actually lifted.
//
// The AI (Mimi) only ever picks exercises from the same library; every plan it
// sends is vetted here (vetPlan) before it is saved, so the same safety rules
// apply whoever wrote the plan. Pure: tested in tests/programme.test.js.

import { EXERCISES, EXERCISE_BY_ID, hasKit } from '../data/exercises.js'
import { ageFromBirthYear, cleanConditions, formatLoad, loadStep, roundLoad } from './calc.js'
import { timeMs } from './dates.js'
import { blockOver, blockWeek, guidedPerWeek, nextSessionKey, weekProgress } from './block.js'

const LEVEL_MAX = { new: 1, some: 2, regular: 3 }

export const LIMIT_AVOIDS = {
  knees: ['knee', 'jump'],
  back: ['back'],
  shoulders: ['overhead', 'shoulder'],
  wrists: ['wrist'],
  floor: ['floor'],
}

/**
 * What to steer clear of, from the setup answers, the health check and the
 * profile. { kit, avoid: Set of flags, maxLevel, gentle, rpeCap, notes }.
 */
export function constraintsFor(prefs = {}, profile = {}) {
  const avoid = new Set()
  const notes = []
  const p = prefs || {}
  if (p.quiet) avoid.add('jump')
  for (const l of p.limits || []) for (const f of LIMIT_AVOIDS[l] || []) avoid.add(f)
  let maxLevel = LEVEL_MAX[p.level] ?? 1
  const flags = p.screen?.flags || []
  const gentle = flags.length > 0
  if (gentle) {
    maxLevel = 1
    avoid.add('jump')
    avoid.add('hold')
    notes.push('Health check: gentle plan only (light effort, no jumping or long holds) until a doctor says more is fine.')
  }
  const conditions = cleanConditions(profile?.conditions, profile?.sex)
  if (conditions.includes('hypertension')) {
    avoid.add('hold')
    notes.push('High blood pressure: no long static holds, breathe out on every effort, never hold your breath.')
  }
  if (conditions.includes('type2_diabetes')) notes.push('Type 2 diabetes: if you take insulin or tablets that can cause lows, check your sugar before training and keep something sweet nearby.')
  if (profile?.glp1_med) notes.push('On a GLP-1 medicine: strength work 2 to 3 times a week helps keep muscle while the weight comes off. Eat enough protein.')
  if (flags.includes('pregnant')) {
    avoid.add('floor')
    notes.push('Pregnant or recently pregnant: follow your midwife or doctor’s advice; no lying flat on your back after the first trimester.')
  }
  const age = ageFromBirthYear(profile?.birth_year)
  if (age >= 65) {
    maxLevel = Math.min(maxLevel, 2)
    notes.push('Over 65: balance and strength matter most. Hold something steady for standing moves.')
  }
  return { kit: p.kit || [], avoid, maxLevel, gentle, rpeCap: gentle ? 6 : 8, notes, limits: p.limits || [], dbMaxKg: p.db_max_kg ?? null }
}

/** Is this exercise one they can do (kit) and should do (level, limits)? */
export function allowed(ex, c) {
  if (!ex) return false
  return hasKit(ex, c.kit) && ex.level <= c.maxLevel && !ex.flags.some((f) => c.avoid.has(f))
}

/** Why an exercise isn't on offer, in a few words (or null if it is). */
export function whyNot(ex, c) {
  if (!hasKit(ex, c.kit)) return 'needs kit you don’t have'
  if (ex.level > c.maxLevel) return 'harder than your plan’s level'
  const f = ex.flags.find((x) => c.avoid.has(x))
  if (f === 'jump') return 'has jumping'
  if (f === 'floor') return 'needs getting down on the floor'
  if (f === 'hold') return 'has a long static hold'
  if (f === 'knee') return 'deep knee bend'
  if (f === 'back') return 'bent-over or loaded hinge'
  if (f === 'wrist') return 'weight on the hands'
  if (f === 'overhead' || f === 'shoulder') return 'hard on the shoulders'
  return null
}

/** A safe stand-in: its own easier version and swaps first, then the same kind of move. */
export function substitute(exId, c, exclude = new Set()) {
  const ex = EXERCISE_BY_ID[exId]
  if (!ex) return null
  const ok = (id) => id && !exclude.has(id) && allowed(EXERCISE_BY_ID[id], c)
  for (const id of [ex.easier, ...ex.swaps]) if (ok(id)) return id
  const same = EXERCISES.find((x) => x.pattern === ex.pattern && x.role === ex.role && ok(x.id))
  if (same) return same.id
  const similar = EXERCISES.find((x) => x.pattern === ex.pattern && ok(x.id))
  return similar?.id || null
}

// ---------------------------------------------------------------- building a block

// For each slot in a session, the moves to try in order (first that's allowed wins).
const SLOTS = {
  squat: ['leg_press', 'goblet_squat', 'bw_squat', 'chair_squat', 'leg_extension', 'glute_bridge'],
  squat2: ['goblet_squat', 'bw_squat', 'chair_squat', 'leg_press', 'step_up'],
  hinge: ['db_rdl', 'glute_bridge', 'leg_curl', 'hinge_drill'],
  lunge: ['db_reverse_lunge', 'reverse_lunge', 'step_up', 'chair_squat', 'glute_bridge'],
  push: ['chest_press', 'db_floor_press', 'pushup', 'knee_pushup', 'incline_pushup'],
  push_v: ['db_shoulder_press', 'pec_deck', 'incline_pushup', 'knee_pushup', 'db_lateral_raise'],
  pull_v: ['lat_pulldown', 'db_row', 'low_row', 'prone_y_raise'],
  pull_h: ['low_row', 'db_row', 'lat_pulldown', 'prone_y_raise'],
  legs2: ['leg_curl', 'leg_extension', 'calf_raise', 'glute_bridge', 'step_up'],
  core: ['dead_bug', 'plank', 'bird_dog', 'side_plank'],
  core2: ['bird_dog', 'side_plank', 'dead_bug', 'plank'],
  arms: ['db_curl', 'cable_curl', 'cable_pushdown', 'db_kickback', 'chair_dip'],
  arms2: ['cable_pushdown', 'db_kickback', 'chair_dip', 'db_curl', 'cable_curl'],
  finisher: ['shadow_boxing', 'step_jack', 'skipping', 'jumping_jack', 'mountain_climber', 'high_knees', 'march'],
}

const TEMPLATES = {
  full: [
    { key: 'A', name: 'Full body A', focus: 'Squat, push and pull', slots: ['squat', 'push', 'pull_v', 'hinge', 'core', 'arms'] },
    { key: 'B', name: 'Full body B', focus: 'Hinge, lunge, press and row', slots: ['hinge', 'lunge', 'push_v', 'pull_h', 'core2', 'arms2'] },
  ],
  split: [
    { key: 'A', name: 'Lower body A', focus: 'Legs and core', slots: ['squat', 'hinge', 'lunge', 'legs2', 'core'] },
    { key: 'B', name: 'Upper body A', focus: 'Chest, back and arms', slots: ['push', 'pull_v', 'push_v', 'pull_h', 'arms'] },
    { key: 'C', name: 'Lower body B', focus: 'Legs and core', slots: ['hinge', 'squat2', 'lunge', 'legs2', 'core2'] },
    { key: 'D', name: 'Upper body B', focus: 'Back, shoulders and arms', slots: ['pull_h', 'push_v', 'push', 'pull_v', 'arms2'] },
  ],
}

// Dropped first when a session runs long.
const TRIM_ORDER = ['arms2', 'arms', 'legs2', 'core2', 'lunge', 'squat2']

const WARMUPS = { upper: ['march', 'arm_circles'], lower: ['march', 'leg_swings', 'hinge_drill'], full: ['march', 'hinge_drill', 'arm_circles'] }
const COOLDOWNS = { upper: ['childs_pose', 'hamstring_stretch'], lower: ['hamstring_stretch', 'quad_stretch', 'hip_flexor_stretch'], full: ['hamstring_stretch', 'hip_flexor_stretch', 'quad_stretch'] }

const REST = { main: 75, accessory: 60, core: 45, cardio: 30, warmup: 10, cooldown: 10 }

/** Rough minutes an item takes: work plus rest, every set. */
export function itemMinutes(it) {
  const ex = EXERCISE_BY_ID[it.ex]
  if (!ex) return 0
  const side = ex.each ? 2 : 1
  const work = it.secs ? it.secs * side : (it.reps?.[1] ?? 10) * Math.max(2.5, Math.min(ex.tempo, 4)) * side
  return (it.sets * (work + (it.rest ?? 60))) / 60
}

export const sessionMinutes = (items) => Math.round(items.reduce((a, it) => a + itemMinutes(it), 0))

function itemFor(ex, { prefs, c, sets }) {
  const role = ex.role
  const strength = prefs.goal === 'strength' && ex.load && role === 'main'
  const timed = ex.mode === 'time'
  const secs = timed ? ex.secs : null
  const rest = (strength ? 105 : REST[role] ?? 60) + (prefs.level === 'new' && (role === 'main' || role === 'accessory') ? 15 : 0)
  return {
    ex: ex.id,
    phase: role === 'warmup' ? 'warmup' : role === 'cooldown' ? 'cooldown' : 'main',
    sets,
    reps: timed ? null : strength ? [6, 10] : ex.reps,
    secs,
    rest,
    ...(c.gentle && !timed ? { note: 'Easy pace: you should be able to talk.' } : {}),
  }
}

/**
 * The app's own 4-week block from the setup answers: balanced sessions, warm
 * up and cool down, trimmed to the minutes they have.
 */
export function buildPlan({ prefs = {}, profile = {}, today }) {
  const c = constraintsFor(prefs, profile)
  const days = Math.max(1, Math.min(6, prefs.days || 3))
  const minutes = Math.max(10, prefs.minutes || 30)
  const split = days >= 4
  const templates = split ? TEMPLATES.split : days === 1 ? TEMPLATES.full.slice(0, 1) : TEMPLATES.full
  const baseSets = prefs.level === 'new' || c.gentle ? 2 : 3
  const sessions = templates.map((t) => {
    const kind = t.name.startsWith('Upper') ? 'upper' : t.name.startsWith('Lower') ? 'lower' : 'full'
    const used = new Set()
    const pick = (list) => {
      const id = list.find((x) => !used.has(x) && allowed(EXERCISE_BY_ID[x], c))
      if (id) used.add(id)
      return id
    }
    let main = t.slots
      .map((slot) => ({ slot, id: pick(SLOTS[slot]) }))
      .filter((x) => x.id)
      .map(({ slot, id }) => ({ slot, ...itemFor(EXERCISE_BY_ID[id], { prefs, c, sets: EXERCISE_BY_ID[id].role === 'core' ? Math.min(baseSets, 3) : baseSets }) }))
    let warm = WARMUPS[kind].map((id) => pick([id])).filter(Boolean).slice(0, 2).map((id) => itemFor(EXERCISE_BY_ID[id], { prefs, c, sets: 1 }))
    let cool = COOLDOWNS[kind].map((id) => pick([id])).filter(Boolean).slice(0, 2).map((id) => itemFor(EXERCISE_BY_ID[id], { prefs, c, sets: 1 }))
    const total = () => sessionMinutes([...warm, ...main, ...cool])
    // Too long: drop the extras, then a set from each move, then one warm-up
    // and one stretch, then shorter rests (never under 30 s).
    for (const slot of TRIM_ORDER) {
      if (total() <= minutes || main.length <= 3) break
      main = main.filter((x) => x.slot !== slot)
    }
    while (total() > minutes && main.some((x) => x.sets > 2)) main = main.map((x) => (x.sets > 2 ? { ...x, sets: x.sets - 1 } : x))
    if (total() > minutes) {
      warm = warm.slice(0, 1)
      cool = cool.slice(0, 1)
    }
    while (total() > minutes && main.some((x) => x.rest > 30)) main = main.map((x) => ({ ...x, rest: Math.max(30, x.rest - 15) }))
    // Time to spare (and a goal that likes it): a short cardio finisher.
    if (prefs.goal !== 'strength' && minutes - total() >= 4) {
      const id = pick(SLOTS.finisher)
      if (id) main.push({ slot: 'finisher', ...itemFor(EXERCISE_BY_ID[id], { prefs, c, sets: c.gentle ? 2 : 3 }) })
    }
    return { key: t.key, name: t.name, focus: t.focus, items: [...warm, ...main.map(({ slot, ...it }) => it), ...cool] }
  })
  const per = Math.round(sessions.reduce((a, s) => a + sessionMinutes(s.items), 0) / sessions.length)
  return {
    starts_on: today,
    weeks: 4,
    days_per_week: days,
    title: split ? `Upper and lower · ${days} days a week` : `Full body · ${days} day${days === 1 ? '' : 's'} a week`,
    summary: `${sessions.length === 1 ? 'One full-body session' : split ? 'Upper- and lower-body days that take turns' : 'Two full-body sessions that take turns'}, about ${per} minutes each. When you hit the top of a rep range on every set, the app moves that exercise up next time; in week 3 the main moves get one more set.`,
    source: 'rules',
    sessions,
  }
}

// ---------------------------------------------------------------- following the block

export { blockOver, blockWeek, guidedPerWeek, nextSessionKey, weekProgress }

// ---------------------------------------------------------------- progression

/** The last time this exercise was done in a guided session: { date, sets, rpe } or null. */
export function lastPerformance(exId, workouts) {
  const list = [...(workouts || [])].sort((a, b) => (a.log_date !== b.log_date ? (a.log_date < b.log_date ? 1 : -1) : timeMs(b.started_at || b.created_at) - timeMs(a.started_at || a.created_at)))
  for (const w of list) {
    const x = (w.exercises || []).find((e) => e.ex === exId && e.log?.some((l) => !l.skip))
    if (x) return { date: w.log_date, sets: x.log.filter((l) => !l.skip), rpe: w.rpe ?? null }
  }
  return null
}

/**
 * This session's target for one plan item: sets (week 3 adds one to the main
 * moves), reps or seconds, and a weight, moved on by double progression:
 * every set at the top of the range (and it didn't feel maximal) means a step
 * up next time; most sets short of the bottom means stay put or step down.
 * Returns the item with { kg, why, harder } added.
 */
export function targetFor(item, workouts, { week = 1, units = 'metric', c = { gentle: false, dbMaxKg: null } } = {}) {
  const ex = EXERCISE_BY_ID[item.ex]
  const out = { ...item, kg: item.kg ?? null, why: null, harder: null }
  if (!ex) return out
  if (week >= 3 && item.phase === 'main' && ex.role === 'main' && item.sets < 4 && !c.gentle) out.sets = item.sets + 1
  if (item.phase !== 'main') return out
  const last = lastPerformance(item.ex, workouts)
  if (!last) {
    if (ex.load === 'db') out.why = 'First time: pick dumbbells you could lift 2 or 3 more times at the end of each set.'
    else if (ex.load === 'stack') out.why = 'First time: start light, a plate you could do 15 times with.'
    return out
  }
  const reps = last.sets.map((s) => s.reps).filter((r) => r != null)
  const lo = item.reps?.[0]
  const hi = item.reps?.[1]
  if (ex.load) {
    const kg = Math.max(0, ...last.sets.map((s) => Number(s.kg) || 0))
    if (!(kg > 0)) return out
    const allTop = hi != null && reps.length && reps.every((r) => r >= hi)
    const mostShort = lo != null && reps.filter((r) => r < lo).length * 2 >= Math.max(1, reps.length)
    const maxed = last.rpe != null && last.rpe >= 9.5
    if (allTop && !maxed) {
      let next = roundLoad(kg + loadStep(ex.load, units, kg), ex.load, units)
      if (ex.load === 'db' && c.dbMaxKg && next > c.dbMaxKg) {
        next = c.dbMaxKg
        out.reps = [Math.min(30, (lo ?? 8) + 2), Math.min(30, (hi ?? 12) + 2)]
        out.why = `${formatLoad(next, units)} is your heaviest pair: aim for ${out.reps[1]} reps instead.`
      } else out.why = `Up to ${formatLoad(next, units)}: you hit ${hi} on every set last time.`
      out.kg = next
    } else if (mostShort) {
      const far = reps.some((r) => r < (lo ?? 8) - 2)
      out.kg = far ? roundLoad(Math.max(0.5, kg - loadStep(ex.load, units, kg)), ex.load, units) : kg
      out.why = far ? `A little lighter (${formatLoad(out.kg, units)}) so every set reaches ${lo} reps.` : `Same weight: aim for at least ${lo} reps on every set.`
    } else {
      out.kg = kg
      out.why = `Same weight: try for one more rep than last time.`
    }
    return out
  }
  if (item.secs) {
    const per = ex.each ? 2 : 1
    if (last.sets.every((s) => s.sec >= item.secs * per - 1)) {
      out.secs = Math.min(60, item.secs + 5)
      out.why = `Up to ${out.secs} s: you held the full time last time.`
    }
    return out
  }
  if (hi != null && reps.length && reps.every((r) => r >= hi)) {
    if (ex.harder) out.harder = ex.harder
    out.reps = [Math.min(25, lo + 2), Math.min(25, hi + 2)]
    out.why = `You hit ${hi} on every set: aim for ${out.reps[1]} this time.`
  }
  return out
}

/** One plan session ready to run: safe moves, this week's sets and the next targets. */
export function sessionToRun(plan, key, { workouts = [], today, units = 'metric', c }) {
  const s = plan.sessions.find((x) => x.key === key) || plan.sessions[0]
  const week = Math.min(blockWeek(plan, today), plan.weeks || 4)
  const used = new Set()
  const items = []
  for (const it of s.items) {
    let id = it.ex
    // Kit or limits changed since the plan was made: swap in something that fits.
    if (!allowed(EXERCISE_BY_ID[id], c)) id = substitute(id, c, used)
    if (!id) continue
    used.add(id)
    items.push(targetFor({ ...it, ex: id }, workouts, { week, units, c }))
  }
  return { key: s.key, title: `${s.name} · week ${week}`, name: s.name, week, items }
}

/** A ready-made session (GUIDED_PRESETS), with unsafe or unavailable moves swapped out. */
export function presetToRun(preset, c) {
  const used = new Set()
  const items = []
  for (const it of preset.items) {
    const id = allowed(EXERCISE_BY_ID[it.ex], c) ? it.ex : substitute(it.ex, c, used)
    if (!id) continue
    used.add(id)
    const ex = EXERCISE_BY_ID[id]
    const timed = ex.mode === 'time'
    items.push({ ...it, ex: id, reps: timed ? null : it.reps || ex.reps, secs: timed ? it.secs || ex.secs : null, phase: 'main' })
  }
  return items
}

// ---------------------------------------------------------------- plans from Mimi

const clampInt = (v, lo, hi, d) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d
}

/**
 * Check a plan against the library and this person's limits: unknown moves
 * dropped, unsafe or unavailable ones swapped, numbers kept sensible, warm-up
 * and cool-down added if missing. Returns { plan, changes } (changes are
 * short notes for the screen). Throws if nothing usable is left.
 */
export function vetPlan(raw, c, { today, prefs = {} } = {}) {
  const changes = []
  const sessions = []
  const maxSets = c.gentle ? 3 : 5
  for (const [si, s] of (raw?.sessions || []).slice(0, 6).entries()) {
    const used = new Set()
    const items = []
    for (const it of s.items || []) {
      let ex = EXERCISE_BY_ID[it.ex]
      if (!ex) {
        changes.push(`Left out a move the app doesn’t know (${String(it.ex).slice(0, 30)}).`)
        continue
      }
      if (!allowed(ex, c)) {
        const sub = substitute(ex.id, c, used)
        changes.push(sub ? `Swapped ${ex.name} for ${EXERCISE_BY_ID[sub].name} (${whyNot(ex, c)}).` : `Left out ${ex.name} (${whyNot(ex, c)}).`)
        if (!sub) continue
        ex = EXERCISE_BY_ID[sub]
      }
      if (used.has(ex.id)) continue
      used.add(ex.id)
      const phase = ['warmup', 'main', 'cooldown'].includes(it.phase) ? it.phase : ex.role === 'warmup' ? 'warmup' : ex.role === 'cooldown' ? 'cooldown' : 'main'
      const timed = ex.mode === 'time'
      const lo = clampInt(it.reps?.[0], 3, 30, ex.reps?.[0] ?? 8)
      const hi = clampInt(it.reps?.[1], lo, 30, Math.max(lo, ex.reps?.[1] ?? 12))
      items.push({
        ex: ex.id,
        phase,
        sets: clampInt(it.sets, 1, phase === 'main' ? maxSets : 2, phase === 'main' ? 3 : 1),
        reps: timed ? null : [lo, hi],
        secs: timed ? clampInt(it.secs || ex.secs, 10, 120, ex.secs) : null,
        rest: clampInt(it.rest, phase === 'main' ? 15 : 0, phase === 'main' ? 180 : 30, phase === 'main' ? 60 : 10),
        ...(it.note ? { note: String(it.note).slice(0, 160) } : {}),
      })
    }
    if (!items.some((x) => x.phase === 'main')) continue
    const kind = /upper/i.test(s.name || '') ? 'upper' : /lower/i.test(s.name || '') ? 'lower' : 'full'
    if (!items.some((x) => x.phase === 'warmup')) {
      const warm = WARMUPS[kind].filter((id) => allowed(EXERCISE_BY_ID[id], c) && !used.has(id)).slice(0, 2)
      items.unshift(...warm.map((id) => itemFor(EXERCISE_BY_ID[id], { prefs, c, sets: 1 })))
      if (warm.length) changes.push(`Added a warm-up to ${s.name || 'a session'}.`)
    }
    if (!items.some((x) => x.phase === 'cooldown')) {
      const cool = COOLDOWNS[kind].filter((id) => allowed(EXERCISE_BY_ID[id], c) && !used.has(id)).slice(0, 2)
      items.push(...cool.map((id) => itemFor(EXERCISE_BY_ID[id], { prefs, c, sets: 1 })))
    }
    // Warm-up first, cool-down last, whatever order it came in.
    const order = { warmup: 0, main: 1, cooldown: 2 }
    items.sort((a, b) => order[a.phase] - order[b.phase])
    sessions.push({ key: 'ABCDEF'[sessions.length], name: String(s.name || `Session ${'ABCDEF'[si]}`).slice(0, 60), focus: s.focus ? String(s.focus).slice(0, 120) : null, items: items.slice(0, 16) })
  }
  if (!sessions.length) throw new Error('That plan had nothing you can do with your kit and limits. Try again, or use the app’s own plan.')
  return {
    plan: {
      starts_on: today,
      weeks: clampInt(raw.weeks, 1, 8, 4),
      days_per_week: clampInt(raw.days_per_week, 1, 6, prefs.days || 3),
      title: String(raw.title || 'Plan from Mimi').slice(0, 120),
      summary: raw.summary ? String(raw.summary).slice(0, 800) : null,
      source: 'ai',
      sessions,
    },
    changes,
  }
}

/** The moves Mimi may choose from: only what this person can safely do. */
export function libraryFor(c) {
  return EXERCISES.filter((ex) => allowed(ex, c)).map((ex) => ({
    id: ex.id,
    name: ex.name,
    pattern: ex.pattern,
    role: ex.role,
    level: ex.level,
    ...(ex.load ? { load: ex.load === 'db' ? 'dumbbells' : 'machine' } : {}),
    ...(ex.mode === 'time' ? { secs: ex.secs } : { reps: ex.reps }),
    ...(ex.each ? { each_side: true } : {}),
  }))
}

/** A compact summary of guided sessions for Mimi (newest first). */
export function historyFor(workouts, { units = 'metric', limit = 12 } = {}) {
  return [...(workouts || [])]
    .filter((w) => Array.isArray(w.exercises) && w.exercises.some((x) => x.log?.length))
    .sort((a, b) => (a.log_date < b.log_date ? 1 : a.log_date > b.log_date ? -1 : 0))
    .slice(0, limit)
    .map((w) => ({
      date: w.log_date,
      session: w.session_key || undefined,
      minutes: Number(w.duration_min),
      effort_1to10: w.rpe ?? undefined,
      notes: w.notes || undefined,
      moves: w.exercises.map((x) => {
        const done = (x.log || []).filter((l) => !l.skip)
        const skipped = (x.log || []).length - done.length
        const sets = done.map((l) => (l.reps != null ? `${l.reps}${l.kg ? ` @ ${formatLoad(l.kg, units)}` : ''}` : `${Math.round(l.sec)}s`)).join(', ')
        return `${x.ex || x.name}: ${sets || 'skipped'}${skipped ? ` (${skipped} skipped)` : ''}`
      }),
    }))
}
