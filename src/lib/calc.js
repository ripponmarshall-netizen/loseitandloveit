import { addDays, daysBetween, timeMs } from './dates.js'

// ~7700 kcal per kg of body-fat loss. A rule of thumb, not physics:
// early weeks include water/glycogen, so real-world loss is front-loaded.
export const KCAL_PER_KG = 7700

export const ACTIVITY = {
  sedentary: { mult: 1.2, label: 'Sedentary', desc: 'Desk work, little exercise' },
  light: { mult: 1.375, label: 'Lightly active', desc: 'On your feet some, exercise 1–3×/week' },
  moderate: { mult: 1.55, label: 'Moderately active', desc: 'Active job or exercise 3–5×/week' },
  active: { mult: 1.725, label: 'Very active', desc: 'Physical job plus regular training' },
  athlete: { mult: 1.9, label: 'Extremely active', desc: 'Hard training most days' },
}

// Common minimums used by dietitians when there is no medical supervision.
export const CALORIE_FLOOR = { female: 1200, male: 1500 }

// Never plan to lose more than this fraction of body weight per week.
export const MAX_WEEKLY_LOSS_FRACTION = 0.01

// ---------- Health conditions ----------
//
// Self-reported, doctor-diagnosed conditions that change the guidance. Stored
// as text[] on the profile (migration 0005). Keys must match its check constraint.
export const CONDITIONS = {
  pcos: { label: 'PCOS (polycystic ovary syndrome)', short: 'PCOS', female: true },
  insulin_resistance: { label: 'Insulin resistance or prediabetes', short: 'Insulin resistance' },
  type2_diabetes: { label: 'Type 2 diabetes', short: 'Type 2 diabetes' },
  hypothyroidism: { label: 'Underactive thyroid (hypothyroidism)', short: 'Hypothyroidism' },
  hypertension: { label: 'High blood pressure', short: 'High blood pressure' },
}

// Conditions where carb amount and quality matter most for blood sugar.
const INSULIN_RELATED = ['pcos', 'insulin_resistance', 'type2_diabetes']

// International Evidence-based Guideline for PCOS (2023): a 500–750 kcal/day
// deficit for weight loss. The planned deficit is capped at the top of that range.
export const PCOS_MAX_DEFICIT = 750

export function cleanConditions(list, sex) {
  const arr = Array.isArray(list) ? list : []
  return [...new Set(arr)].filter((c) => CONDITIONS[c] && !(CONDITIONS[c].female && sex === 'male'))
}

export function hasCondition(profile, key) {
  return cleanConditions(profile?.conditions, profile?.sex).includes(key)
}

export function ageFromBirthYear(birthYear, now = new Date()) {
  if (!birthYear) return null
  return now.getFullYear() - Number(birthYear)
}

// Mifflin-St Jeor (1990). The best-validated simple BMR equation for adults.
export function bmr({ sex, weightKg, heightCm, age }) {
  if (!weightKg || !heightCm || !age) return null
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age
  return sex === 'female' ? base - 161 : base + 5
}

export function tdeeFromProfile(profile, weightKg) {
  const b = bmr({
    sex: profile.sex,
    weightKg,
    heightCm: profile.height_cm,
    age: ageFromBirthYear(profile.birth_year),
  })
  if (b == null) return null
  const mult = ACTIVITY[profile.activity_level]?.mult ?? ACTIVITY.light.mult
  return b * mult
}

/**
 * Daily targets from the profile and the latest (trend) weight.
 * Returns calories and macros in grams plus any safety warnings applied.
 */
