// The data engine: every store method, working on an in-memory copy of the
// user's data that is persisted to this device.
//
//   local mode -> the engine is the whole store.
//   cloud mode -> the engine is a mirror of Supabase. Reads never wait for the
//                 network; each write is reported through onWrite so sync.js
//                 can queue it and push it in the background.
//
// Pure: no browser or Supabase imports. Storage is injected so it runs in tests.

import { cleanConditions } from './calc.js'
import { timeMs as ms } from './dates.js'

export const PROFILE_FIELDS = [
  'display_name', 'sex', 'birth_year', 'height_cm', 'start_weight_kg', 'goal_weight_kg',
  'activity_level', 'weekly_rate_kg', 'units', 'day_start_hour',
  'calorie_target_override', 'protein_target_override', 'coach_notes', 'exercise_eatback_pct',
  // 0003: GLP-1 plan and water goal
  'glp1_med', 'glp1_name', 'glp1_dose', 'glp1_unit', 'glp1_frequency', 'glp1_started_on', 'water_target_ml',
  // 0004: profile photo
  'avatar',
  // 0005: health conditions (PCOS etc.)
  'conditions',
  // 0010: the workout buddy's setup answers (see cleanTrainingPrefs)
  'training_prefs',
]

// Local table -> Supabase table and the columns that are synced.
//   dated:   has log_date; routine syncs only fetch a recent window
//   perDay:  one row per day (unique on user_id + log_date)
//   requires: a newer migration whose absence shows up as a duplicate-key
//             error (sync names it instead of a raw database message)
//   recent:  only the newest N rows are kept on the device
//   migration: the file to run if the table is missing
//   quiet:   diagnostics, not the user's log: a row the server refuses is
//            dropped without an error message
export const TABLES = {
  foods: { remote: 'foods', cols: ['id', 'name', 'serving', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'created_at'] },
  entries: {
    remote: 'food_entries',
    cols: ['id', 'log_date', 'meal', 'name', 'serving', 'servings', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'source', 'food_id', 'created_at'],
    dated: true,
  },
  // Several a day since 0007 (weighed_at orders them; the trend uses each day's first).
  weights: { remote: 'weights', cols: ['id', 'log_date', 'weighed_at', 'weight_kg', 'note'], requires: 'supabase/migrations/0007_multiple_checkins.sql' },
  workouts: {
    remote: 'workouts',
    // source: 0006 (Apple Fitness imports); started_at to session_key: 0010 (guided sessions)
    cols: [
      'id', 'log_date', 'kind', 'name', 'duration_min', 'speed_kmh', 'incline_pct', 'distance_km', 'mode', 'activity', 'intensity', 'exercises',
      'calories_burned', 'calories_source', 'notes', 'source', 'created_at', 'started_at', 'ended_at', 'active_min', 'rpe', 'plan_id', 'session_key',
    ],
    dated: true,
    migration: 'supabase/migrations/0002_workouts.sql',
  },
  // The workout buddy's training blocks (one active at a time).
  plans: {
    remote: 'training_plans',
    cols: ['id', 'starts_on', 'weeks', 'days_per_week', 'title', 'summary', 'source', 'status', 'sessions', 'review', 'reviewed_at', 'created_at'],
    recent: 12,
    migration: 'supabase/migrations/0010_workout_buddy.sql',
  },
  doses: {
    remote: 'medication_doses',
    cols: ['id', 'log_date', 'taken_at', 'med', 'med_name', 'dose', 'unit', 'route', 'site', 'notes', 'created_at'],
    dated: true,
    migration: 'supabase/migrations/0003_glp1_checkins.sql',
  },
  daily_logs: {
    remote: 'daily_logs',
    // sleep_min, steps: 0009 (from Apple Health)
    cols: ['id', 'log_date', 'mood', 'energy', 'appetite', 'water_ml', 'symptoms', 'note', 'sleep_min', 'steps', 'updated_at'],
    dated: true,
    perDay: true,
    migration: 'supabase/migrations/0003_glp1_checkins.sql',
  },
  // Each mood check-in through the day; daily_logs.mood/energy mirror the latest.
  mood_logs: {
    remote: 'mood_logs',
    cols: ['id', 'log_date', 'logged_at', 'mood', 'energy', 'note', 'created_at'],
    dated: true,
    migration: 'supabase/migrations/0007_multiple_checkins.sql',
  },
  coach_messages: { remote: 'coach_messages', cols: ['id', 'role', 'content', 'created_at'], recent: 100 },
  insights: {
    remote: 'coach_insights',
    cols: ['id', 'log_date', 'headline', 'tips', 'fingerprint', 'dismissed', 'created_at'],
    recent: 30,
    migration: 'supabase/migrations/0004_avatar_mimi_checkins.sql',
  },
  // Searches that found nothing and AI estimates changed before logging: what
  // the built-in food list is missing.
  food_feedback: {
    remote: 'food_feedback',
    cols: ['id', 'kind', 'query', 'picked', 'name', 'serving', 'est_kcal', 'est_protein_g', 'est_carbs_g', 'est_fat_g', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'created_at'],
    recent: 300,
    migration: 'supabase/migrations/0009_sleep_steps_food_feedback.sql',
    quiet: true,
  },
}
export const TABLE_NAMES = Object.keys(TABLES)

export const emptyDb = () => ({ profile: null, entries: [], foods: [], weights: [], workouts: [], doses: [], daily_logs: [], mood_logs: [], coach_messages: [], insights: [], food_feedback: [], plans: [] })

// ---------- cleaning: the same rules the database enforces ----------

