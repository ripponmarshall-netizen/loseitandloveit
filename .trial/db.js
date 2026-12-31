// Trial copy: made-up person, made-up days, kept in memory only.
import { createEngine } from '@app/lib/engine.js'
import { addDays, logicalToday } from '@app/lib/dates.js'

const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
const today = logicalToday(0, new Date())
const at = (d, h, m = 0) => new Date(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).toISOString()
let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const wobble = (i, k) => Math.sin(i * 12.9898 + k * 78.233) // the same every time

const MEALS = {
  breakfast: [['Cornmeal porridge', '1 bowl', 310, 9, 55, 6], ['Ackee and saltfish, 1 dumpling', '1 plate', 430, 24, 32, 23], ['Oats with banana', '1 bowl', 340, 12, 60, 6]],
  lunch: [['Chicken, rice and peas', '1 plate', 610, 42, 68, 17], ['Tuna salad sandwich', '1 sandwich', 420, 29, 40, 15], ['Callaloo and boiled banana', '1 plate', 360, 10, 62, 9]],
  dinner: [['Steamed fish and okra', '1 plate', 480, 44, 36, 16], ['Curry chicken, small rice', '1 plate', 560, 40, 50, 20], ['Pepper pot soup', '1 bowl', 390, 24, 40, 14]],
  snack: [['Otaheite apple', '2 fruits', 110, 1, 27, 0], ['Greek yoghurt', '1 tub', 140, 15, 12, 4], ['Plantain chips', '1 bag', 160, 1, 19, 9]],
}
const HOUR = { breakfast: 7, lunch: 12, dinner: 18, snack: 15 }

function seed() {
  const s = { foods: [], entries: [], weights: [], workouts: [], doses: [], daily_logs: [], mood_logs: [], coach_messages: [], insights: [], food_feedback: [], plans: [] }
  for (let i = 80; i >= 0; i--) {
    const d = addDays(today, -i)
    if (i && i % 17 === 5) continue // a day missed now and then
    const weekend = [0, 6].includes(new Date(`${d}T12:00:00`).getDay())
    for (const meal of Object.keys(MEALS)) {
      if (i === 0 && meal === 'dinner' && !q.has('full')) continue
      const [name, serving, calories, protein_g, carbs_g, fat_g] = MEALS[meal][(i === 0 ? 1 : i + meal.length) % 3]
      const k = i === 0 ? 1 : 1 + 0.12 * wobble(i, meal.length) + (weekend ? 0.22 : 0)
      s.entries.push({ id: id(), log_date: d, meal, name, serving, servings: 1, calories: Math.round(calories * k), protein_g: Math.round(protein_g * k), carbs_g: Math.round(carbs_g * k), fat_g: Math.round(fat_g * k), source: 'app', food_id: null, created_at: at(d, HOUR[meal]) })
    }
    if (i % 3 === 0) s.weights.push({ id: id(), log_date: d, weighed_at: at(d, 6, 30), weight_kg: Math.round((88 - (80 - i) * 0.055 + 0.35 * wobble(i, 3)) * 100) / 100, note: null })
    if (i % 4 === 1 || i === 0) s.workouts.push({ id: id(), log_date: d, kind: 'treadmill', mode: 'walk', name: 'Walk', duration_min: 30, speed_kmh: 5, incline_pct: 0, distance_km: 2.5, calories_burned: 140, calories_source: 'estimate', exercises: [], created_at: at(d, 17) })
    s.daily_logs.push({ id: id(), log_date: d, water_ml: i === 0 ? 1500 : 1700 + Math.round(9 + 9 * wobble(i, 5)) * 50, mood: 3 + Math.round(1 + wobble(i, 9)), energy: 4, symptoms: [], sleep_min: 400 + Math.round(60 * wobble(i, 2)), steps: 7200 + Math.round(2600 * wobble(i, 4)), created_at: at(d, 9) })
    s.mood_logs.push({ id: id(), log_date: d, logged_at: at(d, 9), mood: 3 + Math.round(1 + wobble(i, 9)), energy: 4, hunger: 3, symptoms: [], created_at: at(d, 9) })
  }
  const plan = q.get('tiles') !== '5'
  if (plan) for (let w = 6; w >= 1; w--) s.doses.push({ id: id(), log_date: addDays(today, -w * 7 + 3), taken_at: at(addDays(today, -w * 7 + 3), 8), med: 'other', med_name: 'Sample medicine', route: 'injection', dose: 1, unit: 'mg', created_at: at(addDays(today, -w * 7 + 3), 8) })
  s.insights.push({ id: id(), log_date: today, headline: 'Water next, then dinner', tips: [{ kind: 'water', text: 'Two more glasses gets you to your water goal.', amount: 500 }, { kind: 'food', text: 'Steamed fish tonight would lift your protein.' }], fingerprint: '', dismissed: false, created_at: new Date(Date.now() - 6e5).toISOString() })
  s.coach_messages.push({ id: id(), role: 'user', content: 'Healthier cookshop order?', created_at: at(addDays(today, -1), 12) }, { id: id(), role: 'assistant', content: 'Go for **stewed or baked chicken** with half the rice and peas, and ask for extra vegetables. That keeps the protein and drops roughly 200 kcal.', created_at: at(addDays(today, -1), 12, 1) })
  s.profile = {
    id: 'trial', display_name: 'Sam', sex: 'male', birth_year: 1990, height_cm: 178, start_weight_kg: 88.4, goal_weight_kg: 78, activity_level: 'moderate', weekly_rate_kg: 0.45, units: 'imperial',
    day_start_hour: 0, exercise_eatback_pct: 50, conditions: [], water_target_ml: 2500, avatar: null, coach_notes: '',
    ...(plan ? { glp1_med: 'other', glp1_name: 'Sample medicine', glp1_dose: 1, glp1_unit: 'mg', glp1_frequency: 'weekly', glp1_started_on: addDays(today, -40) } : {}),
  }
  return s
}

let store
export function createCloudStore() {
  if (store) return store
  const engine = createEngine({ initial: seed(), profileId: 'trial', persist() {} })
  store = { mode: 'cloud' }
  for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(engine))) if (typeof d.value === 'function') store[name] = async (...a) => d.value(...a)
  store.subscribe = () => () => {}
  const now = Date.now()
  store.syncStatus = () => ({ pending: 0, syncing: false, offline: false, syncedAt: now, error: null, storageFull: false })
  store.syncNow = async () => {}
  store.getAiUsage = async () => null
  return store
}
export const createLocalStore = createCloudStore