export function computeTargets(profile, currentWeightKg) {
  const weightKg = currentWeightKg || profile.start_weight_kg
  const warnings = []
  const bmrVal = bmr({
    sex: profile.sex,
    weightKg,
    heightCm: profile.height_cm,
    age: ageFromBirthYear(profile.birth_year),
  })
  const tdee = tdeeFromProfile(profile, weightKg)
  if (tdee == null) return null

  const goalKg = Number(profile.goal_weight_kg) || null
  const wantsToLose = goalKg != null && goalKg < weightKg
  let rate = wantsToLose ? Number(profile.weekly_rate_kg || 0.5) : 0
  const maxRate = weightKg * MAX_WEEKLY_LOSS_FRACTION
  if (rate > maxRate) {
    rate = maxRate
    warnings.push(`Weekly loss capped at ${maxRate.toFixed(2)} kg (1% of body weight).`)
  }

  const conditions = cleanConditions(profile.conditions, profile.sex)
  const pcos = conditions.includes('pcos')
  const carbConscious = conditions.some((c) => INSULIN_RELATED.includes(c))
  const notes = []

  let deficit = (rate * KCAL_PER_KG) / 7
  if (pcos && deficit > PCOS_MAX_DEFICIT) {
    deficit = PCOS_MAX_DEFICIT
    rate = (deficit * 7) / KCAL_PER_KG
    warnings.push(`PCOS: deficit capped at ${PCOS_MAX_DEFICIT} kcal a day (about ${rate.toFixed(2)} kg a week), the top of the PCOS guideline range.`)
  }
  let calories = tdee - deficit
  const floor = CALORIE_FLOOR[profile.sex] ?? CALORIE_FLOOR.female
  const overridden = !!profile.calorie_target_override
  if (overridden) {
    // A manual target replaces the formula, so the floor warning is about it alone.
    calories = Number(profile.calorie_target_override)
    if (calories < floor) warnings.push(`Your manual target is below ${floor} kcal. Check with a doctor first.`)
  } else if (calories < floor) {
    calories = floor
    warnings.push(`Target raised to the ${floor} kcal minimum. Loss will be slower than planned.`)
  }
  calories = Math.round(calories / 10) * 10

  // Protein: ~1.8 g per kg of goal weight (a proxy for lean mass when
  // overweight), capped at 40% of calories. Fat ~28% of calories. Carbs fill the rest.
  const refWeight = wantsToLose ? goalKg : weightKg
  let protein = profile.protein_target_override
    ? Number(profile.protein_target_override)
    : Math.min(1.8 * refWeight, (calories * 0.4) / 4)
  protein = Math.round(protein)
  let fat = Math.round((calories * 0.28) / 9)
  let carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4))

  // Carb-conscious split for PCOS, insulin resistance and type 2 diabetes:
  // carbs at most 40% of calories, the spare energy goes to fat (up to 35%).
  // Common practice, not proven better for weight loss: carb QUALITY (fibre,
  // low GI) matters more than the exact split.
  if (carbConscious) {
    const maxCarbs = Math.round((calories * 0.4) / 4)
    if (carbs > maxCarbs) {
      const maxFat = Math.round((calories * 0.35) / 9)
      fat = Math.min(maxFat, Math.max(fat, Math.round((calories - protein * 4 - maxCarbs * 4) / 9)))
      carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4))
    }
  }

  if (pcos) {
    notes.push('PCOS: losing just 5–10% of your weight can improve cycles, fertility and blood sugar. That is the first milestone.')
    notes.push('PCOS: no single diet is best. Aim for fibre and low-GI carbs, protein at every meal, and strength training twice a week.')
  }
  if (conditions.includes('type2_diabetes')) {
    warnings.push('Diabetes: if you take insulin or gliclazide-type tablets, check with your doctor before cutting calories or carbs (risk of lows).')
  }
  if (conditions.includes('hypertension')) {
    notes.push('Blood pressure: watch salt from saltfish, seasoning cubes, soup mixes and processed meat.')
  }

  return {
    bmr: Math.round(bmrVal),
    tdee: Math.round(tdee),
    calories,
    protein,
    carbs,
    fat,
    plannedWeeklyLossKg: Number(rate.toFixed(2)),
    plannedDeficit: Math.round(deficit),
    floor,
    deficit: Math.round(tdee - calories),
    overridden,
    warnings,
    notes,
    conditions,
    split: carbConscious ? 'carb-conscious' : 'standard',
  }
}

// ---------- Milestones ----------

// 5% and 10% of starting weight: the losses with proven health benefits
// (blood pressure, blood sugar; with PCOS, cycles and fertility too).
export function milestones(startKg, currentKg) {
  const start = Number(startKg)
  if (!start) return []
  const now = Number(currentKg) || start
  return [5, 10].map((pct) => {
    const target = start * (1 - pct / 100)
    const lost = Math.max(0, start - now)
    return { pct, targetKg: target, reached: now <= target, progress: Math.min(1, lost / (start - target)) }
  })
}

/**
 * Progress toward the main goal weight entered in the profile. Every "to goal"
 * figure in the app comes from here, so they always agree.
 * currentKg is the latest weigh-in (what the user sees as their weight).
 * Returns null without a goal below the start weight.
 */
export function goalProgress(startKg, goalKg, currentKg) {
  const start = Number(startKg)
  const goal = Number(goalKg)
  if (!start || !goal || goal >= start) return null
  const now = Number(currentKg) || start
  const totalKg = start - goal
  const lostKg = start - now // negative if above the start weight
  return {
    goalKg: goal,
    totalKg,
    lostKg,
    toGoalKg: Math.max(0, now - goal),
    fraction: Math.max(0, Math.min(1, lostKg / totalKg)),
    reached: now <= goal,
  }
}

// Realistic adult range, matching the database check (30–350 kg).
export const isValidWeightKg = (kg) => Number.isFinite(kg) && kg >= 30 && kg <= 350

// ---------- Food entries ----------

const r1 = (n) => Math.round(n * 10) / 10

// A form field mid-edit can hold "", "abc" or "-": count it as 0, never NaN.
const finite = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function entryTotals(e) {
  const s = finite(e.servings ?? 1)
  return {
    calories: Math.round(finite(e.calories) * s),
    protein: r1(finite(e.protein_g) * s),
    carbs: r1(finite(e.carbs_g) * s),
    fat: r1(finite(e.fat_g) * s),
  }
}

/**
 * A typed number: "1,200" is twelve hundred, "1,5" is one and a half.
 * NaN when it isn't a number (callers decide what that means).
 */
export function parseNum(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, '')
  if (!s) return NaN
  return Number(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.'))
}

/** A typed amount for the log: never negative, 0 when it can't be read. */
export const parseAmount = (v) => Math.max(0, parseNum(v) || 0)

/** Servings as typed, or null while the field holds nothing usable (empty, 0, text, negative). */
export function validServings(v) {
  const n = parseNum(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** More than this in one item is almost always a typo (an extra zero), so the app asks first. */
export const KCAL_CHECK = 5000
export const kcalLooksWrong = (e) => entryTotals(e).calories > KCAL_CHECK

export function sumEntries(entries) {
  const t = { calories: 0, protein: 0, carbs: 0, fat: 0 }
  for (const e of entries) {
    const x = entryTotals(e)
    t.calories += x.calories
    t.protein += x.protein
    t.carbs += x.carbs
    t.fat += x.fat
  }
  return { calories: Math.round(t.calories), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) }
}

// Split whole percentages so they always add up to exactly 100 (largest remainder).
export function wholePercents(values) {
  const total = values.reduce((s, v) => s + Math.max(0, Number(v) || 0), 0)
  if (total <= 0) return values.map(() => 0)
  const raw = values.map((v) => (Math.max(0, Number(v) || 0) / total) * 100)
  const out = raw.map(Math.floor)
  let left = 100 - out.reduce((s, v) => s + v, 0)
  const order = raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0])
  for (const [, i] of order) {
    if (left <= 0) break
    out[i] += 1
    left -= 1
  }
  return out
}