const SITE_IDS = new Set(['abdomen-ul', 'abdomen-ur', 'abdomen-ll', 'abdomen-lr', 'thigh-l', 'thigh-r', 'arm-l', 'arm-r'])
const MEAL_SET = new Set(['breakfast', 'lunch', 'dinner', 'snack'])
const SOURCE_SET = new Set(['manual', 'library', 'recent', 'ai', 'quick'])
const TIP_KINDS = new Set(['food', 'protein', 'water', 'move', 'weight', 'mood', 'dose', 'praise', 'rest'])

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))
// Non-negative number (the database rejects negatives), below the column's
// numeric(p, s) limit: numeric(7, 1) for calories, numeric(6, 1) for macros.
const pos = (v, max = 99999.9) => Math.min(max, Math.max(0, Number(v) || 0))
const kcal = (v) => pos(v, 999999.9)
const between = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const ACTIVITY_SET = new Set(['bodyweight', 'weights', 'hiit', 'skipping', 'mobility'])
const INTENSITY_SET = new Set(['light', 'moderate', 'hard'])
// Servings must be > 0 and <= 50 (table check constraint).
const servingsOf = (v) => Math.min(50, Math.max(0.01, Number(v ?? 1) || 1))
const clamp15 = (v) => (v == null || v === '' ? null : Math.max(1, Math.min(5, Math.round(Number(v)))))