/**
 * Nutrition breakdown for a meal (or a whole day): totals, where the calories
 * come from (protein and carbs 4 kcal/g, fat 9 kcal/g), each macro's share,
 * how much of the daily targets it covers, and each food's share of the calories.
 */
export function macroBreakdown(entries = [], targets = null) {
  const totals = sumEntries(entries)
  const kcalFrom = { protein: totals.protein * 4, carbs: totals.carbs * 4, fat: totals.fat * 9 }
  const [protein, carbs, fat] = wholePercents([kcalFrom.protein, kcalFrom.carbs, kcalFrom.fat])
  const ofTarget = (v, t) => (t > 0 ? Math.round((v / t) * 100) : null)
  const items = entries
    .map((e) => ({ id: e.id, name: e.name, ...entryTotals(e) }))
    .sort((a, b) => b.calories - a.calories)
  const itemShares = wholePercents(items.map((i) => i.calories))
  return {
    totals,
    kcalFrom: { protein: Math.round(kcalFrom.protein), carbs: Math.round(kcalFrom.carbs), fat: Math.round(kcalFrom.fat) },
    split: { protein, carbs, fat },
    ofDay: {
      calories: ofTarget(totals.calories, targets?.calories),
      protein: ofTarget(totals.protein, targets?.protein),
      carbs: ofTarget(totals.carbs, targets?.carbs),
      fat: ofTarget(totals.fat, targets?.fat),
    },
    items: items.map((it, i) => ({ ...it, share: itemShares[i] })),
  }
}

// { 'YYYY-MM-DD': totals } for a list of entries
export function dailyTotals(entries) {
  const byDay = {}
  for (const e of entries) (byDay[e.log_date] ||= []).push(e)
  const out = {}
  for (const [d, list] of Object.entries(byDay)) out[d] = { ...sumEntries(list), count: list.length }
  return out
}

// ---------- Weight trend ----------

// Exponentially smoothed trend (Hacker's Diet style, 10% per day).
// Gaps are handled by compounding the smoothing over the missing days,
// so someone who weighs weekly still gets a sensible trend.
export const TREND_ALPHA = 0.1

//
// Several weigh-ins on one day count once: the day's first (by weighed_at;
// rows without a time count as earliest). Morning-to-morning is the fairest
// comparison, and a heavier evening reading shouldn't move the trend.
const weighMs = (w) => timeMs(w.weighed_at)

export function firstWeighInPerDay(weights) {
  const byDay = new Map()
  for (const w of weights || []) {
    if (!w || !w.log_date || !(Number(w.weight_kg) > 0)) continue
    const have = byDay.get(w.log_date)
    if (!have || weighMs(w) < weighMs(have)) byDay.set(w.log_date, w)
  }
  return [...byDay.values()].sort((a, b) => (a.log_date < b.log_date ? -1 : 1))
}

export function trendSeries(weights) {
  const sorted = firstWeighInPerDay(weights)
  const out = []
  let trend = null
  let prevDate = null
  for (const w of sorted) {
    const kg = Number(w.weight_kg)
    if (trend == null) trend = kg
    else {
      const gap = Math.max(1, daysBetween(prevDate, w.log_date))
      const a = 1 - Math.pow(1 - TREND_ALPHA, gap)
      trend = trend + a * (kg - trend)
    }
    prevDate = w.log_date
    out.push({ date: w.log_date, weight: kg, trend: Math.round(trend * 100) / 100, id: w.id, note: w.note || null })
  }
  return out
}

// The weight to show as "current": the most recent weigh-in itself, not the
// smoothed trend. The trend is for judging direction, rate and milestones.
export function latestWeight(series) {
  return series.length ? series[series.length - 1].weight : null
}

// The latest weigh-in itself (by day, then time; rows without a time count
// as earliest), optionally on or before a date. Unlike the series this counts
// every reading, so a second weigh-in today shows as soon as it's saved.
export function latestWeighIn(weights, onOrBefore = null) {
  let best = null
  for (const w of weights || []) {
    if (!w || !w.log_date || !(Number(w.weight_kg) > 0)) continue
    if (onOrBefore && w.log_date > onOrBefore) continue
    if (!best || w.log_date > best.log_date || (w.log_date === best.log_date && weighMs(w) >= weighMs(best))) best = w
  }
  return best
}

/**
 * Where you are now, from your actual readings (the trend is only used for
 * "this week", where a smoothed change is fairer than two noisy readings).
 * Returns null with no weigh-ins.
 *   currentKg / newest   the newest reading
 *   prev, sinceLastKg    the reading before it and the change since
 *   sinceStartKg         change since the profile's start weight (negative = lost)
 *   goal                 goalProgress() for the newest reading
 *   weekKg               trend change over the last 7 days (null without a reading 7+ days back)
 */
export function weightStatus({ weights, series, startKg, goalKg, today }) {
  const rows = (weights || []).filter((w) => w && w.log_date && Number(w.weight_kg) > 0)
  const newest = latestWeighIn(rows)
  if (!newest) return null
  const currentKg = Number(newest.weight_kg)
  const prev = latestWeighIn(rows.filter((w) => w !== newest && (w.log_date < newest.log_date || (w.log_date === newest.log_date && weighMs(w) <= weighMs(newest)))))
  const start = Number(startKg) || null
  const last = series?.length ? series[series.length - 1] : null
  const ref = last && today ? trendOn(series, addDays(today, -7)) : null
  return {
    newest,
    currentKg,
    prev,
    sinceLastKg: prev ? Math.round((currentKg - Number(prev.weight_kg)) * 100) / 100 : null,
    sinceStartKg: start ? Math.round((currentKg - start) * 100) / 100 : null,
    goal: goalProgress(start, goalKg, currentKg),
    weekKg: last && ref && ref !== last ? Math.round((last.trend - ref.trend) * 100) / 100 : null,
  }
}

/** Average, lowest and highest of the actual readings from `from` to `to` (inclusive). */
export function readingStats(weights, from, to) {
  const vals = (weights || []).filter((w) => w && w.log_date >= from && w.log_date <= to && Number(w.weight_kg) > 0).map((w) => Number(w.weight_kg))
  if (!vals.length) return null
  return { avg: vals.reduce((s, v) => s + v, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals), count: vals.length }
}

// Trend value on a given date: the last point on or before it.
export function trendOn(series, iso) {
  let v = null
  for (const p of series) {
    if (p.date <= iso) v = p
    else break
  }
  return v
}

// kg per week over the last `days` days of trend (negative = losing).
export function weeklyRate(series, days = 14) {
  if (series.length < 2) return null
  const last = series[series.length - 1]
  const start = trendOn(series, addDays(last.date, -days)) || series[0]
  const span = daysBetween(start.date, last.date)
  if (span < 5) return null
  return ((last.trend - start.trend) / span) * 7
}

export function projectGoalDate(series, goalKg, todayIso, rate = weeklyRate(series)) {
  const goal = Number(goalKg)
  if (!series.length || !goal) return null
  const current = series[series.length - 1].trend
  // Already there: no rate needed (it used to show no date once the loss levelled off).
  if (current <= goal) return todayIso
  if (rate == null || rate >= -0.02) return null
  const weeks = (current - goal) / -rate
  if (weeks > 260) return null
  return addDays(todayIso, Math.round(weeks * 7))
}

/**
 * Estimate real maintenance calories from what you ate and how your trend moved.
 * TDEE ≈ average intake − (trend change × 7700 / days).
 * Only meaningful when logging is honest and consistent.
 *
 * @param {object} p
 * @param {Record<string, {calories:number}>} p.daily  totals keyed by date
 * @param {Array} p.series  output of trendSeries
 * @param {string} p.endDate  last complete day (usually yesterday)
 * @param {number} [p.windowDays=21]
 */
export function adaptiveTdee({ daily, series, endDate, windowDays = 21 }) {
  const startDate = addDays(endDate, -(windowDays - 1))
  const logged = Object.entries(daily).filter(
    ([d, t]) => d >= startDate && d <= endDate && t.calories >= 500,
  )
  if (logged.length < 10) return null

  // Trend at the start of the window (a few days' slack either side). A weigh-in
  // from long before the window would compare intake and weight change over
  // different periods, so fall back to the first weigh-in inside the window.
  let startPt = trendOn(series, addDays(startDate, 4))
  if (!startPt || startPt.date < addDays(startDate, -7)) {
    startPt = series.find((p) => p.date >= startDate && p.date <= endDate) || null
  }
  const endPt = trendOn(series, endDate)
  if (!startPt || !endPt) return null
  const span = daysBetween(startPt.date, endPt.date)
  if (span < 10) return null

  const avgIntake = logged.reduce((s, [, t]) => s + t.calories, 0) / logged.length
  const tdee = avgIntake - ((endPt.trend - startPt.trend) * KCAL_PER_KG) / span
  const weighIns = series.filter((p) => p.date >= startDate && p.date <= endDate).length
  const confidence =
    logged.length >= 18 && weighIns >= 8 ? 'high' : logged.length >= 14 && weighIns >= 4 ? 'medium' : 'low'

  return {
    tdee: Math.round(tdee / 10) * 10,
    avgIntake: Math.round(avgIntake),
    trendChangeKg: Math.round((endPt.trend - startPt.trend) * 100) / 100,
    loggedDays: logged.length,
    weighIns,
    spanDays: span,
    confidence,
  }
}

/**
 * A calorie target built on measured maintenance: adaptive TDEE minus the
 * deficit for the chosen pace (not minus the gap to the current target,
 * which would shrink the target again every time it is applied).
 * Never below the safety floor. Returns null when there is nothing to suggest.
 */
export function adaptiveTarget(adaptive, targets) {
  if (!adaptive?.tdee || !targets) return null
  const raw = adaptive.tdee - Math.max(0, targets.plannedDeficit ?? 0)
  return Math.max(targets.floor ?? CALORIE_FLOOR.female, Math.round(raw / 10) * 10)
}

// ---------- Units ----------

export const kgToLb = (kg) => kg * 2.2046226218
export const lbToKg = (lb) => lb / 2.2046226218

export function cmToFtIn(cm) {
  const totalIn = cm / 2.54
  let ft = Math.floor(totalIn / 12)
  let inch = Math.round(totalIn - ft * 12)
  if (inch === 12) {
    ft += 1
    inch = 0
  }
  return { ft, in: inch }
}

export const ftInToCm = (ft, inch) => (Number(ft) * 12 + Number(inch || 0)) * 2.54

export function displayWeight(kg, units, digits = 1) {
  if (kg == null || Number.isNaN(kg)) return '—'
  return units === 'imperial' ? `${kgToLb(kg).toFixed(digits)} lb` : `${Number(kg).toFixed(digits)} kg`
}

export function weightValue(kg, units) {
  return units === 'imperial' ? kgToLb(kg) : kg
}

export function weightUnit(units) {
  return units === 'imperial' ? 'lb' : 'kg'
}

export function inputToKg(value, units) {
  const n = Number(String(value ?? '').trim().replace(',', '.'))
  if (!n) return null
  return units === 'imperial' ? lbToKg(n) : n
}