// kind: 'treadmill' | 'home' | 'other' (0006: imported types such as cycling or
// swimming). An 'other' row still carries a valid at-home activity, which sync
// falls back to if the database hasn't had 0006 yet.
const KIND_SET = new Set(['treadmill', 'home', 'other'])
const CAL_SOURCE_SET = new Set(['estimate', 'manual', 'device'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const exerciseId = (v) => (/^[a-z0-9_]{2,40}$/.test(String(v ?? '')) ? String(v) : null)
const round1 = (v) => Math.round(v * 10) / 10

// One exercise of a home workout. Guided sessions add the library id and
// each set's reps, weight (kg), seconds of work and rest after it.
function cleanExercise(x) {
  const out = { name: String(x.name).slice(0, 80), sets: num(x.sets), reps: String(x.reps ?? '').slice(0, 20) }
  const id = exerciseId(x.ex)
  if (id) out.ex = id
  if (Array.isArray(x.log)) {
    out.log = x.log.slice(0, 20).map((l) =>
      l?.skip
        ? { skip: true }
        : {
            reps: num(l?.reps) == null ? null : between(Math.round(num(l.reps)), 0, 200),
            kg: num(l?.kg) > 0 ? Math.min(500, Math.round(num(l.kg) * 100) / 100) : null,
            sec: between(round1(num(l?.sec) || 0), 0, 3600),
            rest: between(round1(num(l?.rest) || 0), 0, 3600),
          },
    )
  }
  return out
}

function cleanWorkout(w) {
  const kind = KIND_SET.has(w.kind) ? w.kind : 'home'
  const treadmill = kind === 'treadmill'
  return {
    log_date: w.log_date,
    kind,
    name: String(w.name || (treadmill ? 'Treadmill' : kind === 'other' ? 'Workout' : 'Home workout')).slice(0, 120),
    // Within the table's check constraints: a row the server rejects is dropped by sync.
    duration_min: between(Math.round((Number(w.duration_min) > 0 ? Number(w.duration_min) : 1) * 10) / 10, 0.1, 600),
    speed_kmh: treadmill && num(w.speed_kmh) > 0 ? Math.min(25, Math.round(num(w.speed_kmh) * 10) / 10) || 0.1 : null,
    incline_pct: treadmill ? between(num(w.incline_pct) ?? 0, -5, 40) : null,
    distance_km: kind !== 'home' && num(w.distance_km) != null ? between(Math.round(num(w.distance_km) * 100) / 100, 0, 100) : null,
    mode: treadmill ? (w.mode === 'run' ? 'run' : 'walk') : null,
    activity: treadmill ? null : ACTIVITY_SET.has(w.activity) ? w.activity : 'bodyweight',
    intensity: treadmill ? null : INTENSITY_SET.has(w.intensity) ? w.intensity : 'moderate',
    exercises: kind !== 'home'
      ? []
      : (w.exercises || [])
          .filter((x) => x && String(x.name || '').trim())
          .slice(0, 30)
          .map(cleanExercise),
    calories_burned: Math.max(0, Math.min(5000, Math.round(Number(w.calories_burned) || 0))),
    calories_source: CAL_SOURCE_SET.has(w.calories_source) ? w.calories_source : 'estimate',
    notes: w.notes ? String(w.notes).slice(0, 1000) : null,
    source: w.source === 'apple' ? 'apple' : null,
    // 0010: guided sessions (also when an Apple import started)
    started_at: w.started_at ? appleTime(w.started_at) : null,
    ended_at: w.ended_at ? appleTime(w.ended_at) : null,
    active_min: num(w.active_min) == null ? null : between(round1(num(w.active_min)), 0, 600),
    rpe: num(w.rpe) > 0 ? between(Math.round(num(w.rpe)), 1, 10) : null,
    plan_id: UUID.test(String(w.plan_id ?? '')) ? String(w.plan_id) : null,
    session_key: w.session_key ? String(w.session_key).slice(0, 8) : null,
  }
}

// ---------- the workout buddy ----------
// Keys must match src/data/exercises.js (KIT) and the setup screen (Buddy.jsx).
export const TRAINING_KIT = ['dumbbells', 'chair', 'rope', 'high_pulley', 'low_pulley', 'chest_press', 'pec_deck', 'leg_ext', 'leg_curl', 'leg_press']
export const TRAINING_LIMITS = ['knees', 'back', 'shoulders', 'wrists', 'floor']
export const TRAINING_GOALS = ['lose_fat', 'strength', 'fitness', 'move_more']
export const TRAINING_LEVELS = ['new', 'some', 'regular']
// The health check's questions (Buddy.jsx); any "yes" means a gentle plan and seeing a doctor first.
export const SCREEN_FLAGS = ['heart', 'chest_pain', 'dizzy', 'bp', 'pregnant', 'joint', 'surgery']

const onlyFrom = (v, allowed) => [...new Set((Array.isArray(v) ? v : []).filter((x) => allowed.includes(x)))]

/** The buddy's setup answers, cleaned (null clears them). */
export function cleanTrainingPrefs(p) {
  if (!p || typeof p !== 'object') return null
  const at = isoTime(p.screen?.at)
  return {
    v: 1,
    kit: onlyFrom(p.kit, TRAINING_KIT),
    days: between(Math.round(num(p.days) ?? 3), 1, 6),
    minutes: between(Math.round(num(p.minutes) ?? 30), 10, 90),
    goal: TRAINING_GOALS.includes(p.goal) ? p.goal : 'lose_fat',
    level: TRAINING_LEVELS.includes(p.level) ? p.level : 'new',
    quiet: !!p.quiet,
    limits: onlyFrom(p.limits, TRAINING_LIMITS),
    db_max_kg: num(p.db_max_kg) > 0 ? Math.min(100, Math.round(num(p.db_max_kg) * 2) / 2) : null,
    notes: p.notes && String(p.notes).trim() ? String(p.notes).trim().slice(0, 300) : null,
    screen: at ? { at, flags: onlyFrom(p.screen.flags, SCREEN_FLAGS) } : null,
  }
}

const PHASES = new Set(['warmup', 'main', 'cooldown'])
const SESSION_KEYS = 'ABCDEF'

function cleanPlanItem(it) {
  const ex = exerciseId(it?.ex)
  if (!ex) return null
  const secs = num(it.secs) > 0 ? between(Math.round(num(it.secs)), 5, 600) : null
  const r = Array.isArray(it.reps) ? it.reps.map((v) => between(Math.round(num(v) || 0), 1, 100)) : null
  const reps = secs ? null : r?.length === 2 ? [Math.min(r[0], r[1]), Math.max(r[0], r[1])] : [8, 12]
  const out = {
    ex,
    phase: PHASES.has(it.phase) ? it.phase : 'main',
    sets: between(Math.round(num(it.sets) || 1), 1, 8),
    reps,
    secs,
    rest: between(Math.round(num(it.rest) ?? 60), 0, 300),
  }
  if (it.note && String(it.note).trim()) out.note = String(it.note).trim().slice(0, 160)
  return out
}

function cleanPlan(p) {
  if (!isDate(p.starts_on)) throw new Error('Pick a start date for the plan.')
  const sessions = (Array.isArray(p.sessions) ? p.sessions : [])
    .slice(0, SESSION_KEYS.length)
    .map((x, i) => ({
      key: SESSION_KEYS.includes(x?.key) && x.key.length === 1 ? x.key : SESSION_KEYS[i],
      name: String(x?.name || `Session ${SESSION_KEYS[i]}`).slice(0, 60),
      focus: x?.focus ? String(x.focus).slice(0, 120) : null,
      items: (Array.isArray(x?.items) ? x.items : []).map(cleanPlanItem).filter(Boolean).slice(0, 16),
    }))
    .filter((x) => x.items.length)
  if (!sessions.length) throw new Error('A plan needs at least one session with exercises in it.')
  return {
    starts_on: p.starts_on,
    weeks: between(Math.round(num(p.weeks) ?? 4), 1, 8),
    days_per_week: between(Math.round(num(p.days_per_week) ?? 3), 1, 6),
    title: String(p.title || 'Training plan').trim().slice(0, 120) || 'Training plan',
    summary: p.summary ? String(p.summary).slice(0, 800) : null,
    source: p.source === 'ai' ? 'ai' : 'rules',
    status: p.status === 'ended' ? 'ended' : 'active',
    sessions,
    review: p.review ? String(p.review).slice(0, 800) : null,
    reviewed_at: isoTime(p.reviewed_at),
  }
}

// '2026-11-02 07:05:12 -0500' -> ISO, so imported workouts sort by when they happened.
function appleTime(s) {
  const t = Date.parse(String(s).replace(' ', 'T').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2'))
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

function cleanDose(d, nowIso) {
  const oral = d.route === 'oral'
  return {
    log_date: d.log_date,
    taken_at: d.taken_at || nowIso,
    med: String(d.med || 'other').slice(0, 40),
    med_name: String(d.med_name || 'GLP-1').slice(0, 80),
    dose: Math.max(0.01, Math.min(1000, Number(d.dose) || 0.01)),
    unit: d.unit === 'mcg' ? 'mcg' : 'mg',
    route: oral ? 'oral' : 'injection',
    site: !oral && SITE_IDS.has(d.site) ? d.site : null,
    notes: d.notes ? String(d.notes).slice(0, 500) : null,
  }
}

// Only the fields present in the patch, so a partial update never wipes the rest.
function cleanDaily(patch) {
  const out = {}
  if ('mood' in patch) out.mood = clamp15(patch.mood)
  if ('energy' in patch) out.energy = clamp15(patch.energy)
  if ('appetite' in patch) out.appetite = clamp15(patch.appetite)
  if ('water_ml' in patch) out.water_ml = Math.max(0, Math.min(15000, Math.round(Number(patch.water_ml) || 0)))
  if ('symptoms' in patch) out.symptoms = [...new Set((patch.symptoms || []).map((x) => String(x).slice(0, 40)))].slice(0, 20)
  if ('note' in patch) out.note = patch.note ? String(patch.note).slice(0, 1000) : null
  // From Apple Health: null when there's no figure for the day.
  if ('sleep_min' in patch) out.sleep_min = patch.sleep_min == null || patch.sleep_min === '' ? null : Math.max(0, Math.min(1440, Math.round(Number(patch.sleep_min) || 0)))
  if ('steps' in patch) out.steps = patch.steps == null || patch.steps === '' ? null : Math.max(0, Math.min(200000, Math.round(Number(patch.steps) || 0)))
  return out
}

const FEEDBACK_KINDS = new Set(['search_miss', 'ai_correction'])
const text200 = (v) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, 200))
const optKcal = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : kcal(v))
const optG = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : pos(v))