// ---------- Exercise ----------
//
// All burn figures are NET calories: energy above what you'd burn resting
// anyway. Your maintenance estimate already counts resting burn, so gross
// numbers (what treadmills usually show) would double count.

export const kmhToMph = (kmh) => kmh / 1.609344
export const mphToKmh = (mph) => mph * 1.609344

// Treadmill: ACSM metabolic equations (walking and running, with grade).
// VO2 in ml/kg/min; ~5 kcal per litre of oxygen.
export function treadmillKcal({ weightKg, minutes, speedKmh, inclinePct = 0, mode }) {
  if (!weightKg || !minutes || !speedKmh) return 0
  const m = (speedKmh * 1000) / 60 // metres per minute
  const g = Math.max(0, Number(inclinePct) || 0) / 100 // declines treated as flat
  const run = mode ? mode === 'run' : speedKmh >= 8
  const vo2 = run ? 0.2 * m + 0.9 * m * g + 3.5 : 0.1 * m + 1.8 * m * g + 3.5
  return Math.round((((vo2 - 3.5) * weightKg) / 1000) * 5 * minutes)
}

// Home workouts: approximate MET values from the Compendium of Physical Activities.
export const HOME_ACTIVITIES = {
  bodyweight: { label: 'Bodyweight circuit', hint: 'Push-ups, squats, lunges, planks', met: { light: 2.8, moderate: 3.8, hard: 8.0 } },
  weights: { label: 'Dumbbells / weights', hint: 'Sets of 8–15 reps', met: { light: 3.5, moderate: 5.0, hard: 6.0 } },
  hiit: { label: 'HIIT / cardio circuit', hint: 'Burpees, jumping jacks, mountain climbers', met: { light: 4.3, moderate: 6.0, hard: 8.0 } },
  skipping: { label: 'Skipping rope', hint: 'Jump rope', met: { light: 8.8, moderate: 11.8, hard: 12.3 } },
  mobility: { label: 'Yoga / stretching', hint: 'Mobility, stretching, yoga', met: { light: 2.3, moderate: 2.5, hard: 4.0 } },
}

export function homeWorkoutKcal({ weightKg, minutes, activity, intensity = 'moderate' }) {
  if (!weightKg || !minutes) return 0
  const met = HOME_ACTIVITIES[activity]?.met[intensity] ?? 4
  return Math.round(((met - 1) * weightKg * minutes) / 60)
}

// Any other activity (cycling, swimming, sport...): its moderate MET, scaled
// for effort. Net of resting, like the rest of the app.
export const EFFORT_SCALE = { light: 0.75, moderate: 1, hard: 1.25 }
export function activityKcal({ weightKg, minutes, met, intensity = 'moderate' }) {
  if (!weightKg || !minutes || !(met > 0)) return 0
  const m = met * (EFFORT_SCALE[intensity] ?? 1)
  return Math.max(0, Math.round(((m - 1) * weightKg * minutes) / 60))
}

/**
 * w.met (from the workout type) is used for kind 'other'. A guided session
 * (timed sets) is worked out from its sets when metOf is given.
 */
export function estimateWorkoutKcal(w, weightKg, metOf = null) {
  if (metOf && isGuided(w)) return sessionKcal({ weightKg, sets: guidedSets(w, metOf), rpe: w.rpe }).kcal
  if (w.kind === 'treadmill') return treadmillKcal({ weightKg, minutes: w.duration_min, speedKmh: w.speed_kmh, inclinePct: w.incline_pct, mode: w.mode })
  if (w.kind === 'other') return activityKcal({ weightKg, minutes: w.duration_min, met: w.met ?? 4, intensity: w.intensity })
  return homeWorkoutKcal({ weightKg, minutes: w.duration_min, activity: w.activity, intensity: w.intensity })
}

// How much of today's exercise to add to the food target (0, 25, 50 or 100 %).
export function exerciseAllowance(burned, eatbackPct = 0) {
  return Math.round((Number(burned) || 0) * (Number(eatbackPct) || 0) / 100)
}

// ---------- Guided sessions (the workout buddy) ----------
//
// The session screen times every set, so the burn comes from real work and
// rest instead of the minutes someone types in: each set at its exercise's
// MET (scaled by how hard it felt), the rest after it at REST_MET while
// breathing and heart rate come down, and anything past REST_CAP_S at
// IDLE_MET (just waiting). Net of resting, like every other figure here.
// A MET estimate is roughly a quarter out either way for one person, so the
// app shows a range (BURN_SPREAD) and lets a watch's own figure replace it.

export const REST_MET = 1.8
export const IDLE_MET = 1.3
export const REST_CAP_S = 180
export const BURN_SPREAD = 0.25

/** How hard it felt (1–10) scales the work: 0.8 for easy, 1.2 for flat out. */
export function rpeFactor(rpe) {
  const r = Number(rpe)
  if (!r) return 1
  return Math.min(1.2, Math.max(0.8, 1 + (r - 6.5) * 0.08))
}

/** low and high ends of an estimate's realistic range. */
export function burnRange(kcal, spread = BURN_SPREAD) {
  const k = Math.max(0, Number(kcal) || 0)
  return { low: Math.round(k * (1 - spread)), high: Math.round(k * (1 + spread)) }
}

/**
 * Net kcal for a timed session.
 * sets: [{ met, sec, rest }]: seconds of work, and of rest after the set.
 * Returns { kcal, low, high, activeMin, restMin }.
 */
export function sessionKcal({ weightKg, sets = [], rpe = null }) {
  const kg = Number(weightKg) || 0
  const f = rpeFactor(rpe)
  let work = 0
  let rest = 0
  let kcal = 0
  for (const s of sets) {
    const sec = Math.max(0, Number(s.sec) || 0)
    const r = Math.max(0, Number(s.rest) || 0)
    const met = Number(s.met) > 1 ? Number(s.met) : 4
    work += sec
    rest += r
    kcal += ((met - 1) * f * kg * sec) / 3600
    kcal += ((REST_MET - 1) * kg * Math.min(r, REST_CAP_S) + (IDLE_MET - 1) * kg * Math.max(0, r - REST_CAP_S)) / 3600
  }
  const k = Math.round(kcal)
  return { kcal: k, ...burnRange(k), activeMin: Math.round(work / 6) / 10, restMin: Math.round(rest / 6) / 10 }
}

/** A workout logged from the session screen: its exercises carry timed sets. */
export function isGuided(w) {
  return Array.isArray(w?.exercises) && w.exercises.some((x) => Array.isArray(x?.log) && x.log.length > 0)
}

/** A guided workout's sets for sessionKcal. metOf(exerciseId) gives each exercise's MET. */
export function guidedSets(w, metOf = () => 4) {
  const out = []
  for (const x of w?.exercises || []) {
    for (const s of x.log || []) if (!s.skip) out.push({ met: metOf(x.ex), sec: s.sec, rest: s.rest })
  }
  return out
}

/** The workouts table's light/moderate/hard from a 1–10 rating. */
export function rpeIntensity(rpe) {
  const r = Number(rpe)
  if (!r) return 'moderate'
  return r <= 4 ? 'light' : r <= 7 ? 'moderate' : 'hard'
}

// Loads are stored in kg and shown in the user's units. Dumbbells go up in
// small steps, a home gym's stack in plates.

/** One step up or down in the user's units, in kg. load: 'db' | 'stack'. */
export function loadStep(load, units, kg = 0) {
  const imperial = units === 'imperial'
  if (load === 'stack') return imperial ? lbToKg(10) : 5
  if (imperial) return lbToKg(kgToLb(kg) < 25 ? 2.5 : 5)
  return kg < 10 ? 1 : 2
}

/** Snap a weight to what the user's dumbbells or stack actually offer (in kg). */
export function roundLoad(kg, load, units) {
  const v = Number(kg)
  if (!(v > 0)) return 0
  const imperial = units === 'imperial'
  const unit = imperial ? kgToLb(v) : v
  const grid = load === 'stack' ? (imperial ? 5 : 2.5) : imperial ? 2.5 : 0.5
  const snapped = Math.max(grid, Math.round(unit / grid) * grid)
  return imperial ? lbToKg(snapped) : snapped
}

/** '12 kg' or '25 lb' (whole numbers where they are whole). */
export function formatLoad(kg, units) {
  const v = Number(kg)
  if (!(v > 0)) return ''
  const n = units === 'imperial' ? kgToLb(v) : v
  const r = Math.round(n * 2) / 2
  return `${Number.isInteger(r) ? r : r.toFixed(1)} ${units === 'imperial' ? 'lb' : 'kg'}`
}

const STRENGTH = new Set(['bodyweight', 'weights', 'hiit'])

export function workoutSummary(workouts) {
  const s = { sessions: 0, minutes: 0, kcal: 0, strength: 0, treadmill: 0, treadmillKm: 0, guided: 0 }
  for (const w of workouts) {
    s.sessions += 1
    if (isGuided(w)) s.guided += 1
    s.minutes += Number(w.duration_min) || 0
    s.kcal += Number(w.calories_burned) || 0
    if (w.kind === 'treadmill') {
      s.treadmill += 1
      s.treadmillKm += Number(w.distance_km) || ((Number(w.speed_kmh) || 0) * (Number(w.duration_min) || 0)) / 60
    } else if (STRENGTH.has(w.activity)) s.strength += 1
  }
  s.minutes = Math.round(s.minutes)
  s.treadmillKm = Math.round(s.treadmillKm * 10) / 10
  return s
}

// ---------- Trend buckets (Progress charts) ----------

/** Monday of the week containing iso (weeks start on Monday, as in Jamaica and the UK). */
export function weekStart(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const dow = (new Date(y, m - 1, d, 12).getDay() + 6) % 7 // 0 = Monday
  return addDays(iso, -dow)
}

/**
 * Group dated values into day, week or month buckets ending at endIso and
 * average each one. points: [{ date: 'YYYY-MM-DD', value }]. Returns the last
 * `count` buckets oldest first: [{ key, start, end, value, n }], value null
 * when the bucket has no points (so charts can leave a gap).
 * agg 'last' takes each bucket's latest value instead of the average (a dose
 * level shouldn't average 2.5 and 5 into 3.2).
 */