function cleanFeedback(f) {
  if (!FEEDBACK_KINDS.has(f.kind)) throw new Error('Unknown feedback')
  return {
    kind: f.kind,
    query: text200(f.query),
    picked: text200(f.picked),
    name: text200(f.name),
    serving: text200(f.serving),
    est_kcal: optKcal(f.est_kcal),
    est_protein_g: optG(f.est_protein_g),
    est_carbs_g: optG(f.est_carbs_g),
    est_fat_g: optG(f.est_fat_g),
    kcal: optKcal(f.kcal),
    protein_g: optG(f.protein_g),
    carbs_g: optG(f.carbs_g),
    fat_g: optG(f.fat_g),
  }
}
const sameWords = (a, b) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b || '').trim().toLowerCase().replace(/\s+/g, ' ')

function cleanInsight(i) {
  return {
    log_date: i.log_date,
    headline: String(i.headline || 'Check-in').slice(0, 200),
    tips: (Array.isArray(i.tips) ? i.tips : [])
      .filter((t) => t && String(t.text || '').trim())
      .slice(0, 3)
      .map((t) => ({ text: String(t.text).slice(0, 300), kind: TIP_KINDS.has(t.kind) ? t.kind : 'food' })),
    fingerprint: i.fingerprint ? String(i.fingerprint).slice(0, 200) : null,
  }
}

export function pickProfile(p) {
  const out = {}
  for (const k of PROFILE_FIELDS) if (k in p) out[k] = p[k] === '' ? null : p[k]
  if ('conditions' in out) out.conditions = cleanConditions(out.conditions, out.sex ?? p.sex)
  if ('training_prefs' in out) out.training_prefs = cleanTrainingPrefs(out.training_prefs)
  return out
}

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))

// A valid timestamp as ISO, or null.
const isoTime = (v) => {
  const t = v == null || v === '' ? NaN : Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

function cleanWeight({ log_date, weight_kg, note, weighed_at }) {
  const kg = Math.round(Number(weight_kg) * 100) / 100
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(log_date || ''))) throw new Error('Pick a date for the weigh-in.')
  if (!(kg >= 30 && kg <= 350)) throw new Error('Enter a realistic weight.')
  const n = note == null ? '' : String(note).trim().slice(0, 300)
  return { log_date, weighed_at: isoTime(weighed_at), weight_kg: kg, note: n || null }
}

function cleanMood({ mood, energy, note, logged_at }, nowIso) {
  const m = clamp15(mood)
  if (m == null) throw new Error('Pick a mood.')
  const n = note == null ? '' : String(note).trim().slice(0, 300)
  return { mood: m, energy: clamp15(energy), note: n || null, logged_at: isoTime(logged_at) || nowIso }
}

function cleanEntry(e) {
  return {
    log_date: e.log_date,
    meal: MEAL_SET.has(e.meal) ? e.meal : 'snack',
    name: String(e.name || 'Food').slice(0, 200),
    serving: e.serving || null,
    servings: servingsOf(e.servings),
    calories: kcal(e.calories),
    protein_g: pos(e.protein_g),
    carbs_g: pos(e.carbs_g),
    fat_g: pos(e.fat_g),
    source: SOURCE_SET.has(e.source) ? e.source : 'manual',
    food_id: e.food_id && !String(e.food_id).includes(':') ? e.food_id : null,
  }
}

// Only the editable fields of an entry, cleaned the same way as a new one.
function cleanEntryPatch(p) {
  const out = {}
  if ('name' in p) out.name = String(p.name || 'Food').slice(0, 200)
  if ('meal' in p && MEAL_SET.has(p.meal)) out.meal = p.meal
  if ('servings' in p) out.servings = servingsOf(p.servings)
  for (const k of ['calories', 'protein_g', 'carbs_g', 'fat_g']) if (k in p) out[k] = k === 'calories' ? kcal(p[k]) : pos(p[k])
  return out
}

function cleanFood(f) {
  return {
    name: String(f.name || 'Food').slice(0, 200),
    serving: f.serving || null,
    calories: kcal(f.calories),
    protein_g: pos(f.protein_g),
    carbs_g: pos(f.carbs_g),
    fat_g: pos(f.fat_g),
  }
}