export function bucketAverages(points, granularity, endIso, count, agg = 'avg') {
  const keyOf =
    granularity === 'month' ? (iso) => `${iso.slice(0, 7)}-01` : granularity === 'week' ? weekStart : (iso) => iso
  const buckets = []
  let start = keyOf(endIso)
  for (let i = 0; i < count; i++) {
    let end
    if (granularity === 'month') {
      const [y, m] = start.split('-').map(Number)
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
      end = addDays(next, -1)
    } else end = granularity === 'week' ? addDays(start, 6) : start
    buckets.unshift({ key: start, start, end, sum: 0, n: 0, lastDate: '', last: null })
    if (granularity === 'month') {
      const [y, m] = start.split('-').map(Number)
      start = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`
    } else start = addDays(start, granularity === 'week' ? -7 : -1)
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]))
  for (const p of points) {
    const v = Number(p?.value)
    if (!p?.date || p.date > endIso || !Number.isFinite(v)) continue
    const b = byKey.get(keyOf(p.date))
    if (b) {
      b.sum += v
      b.n += 1
      if (p.date >= b.lastDate) {
        b.lastDate = p.date
        b.last = v
      }
    }
  }
  return buckets.map(({ key, start: s, end, sum, n, last }) => ({ key, start: s, end, n, value: n ? (agg === 'last' ? last : sum / n) : null }))
}

/** Average, min and max of the non-null bucket values, plus the change first → last. */
export function bucketStats(buckets) {
  const vals = buckets.map((b) => b.value).filter((v) => v != null)
  if (!vals.length) return null
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length
  return { avg, min: Math.min(...vals), max: Math.max(...vals), first: vals[0], last: vals[vals.length - 1], change: vals[vals.length - 1] - vals[0], count: vals.length }
}

// ---------- Motivation (Today screen) ----------

// A day counts as logged once it has this much food in it: the same bar the
// badges and adaptive maintenance use, so a stray snack isn't a "day".
export const LOGGED_DAY_KCAL = 500

export const isLoggedDay = (totals) => (Number(totals?.calories) || 0) >= LOGGED_DAY_KCAL

/**
 * Days-logged streak that forgives one missed day in any 7 (a rest day), so a
 * busy day or a day off doesn't wipe out weeks of logging. Two missed days
 * close together end it. Today never breaks it: until today is logged the
 * streak runs to yesterday and today is "pending" (and if yesterday was
 * missed, it is today's rest day: log today to keep the streak).
 * daily: { 'YYYY-MM-DD': totals }. Returns { days, restDays, todayLogged, since }.
 */
export function loggingStreak(daily, today, { graceGap = 7 } = {}) {
  const logged = (d) => isLoggedDay(daily?.[d])
  const todayLogged = logged(today)
  let d = todayLogged ? today : addDays(today, -1)
  let days = 0
  let since = null
  let lastRest = null // the most recent forgiven miss (walking back, so the later one)
  const rest = []
  // Walk back no further than the oldest day we were given.
  const oldest = Object.keys(daily || {}).sort()[0]
  while (oldest && d >= oldest) {
    if (logged(d)) {
      days++
      since = d
    } else if ((days > 0 || (!todayLogged && d === addDays(today, -1))) && (!lastRest || daysBetween(d, lastRest) >= graceGap)) {
      // (Yesterday can be the rest day before today is logged: the streak is still alive today.)
      // Only forgive a miss with logged days on both sides of it.
      const before = addDays(d, -1)
      if (!logged(before)) break
      lastRest = d
      rest.push(d)
    } else break
    d = addDays(d, -1)
  }
  return { days, restDays: rest.filter((r) => since && r > since), todayLogged, since }
}

/** The 7 days ending today: [{ date, logged, today }]. */
export function weekDots(daily, today) {
  const out = []
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i)
    out.push({ date, logged: isLoggedDay(daily?.[date]), today: i === 0 })
  }
  return out
}

/**
 * Calorie balance for the week so far (Monday to today). Days without enough
 * food logged are left out rather than counted as zero, which would make the
 * week look far better than it was.
 * days: [{ date, eaten, target }] for Monday..today (today may be partial).
 * Returns { balance, logged, todayBalance, restOfWeek } where balance > 0 means under.
 */
export function weekBalance(days, today) {
  let balance = 0
  let logged = 0
  let todayBalance = 0
  for (const d of days || []) {
    const eaten = Number(d.eaten) || 0
    const target = Number(d.target) || 0
    if (!target) continue
    if (d.date === today) {
      todayBalance = target - eaten
      if (eaten > 0) balance += todayBalance
      continue
    }
    if (eaten < LOGGED_DAY_KCAL) continue
    logged++
    balance += target - eaten
  }
  return { balance: Math.round(balance), logged, todayBalance: Math.round(todayBalance) }
}

// Rings close at: calories 90–100% of target (eating far under isn't the
// goal), protein 90%+, water 100%.
export const RING_CLOSE = { caloriesMin: 0.9, protein: 0.9, water: 1 }

/** Which of today's three rings are closed. */
export function ringsClosed({ kcal, kcalTarget, protein, proteinTarget, waterMl, waterTarget }) {
  const k = Number(kcal) || 0
  const kt = Number(kcalTarget) || 0
  const pt = Number(proteinTarget) || 0
  const wt = Number(waterTarget) || 0
  return {
    calories: kt > 0 && k >= kt * RING_CLOSE.caloriesMin && k <= kt,
    protein: pt > 0 && (Number(protein) || 0) >= pt * RING_CLOSE.protein,
    water: wt > 0 && (Number(waterMl) || 0) >= wt * RING_CLOSE.water,
  }
}

/**
 * A Monday-to-Sunday week in numbers, for the Sunday recap.
 * daily: { date: totals }, series: trend points, workouts: [{ log_date }].
 */
export function weekRecap({ start, daily = {}, targets, series = [], workouts = [], until }) {
  const end = addDays(start, 6)
  const last = until && until < end ? until : end
  const dates = []
  for (let d = start; d <= last; d = addDays(d, 1)) dates.push(d)
  const logged = dates.filter((d) => isLoggedDay(daily[d]))
  const avgKcal = logged.length ? Math.round(logged.reduce((s, d) => s + daily[d].calories, 0) / logged.length) : null
  const proteinGoal = targets?.protein ? targets.protein * RING_CLOSE.protein : null
  const proteinDays = proteinGoal ? logged.filter((d) => daily[d].protein >= proteinGoal).length : 0
  const kcalTarget = Number(targets?.calories) || 0
  const onTarget = kcalTarget
    ? logged.filter((d) => daily[d].calories >= kcalTarget * RING_CLOSE.caloriesMin && daily[d].calories <= kcalTarget).length
    : 0
  // Best day: closest to the calorie target without going over, protein as tie-break.
  let best = null
  for (const d of logged) {
    const t = daily[d]
    const score = kcalTarget ? (t.calories <= kcalTarget ? t.calories / kcalTarget : 0) + (proteinGoal && t.protein >= proteinGoal ? 0.5 : 0) : 0
    if (!best || score > best.score) best = { date: d, score }
  }
  const before = trendOn(series, addDays(start, -1)) || series.find((p) => p.date >= start && p.date <= last) || null
  const after = trendOn(series, last)
  const trendChangeKg = before && after && after.date > before.date ? after.trend - before.trend : null
  const sessions = workouts.filter((w) => w.log_date >= start && w.log_date <= last).length
  return {
    start, end, days: dates.length, logged: logged.length, avgKcal, proteinDays, onTarget,
    bestDay: best && best.score > 0 ? best.date : null, trendChangeKg, workouts: sessions,
  }
}

// ---------- Patterns (Progress → Habits) ----------

/**
 * Average calories for each weekday (Monday first) across logged days in
 * [from, to]. Partial days (under LOGGED_DAY_KCAL) are left out.
 * Returns [{ dow: 0..6, avg: number|null, n }].
 */
export function weekdayAverages(daily, from, to) {
  const acc = Array.from({ length: 7 }, (_, dow) => ({ dow, sum: 0, n: 0 }))
  for (const [date, t] of Object.entries(daily || {})) {
    if (date < from || date > to || !isLoggedDay(t)) continue
    const [y, m, d] = date.split('-').map(Number)
    const dow = (new Date(y, m - 1, d, 12).getDay() + 6) % 7
    acc[dow].sum += Number(t.calories) || 0
    acc[dow].n += 1
  }
  return acc.map(({ dow, sum, n }) => ({ dow, n, avg: n ? Math.round(sum / n) : null }))
}

/**
 * How the weight trend moved in each of the last `count` weeks (Monday to
 * Sunday, the last one ending with endIso's week). A week with no weigh-in
 * has no change (null) rather than a misleading flat 0.
 * Returns [{ start, end, changeKg }] oldest first.
 */
export function weeklyTrendChange(series, endIso, count = 12) {
  const out = []
  let start = weekStart(endIso)
  for (let i = 0; i < count; i++) {
    const end = addDays(start, 6)
    const before = trendOn(series, addDays(start, -1))
    const after = trendOn(series, end)
    const changeKg = before && after && after.date >= start ? after.trend - before.trend : null
    out.unshift({ start, end, changeKg })
    start = addDays(start, -7)
  }
  return out
}

/**
 * Where each week's calories came from: protein, carbs and fat as whole
 * percentages of calories (adding up to 100), over logged days only.
 * Returns [{ start, protein, carbs, fat, days }] oldest first; a week with no
 * logged days has nulls.
 */
export function macroShareByWeek(daily, endIso, count = 8) {
  const out = []
  let start = weekStart(endIso)
  for (let i = 0; i < count; i++) {
    let p = 0
    let c = 0
    let f = 0
    let days = 0
    for (let k = 0; k < 7; k++) {
      const t = daily?.[addDays(start, k)]
      if (!isLoggedDay(t)) continue
      days++
      p += (Number(t.protein) || 0) * 4
      c += (Number(t.carbs) || 0) * 4
      f += (Number(t.fat) || 0) * 9
    }
    const [protein, carbs, fat] = days && p + c + f > 0 ? wholePercents([p, c, f]) : [null, null, null]
    out.unshift({ start, protein, carbs, fat, days })
    start = addDays(start, -7)
  }
  return out
}

/**
 * Calories by meal across a list of entries. Returns
 * [{ meal, kcal, share }] in the order given, shares adding up to 100.
 */
export function mealSplit(entries, meals = ['breakfast', 'lunch', 'dinner', 'snack']) {
  const kcal = Object.fromEntries(meals.map((m) => [m, 0]))
  for (const e of entries || []) if (e.meal in kcal) kcal[e.meal] += entryTotals(e).calories
  const shares = wholePercents(meals.map((m) => kcal[m]))
  return meals.map((m, i) => ({ meal: m, kcal: Math.round(kcal[m]), share: shares[i] }))
}

/**
 * How a day's food compares with the target, for the logging calendar:
 * 'none' (nothing logged), 'partial' (under LOGGED_DAY_KCAL), 'under'
 * (below 90% of target), 'on' (90–100%), 'over' (above target).
 */
export function dayLevel(totals, target) {
  const kcal = Number(totals?.calories) || 0
  if (!totals?.count && kcal <= 0) return 'none'
  if (kcal < LOGGED_DAY_KCAL) return 'partial'
  const t = Number(target) || 0
  if (!t) return 'on'
  if (kcal > t) return 'over'
  return kcal >= t * RING_CLOSE.caloriesMin ? 'on' : 'under'
}

/**
 * Monday-first weeks for a calendar heatmap: `weeks` columns ending with
 * endIso's week. Days after endIso are marked future.
 * targetFor(date) gives that day's calorie target.
 * Returns [[{ date, kcal, level, future }] × 7] oldest week first.
 */
export function calendarWeeks(daily, endIso, weeks, targetFor = () => 0) {
  const cols = []
  let start = addDays(weekStart(endIso), -7 * (weeks - 1))
  for (let w = 0; w < weeks; w++) {
    const col = []
    for (let k = 0; k < 7; k++) {
      const date = addDays(start, k)
      const t = daily?.[date]
      const future = date > endIso
      col.push({ date, kcal: Math.round(Number(t?.calories) || 0), future, level: future ? 'none' : dayLevel(t, targetFor(date)) })
    }
    cols.push(col)
    start = addDays(start, 7)
  }
  return cols
}