function dedupeRecent(entries, limit) {
  const seen = new Set()
  const out = []
  for (const e of entries) {
    const key = `${e.name.toLowerCase()}|${e.calories}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: `recent:${e.id}`,
      name: e.name,
      serving: e.serving,
      calories: e.calories,
      protein_g: e.protein_g,
      carbs_g: e.carbs_g,
      fat_g: e.fat_g,
      food_id: e.food_id,
      recent: true,
    })
    if (out.length >= limit) break
  }
  return out
}

export function remapEntries(entries = [], foodIds = new Map()) {
  return entries.map((e) => ({ ...e, food_id: e.food_id ? foodIds.get(e.food_id) ?? null : null }))
}

// Rows get their id on the device, so they can be created offline. Postgres
// needs real UUIDs, hence the fallback for browsers without randomUUID.
export function newId() {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const byCreated = (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)
const byDate = (a, b) => (a.log_date < b.log_date ? -1 : a.log_date > b.log_date ? 1 : 0)
// Weigh-ins: by day, then by time (older rows without a time come first).
// Times are compared as instants (ms): Supabase sends '+00:00', the device writes 'Z'.
const byWeighed = (a, b) => byDate(a, b) || ms(a.weighed_at) - ms(b.weighed_at)
const byLogged = (a, b) => byDate(a, b) || ms(a.logged_at) - ms(b.logged_at)
const byTakenDesc = (a, b) => (a.taken_at < b.taken_at ? 1 : a.taken_at > b.taken_at ? -1 : 0)
const copy = (row) => (row ? { ...row } : row)

/**
 * @param {object} o
 * @param {object} [o.initial]   a previously saved database
 * @param {(db:object)=>void} o.persist  save the database; may throw
 * @param {(table:string, kind:'upsert'|'delete'|'clear', id?:string)=>void} [o.onWrite]
 * @param {string} [o.profileId]
 */
export function createEngine({ initial, persist, onWrite = () => {}, profileId = 'local', now = () => new Date().toISOString() }) {
  let db = { ...emptyDb(), ...(initial || {}) }
  for (const t of TABLE_NAMES) if (!Array.isArray(db[t])) db[t] = []

  const save = () => persist(db)
  const wrote = (table, kind, id) => onWrite(table, kind, id)
  const find = (table, id, what) => {
    const row = db[table].find((x) => x.id === id)
    if (!row) throw new Error(`${what} not found`)
    return row
  }
  const remove = (table, id) => {
    db[table] = db[table].filter((x) => x.id !== id)
    wrote(table, 'delete', id)
    save()
  }

  // Point the day's daily_logs mood/energy at its latest mood check-in.
  const syncDailyMood = (log_date) => {
    const latest = db.mood_logs.filter((m) => m.log_date === log_date).sort(byLogged).pop()
    let row = db.daily_logs.find((l) => l.log_date === log_date)
    const mood = latest?.mood ?? null
    const energy = latest?.energy ?? null
    if (!row) {
      if (mood == null) return
      row = { id: newId(), log_date, mood: null, energy: null, appetite: null, water_ml: 0, symptoms: [], note: null }
      db.daily_logs.push(row)
    }
    if (row.mood === mood && row.energy === energy) return
    Object.assign(row, { mood, energy, updated_at: now() })
    wrote('daily_logs', 'upsert', row.id)
  }

  // The day's check-in row, created if needed, with the patch applied (not saved yet).
  const upsertDaily = (log_date, patch) => {
    if (!isDate(log_date)) throw new Error('Pick a date for the check-in.')
    let row = db.daily_logs.find((l) => l.log_date === log_date)
    if (!row) {
      row = { id: newId(), log_date, mood: null, energy: null, appetite: null, water_ml: 0, symptoms: [], note: null }
      db.daily_logs.push(row)
    }
    Object.assign(row, cleanDaily(patch), { updated_at: now() })
    wrote('daily_logs', 'upsert', row.id)
    return row
  }

  const api = {
    /** The live database object (sync.js merges server rows into it). */
    get db() {
      return db
    },
    save,

    async getProfile() {
      return copy(db.profile)
    },
    async saveProfile(p) {
      db.profile = { ...(db.profile || {}), ...pickProfile(p), id: profileId, updated_at: now() }
      wrote('profile', 'upsert', 'profile')
      save()
      return copy(db.profile)
    },

    async listEntries(from, to) {
      return db.entries.filter((e) => e.log_date >= from && e.log_date <= to).sort(byCreated).map(copy)
    },
    async addEntries(entries) {
      const stamp = Date.parse(now())
      // One millisecond apart so a batch keeps its order when sorted by time.
      const rows = entries.map((e, i) => ({ ...cleanEntry(e), id: newId(), created_at: new Date(stamp + i).toISOString() }))
      db.entries.push(...rows)
      for (const r of rows) wrote('entries', 'upsert', r.id)
      save()
      return rows.map(copy)
    },
    async updateEntry(id, patch) {
      const e = find('entries', id, 'Entry')
      Object.assign(e, cleanEntryPatch(patch))
      wrote('entries', 'upsert', id)
      save()
      return copy(e)
    },
    async deleteEntry(id) {
      remove('entries', id)
    },
    /**
     * Undo a delete: put entries back with their own id and time, so they
     * return to the same place in the day (and sync as the same rows).
     * Any that are still here are left alone.
     */
    async restoreEntries(list) {
      const have = new Set(db.entries.map((e) => e.id))
      const rows = []
      for (const e of list || []) {
        if (!e?.id || have.has(e.id) || String(e.id).includes(':') || !isDate(e.log_date)) continue
        const row = { ...cleanEntry(e), id: e.id, created_at: isoTime(e.created_at) || now() }
        db.entries.push(row)
        have.add(row.id)
        rows.push(row)
        wrote('entries', 'upsert', row.id)
      }
      if (rows.length) save()
      return rows.map(copy)
    },
    async listRecentFoods(limit = 30) {
      const rows = [...db.entries].sort((a, b) => byCreated(b, a)).slice(0, 300)
      return dedupeRecent(rows, limit)
    },

    async listFoods() {
      return [...db.foods].sort((a, b) => a.name.localeCompare(b.name)).map(copy)
    },
    async saveFood(f) {
      const existing = f.id && db.foods.find((x) => x.id === f.id)
      const row = existing || { id: newId(), created_at: now() }
      Object.assign(row, cleanFood(f))
      if (!existing) db.foods.push(row)
      wrote('foods', 'upsert', row.id)
      save()
      return copy(row)
    },
    async deleteFood(id) {
      // The database clears food_id on entries that pointed at this food.
      for (const e of db.entries) if (e.food_id === id) e.food_id = null
      remove('foods', id)
    },

    async listWeights() {
      return [...db.weights].sort(byWeighed).map(copy)
    },
    // Any number a day, each with its own time (now, unless given).
    async addWeight(input) {
      const row = cleanWeight(input)
      const w = { id: newId(), ...row, weighed_at: row.weighed_at || now() }
      db.weights.push(w)
      wrote('weights', 'upsert', w.id)
      save()
      return copy(w)
    },
    async updateWeight(id, input) {
      const row = cleanWeight(input)
      const w = find('weights', id, 'Weigh-in')
      // Keep the time it already had when the edit doesn't give one (and stays on the same day).
      Object.assign(w, row, { weighed_at: row.weighed_at || (row.log_date === w.log_date ? w.weighed_at : null) || null })
      wrote('weights', 'upsert', id)
      save()
      return copy(w)
    },
    async deleteWeight(id) {
      remove('weights', id)
    },

    async listWorkouts(from, to) {
      return db.workouts.filter((w) => w.log_date >= from && w.log_date <= to).sort(byCreated).map(copy)
    },
    async addWorkout(w) {
      const row = { ...cleanWorkout(w), id: newId(), created_at: now() }
      db.workouts.push(row)
      wrote('workouts', 'upsert', row.id)
      save()
      return copy(row)
    },
    async updateWorkout(id, w) {
      const row = find('workouts', id, 'Workout')
      const { log_date, ...patch } = cleanWorkout(w)
      Object.assign(row, patch)
      wrote('workouts', 'upsert', id)
      save()
      return copy(row)
    },
    async deleteWorkout(id) {
      remove('workouts', id)
    },
    /** Undo a delete: the workout comes back with its own id, time and source (an Apple import stays one). */
    async restoreWorkout(w) {
      if (!w?.id || !isDate(w.log_date)) throw new Error('Nothing to restore')
      const existing = db.workouts.find((x) => x.id === w.id)
      if (existing) return copy(existing)
      const row = { ...cleanWorkout(w), id: String(w.id), created_at: isoTime(w.created_at) || now() }
      db.workouts.push(row)
      wrote('workouts', 'upsert', row.id)
      save()
      return copy(row)
    },
    /**
     * Log a saved workout again on another day: same type, time and calories,
     * as the user's own entry (not an Apple import any more).
     */
    async repeatWorkout(id, log_date) {
      const src = find('workouts', id, 'Workout')
      const row = {
        ...cleanWorkout({
          ...src, log_date, source: null, calories_source: src.calories_source === 'device' ? 'manual' : src.calories_source,
          // A copy on another day isn't that session: no clock times or plan link.
          started_at: null, ended_at: null, plan_id: null, session_key: null,
        }),
        id: newId(),
        created_at: now(),
      }
      db.workouts.push(row)
      wrote('workouts', 'upsert', row.id)
      save()
      return copy(row)
    },
    /**
     * Add workouts that carry their own id (Apple Fitness imports use a stable
     * id per workout), skipping any already here. Returns { added, skipped }.
     */
    async importWorkouts(list) {
      const have = new Set(db.workouts.map((w) => w.id))
      let added = 0
      for (const w of list || []) {
        if (!w?.id || !w.log_date || have.has(w.id)) continue
        const row = { ...cleanWorkout(w), id: String(w.id), created_at: w.started_at ? appleTime(w.started_at) || now() : now() }
        db.workouts.push(row)
        have.add(row.id)
        wrote('workouts', 'upsert', row.id)
        added++
      }
      if (added) save()
      return { added, skipped: (list?.length || 0) - added }
    },

    // The workout buddy's training plans: the newest active one is the plan.
    async listPlans() {
      return [...db.plans].sort((a, b) => byCreated(b, a)).map(copy)
    },
    async activePlan() {
      return copy([...db.plans].filter((x) => x.status === 'active').sort(byCreated).pop() || null)
    },
    /** A new plan becomes the active one; any other active plan ends. */
    async savePlan(p) {
      const row = { ...cleanPlan({ ...p, status: 'active' }), id: newId(), created_at: now() }
      for (const old of db.plans) {
        if (old.status !== 'active') continue
        old.status = 'ended'
        wrote('plans', 'upsert', old.id)
      }
      db.plans = [...db.plans, row].sort(byCreated).slice(-TABLES.plans.recent)
      wrote('plans', 'upsert', row.id)
      save()
      return copy(row)
    },
    async updatePlan(id, patch) {
      const row = find('plans', id, 'Plan')
      Object.assign(row, cleanPlan({ ...row, ...patch }))
      wrote('plans', 'upsert', id)
      save()
      return copy(row)
    },
    async endPlan(id) {
      const row = find('plans', id, 'Plan')
      row.status = 'ended'
      wrote('plans', 'upsert', id)
      save()
      return copy(row)
    },

    // GLP-1 doses
    async listDoses(from, to) {
      return db.doses.filter((d) => d.log_date >= from && d.log_date <= to).sort(byTakenDesc).map(copy)
    },
    async listRecentDoses(limit = 12) {
      return [...db.doses].sort(byTakenDesc).slice(0, limit).map(copy)
    },
    async addDose(d) {
      const row = { ...cleanDose(d, now()), id: newId(), created_at: now() }
      db.doses.push(row)
      wrote('doses', 'upsert', row.id)
      save()
      return copy(row)
    },
    async updateDose(id, d) {
      const row = find('doses', id, 'Dose')
      Object.assign(row, cleanDose(d, now()))
      wrote('doses', 'upsert', id)
      save()
      return copy(row)
    },
    async deleteDose(id) {
      remove('doses', id)
    },

    // Daily check-in: mood, energy, appetite, water, symptoms (one row per day)
    async listDailyLogs(from, to) {
      return db.daily_logs.filter((l) => l.log_date >= from && l.log_date <= to).sort(byDate).map(copy)
    },
    async saveDailyLog(log_date, patch) {
      const row = upsertDaily(log_date, patch)
      save()
      return copy(row)
    },
    /**
     * Add (or take off) water on top of whatever the day holds now, so taps
     * from two places, or a sync in between, never overwrite each other.
     */
    async addWater(log_date, ml) {
      const have = Number(db.daily_logs.find((l) => l.log_date === log_date)?.water_ml) || 0
      const row = upsertDaily(log_date, { water_ml: have + (Number(ml) || 0) })
      save()
      return copy(row)
    },
    /**
     * Sleep and steps for many days at once (an Apple Health import), saved
     * once. Only the figures given are changed, so a day's water and mood
     * stay as they are, and importing the same export again changes nothing.
     * days: [{ log_date, sleep_min?, steps? }]. Returns how many days changed.
     */
    async saveDailyHealth(days) {
      let changed = 0
      for (const d of days || []) {
        if (!d || !isDate(d.log_date)) continue
        const patch = {}
        if (d.sleep_min != null) patch.sleep_min = d.sleep_min
        if (d.steps != null) patch.steps = d.steps
        const clean = cleanDaily(patch)
        const have = db.daily_logs.find((l) => l.log_date === d.log_date)
        if (!Object.keys(clean).length || (have && Object.entries(clean).every(([k, v]) => have[k] === v))) continue
        upsertDaily(d.log_date, clean)
        changed++
      }
      if (changed) save()
      return changed
    },

    // Mood check-ins: as many a day as you like. The day's daily_logs row
    // keeps the latest mood and energy, which is what the rest of the app reads.
    async listMoods(from, to) {
      return db.mood_logs.filter((m) => m.log_date >= from && m.log_date <= to).sort(byLogged).map(copy)
    },
    async addMood(log_date, input) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(log_date || ''))) throw new Error('Pick a date for the check-in.')
      const clean = cleanMood(input, now())
      const daily = db.daily_logs.find((l) => l.log_date === log_date)
      // A day logged before moods could repeat: its one mood becomes the first
      // check-in, with the daily row's id (the 0007 migration does the same).
      // Its time is unknown (updated_at moves with every water tap), so it goes
      // just before this one at the latest: the new check-in is the latest.
      if (daily?.mood && !db.mood_logs.some((m) => m.log_date === log_date || m.id === daily.id)) {
        const before = ms(clean.logged_at) - 60e3
        const at = Math.min(ms(daily.updated_at) || before, before)
        const legacy = { id: daily.id, log_date, logged_at: new Date(at).toISOString(), mood: daily.mood, energy: daily.energy ?? null, note: null, created_at: now() }
        db.mood_logs.push(legacy)
        wrote('mood_logs', 'upsert', legacy.id)
      }
      const row = { id: newId(), log_date, ...clean, created_at: now() }
      db.mood_logs.push(row)
      wrote('mood_logs', 'upsert', row.id)
      syncDailyMood(log_date)
      save()
      return copy(row)
    },
    async deleteMood(id) {
      const row = find('mood_logs', id, 'Check-in')
      db.mood_logs = db.mood_logs.filter((x) => x.id !== id)
      wrote('mood_logs', 'delete', id)
      syncDailyMood(row.log_date)
      save()
    },

    async listCoachMessages(limit = 60) {
      return [...db.coach_messages].sort(byCreated).slice(-limit).map(copy)
    },
    async addCoachMessage({ role, content }) {
      const m = { id: newId(), role, content, created_at: now() }
      db.coach_messages.push(m)
      wrote('coach_messages', 'upsert', m.id)
      save()
      return copy(m)
    },
    async clearCoachMessages() {
      db.coach_messages = []
      wrote('coach_messages', 'clear')
      save()
    },

    // Mimi's check-ins (AI recommendations every few hours)
    async latestInsight() {
      return copy([...db.insights].sort(byCreated).pop() || null)
    },
    async listInsights(limit = 6) {
      return [...db.insights].sort(byCreated).slice(-limit).reverse().map(copy)
    },
    async addInsight(i) {
      const row = { ...cleanInsight(i), id: newId(), dismissed: false, created_at: now() }
      db.insights = [...db.insights, row].sort(byCreated).slice(-30)
      wrote('insights', 'upsert', row.id)
      save()
      return copy(row)
    },
    async dismissInsight(id) {
      const row = db.insights.find((x) => x.id === id)
      if (!row) return
      row.dismissed = true
      wrote('insights', 'upsert', id)
      save()
    },

    // What the food list is missing (see TABLES.food_feedback).
    async listFoodFeedback(limit = 300) {
      return [...db.food_feedback].sort((a, b) => byCreated(b, a)).slice(0, limit).map(copy)
    },
    /**
     * Note a missed search or a corrected AI estimate. The same search twice in
     * a day is noted once (the online pick, if any, is added to it).
     */
    async logFoodFeedback(input) {
      const clean = cleanFeedback(input)
      const at = now()
      if (clean.kind === 'search_miss') {
        const same = db.food_feedback.find((f) => f.kind === 'search_miss' && sameWords(f.query, clean.query) && String(f.created_at).slice(0, 10) === at.slice(0, 10))
        if (same) {
          if (!clean.picked || same.picked === clean.picked) return copy(same)
          same.picked = clean.picked
          wrote('food_feedback', 'upsert', same.id)
          save()
          return copy(same)
        }
      }
      const row = { ...clean, id: newId(), created_at: at }
      db.food_feedback = [...db.food_feedback, row].sort(byCreated).slice(-300)
      wrote('food_feedback', 'upsert', row.id)
      save()
      return copy(row)
    },

    async getAiUsage() {
      return null
    },
    // Notes written for this person's big awards live in the account (see db.js).
    async listAwardNotes() {
      return []
    },

    async exportAll() {
      const out = { app: 'loseitandloveit', version: 1, exported_at: now(), profile: copy(db.profile) }
      for (const t of TABLE_NAMES) out[t] = db[t].map(copy)
      return out
    },
    // Restoring the same backup twice (or onto the account it came from) adds
    // nothing new: a row is skipped when its id, or its content and time, is
    // already here. Original times are kept, so a day's order survives.
    async importAll(data) {
      if (data.profile) await api.saveProfile(data.profile)
      const keep = (v) => isoTime(v) || now()
      // Foods first: entries must point at the saved food's id here.
      const foodKey = (f) => `${String(f.name || '').trim().toLowerCase()}|${Number(f.calories) || 0}`
      const foodsByKey = new Map(db.foods.map((f) => [foodKey(f), f.id]))
      const foodIds = new Map()
      for (const f of data.foods || []) {
        if (!f) continue
        let id = db.foods.some((x) => x.id === f.id) ? f.id : foodsByKey.get(foodKey(cleanFood(f)))
        if (!id) {
          const row = { ...cleanFood(f), id: newId(), created_at: keep(f.created_at) }
          db.foods.push(row)
          wrote('foods', 'upsert', row.id)
          foodsByKey.set(foodKey(row), (id = row.id))
        }
        if (f.id) foodIds.set(f.id, id)
      }
      // Entries, workouts and doses: skip what's already here.
      const addRows = (table, list, clean, keyOf) => {
        const ids = new Set(db[table].map((r) => r.id))
        const keys = new Set(db[table].map(keyOf))
        for (const raw of list || []) {
          if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(String(raw.log_date || '')) || ids.has(raw.id)) continue
          const row = { ...clean(raw), id: newId(), created_at: keep(raw.created_at) }
          const k = keyOf(row)
          if (keys.has(k)) continue
          keys.add(k)
          db[table].push(row)
          wrote(table, 'upsert', row.id)
        }
      }
      addRows('entries', remapEntries(data.entries, foodIds), cleanEntry, (e) => `${e.log_date}|${e.name}|${Number(e.calories)}|${Number(e.servings)}|${ms(e.created_at)}`)
      addRows('workouts', data.workouts, cleanWorkout, (w) => `${w.log_date}|${w.kind}|${w.name}|${Number(w.duration_min)}|${ms(w.created_at)}`)
      addRows('doses', data.doses, (d) => cleanDose(d, now()), (d) => `${d.log_date}|${ms(d.taken_at)}|${Number(d.dose)}|${d.med}`)
      // Weigh-ins already here (same day, weight and time) aren't added twice.
      const weightKey = (w) => `${w.log_date}|${Number(w.weight_kg)}|${ms(w.weighed_at)}`
      const haveWeight = new Set(db.weights.map(weightKey))
      for (const w of data.weights || []) {
        let clean
        try {
          clean = cleanWeight(w)
        } catch {
          continue // a bad row in an old backup shouldn't stop the rest
        }
        if (haveWeight.has(weightKey(clean))) continue
        haveWeight.add(weightKey(clean))
        const row = { id: newId(), ...clean }
        db.weights.push(row)
        wrote('weights', 'upsert', row.id)
      }
      // Check-ins: one row a day. A year of them is saved once, not once a row.
      for (const l of data.daily_logs || []) if (l && isDate(l.log_date)) upsertDaily(l.log_date, l)
      const moodKey = (m) => `${m.log_date}|${ms(m.logged_at)}|${m.mood}`
      const haveMood = new Set(db.mood_logs.map(moodKey))
      const moodDays = new Set()
      for (const m of data.mood_logs || []) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m?.log_date || ''))) continue
        let row
        try {
          row = { id: newId(), log_date: m.log_date, ...cleanMood(m, now()), created_at: now() }
        } catch {
          continue // a bad row in an old backup shouldn't stop the rest
        }
        if (haveMood.has(moodKey(row))) continue
        haveMood.add(moodKey(row))
        db.mood_logs.push(row)
        wrote('mood_logs', 'upsert', row.id)
        moodDays.add(row.log_date)
      }
      for (const d of moodDays) syncDailyMood(d)
      // Training plans: added once (same start, title and time), and only one stays active.
      const planKey = (x) => `${x.starts_on}|${x.title}|${ms(x.created_at)}`
      const havePlans = new Set(db.plans.map(planKey))
      for (const raw of data.plans || []) {
        let row
        try {
          row = { ...cleanPlan(raw || {}), id: newId(), created_at: keep(raw.created_at) }
        } catch {
          continue // a bad row in an old backup shouldn't stop the rest
        }
        if (havePlans.has(planKey(row))) continue
        if (row.status === 'active' && db.plans.some((x) => x.status === 'active')) row.status = 'ended'
        db.plans.push(row)
        havePlans.add(planKey(row))
        wrote('plans', 'upsert', row.id)
      }
      save()
    },

    /** Forget everything on this device. */
    reset() {
      db = emptyDb()
    },
  }
  return api
}
