import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activityKcal,
  bmr,
  computeTargets,
  entryTotals,
  sumEntries,
  dailyTotals,
  trendSeries,
  weeklyRate,
  adaptiveTdee,
  inputToKg,
  latestWeight,
  latestWeighIn,
  weightStatus,
  readingStats,
  projectGoalDate,
  goalProgress,
  cmToFtIn,
  ftInToCm,
  kgToLb,
  loggingStreak,
  weekDots,
  weekBalance,
  ringsClosed,
  weekRecap,
  isLoggedDay,
} from '../src/lib/calc.js'
import { logicalToday, addDays, daysBetween, lastNDates, formatEta, formatTimeUntil } from '../src/lib/dates.js'

const year = new Date().getFullYear()
const baseProfile = {
  sex: 'male',
  birth_year: year - 35,
  height_cm: 178,
  start_weight_kg: 100,
  goal_weight_kg: 85,
  activity_level: 'moderate',
  weekly_rate_kg: 0.5,
}

test('Mifflin-St Jeor matches hand calculation', () => {
  // 10*100 + 6.25*178 - 5*35 + 5 = 1942.5
  assert.equal(bmr({ sex: 'male', weightKg: 100, heightCm: 178, age: 35 }), 1942.5)
  // female: same minus 166
  assert.equal(bmr({ sex: 'female', weightKg: 100, heightCm: 178, age: 35 }), 1776.5)
})

test('targets: deficit for 0.5 kg/week is ~550 kcal', () => {
  const t = computeTargets(baseProfile, 100)
  assert.equal(t.tdee, Math.round(1942.5 * 1.55))
  assert.ok(Math.abs(t.deficit - 550) <= 10, `deficit ${t.deficit}`)
  assert.equal(t.warnings.length, 0)
  // macros add up to roughly the calorie target
  const kcal = t.protein * 4 + t.carbs * 4 + t.fat * 9
  assert.ok(Math.abs(kcal - t.calories) < 15, `macros ${kcal} vs ${t.calories}`)
})

test('targets: rate capped at 1% body weight and floor applied', () => {
  const t = computeTargets({ ...baseProfile, sex: 'female', height_cm: 155, start_weight_kg: 60, goal_weight_kg: 50, activity_level: 'sedentary', weekly_rate_kg: 1.5 }, 60)
  assert.equal(t.plannedWeeklyLossKg, 0.6)
  assert.equal(t.calories, 1200)
  assert.equal(t.warnings.length, 2)
})

test('targets: maintenance when at or below goal', () => {
  const t = computeTargets({ ...baseProfile, goal_weight_kg: 100 }, 99)
  assert.equal(t.plannedWeeklyLossKg, 0)
  assert.equal(t.deficit, t.tdee - t.calories)
  assert.ok(Math.abs(t.deficit) <= 5)
})

test('targets: manual override wins', () => {
  const t = computeTargets({ ...baseProfile, calorie_target_override: 2100 }, 100)
  assert.equal(t.calories, 2100)
  assert.equal(t.overridden, true)
})

test('entry totals multiply by servings', () => {
  const e = { calories: 250, protein_g: 10, carbs_g: 30, fat_g: 9.5, servings: 2 }
  assert.deepEqual(entryTotals(e), { calories: 500, protein: 20, carbs: 60, fat: 19 })
  const s = sumEntries([e, { calories: 100, protein_g: 1, carbs_g: 2, fat_g: 3 }])
  assert.equal(s.calories, 600)
  const d = dailyTotals([{ ...e, log_date: '2026-11-01' }, { ...e, log_date: '2026-11-02' }])
  assert.equal(d['2026-11-01'].calories, 500)
  assert.equal(d['2026-11-02'].count, 1)
})

test('trend smooths noise and handles gaps', () => {
  const s = trendSeries([
    { log_date: '2026-11-03', weight_kg: 99 },
    { log_date: '2026-11-01', weight_kg: 100 },
    { log_date: '2026-11-10', weight_kg: 98 },
  ])
  assert.equal(s[0].date, '2026-11-01')
  assert.equal(s[0].trend, 100)
  // 2-day gap: alpha = 1 - 0.9^2 = 0.19 -> 100 - 0.19 = 99.81
  assert.equal(s[1].trend, 99.81)
  assert.ok(s[2].trend < s[1].trend && s[2].trend > 98)
})

test('weekly rate and goal projection on a steady loss', () => {
  const weights = []
  for (let i = 0; i < 60; i++) weights.push({ log_date: addDays('2026-09-01', i), weight_kg: 100 - i * (0.5 / 7) })
  const s = trendSeries(weights)
  const rate = weeklyRate(s)
  assert.ok(rate < -0.45 && rate > -0.55, `rate ${rate}`)
  const eta = projectGoalDate(s, 90, '2026-10-31', rate)
  assert.ok(eta > '2026-11-30' && eta < '2027-02-01', eta)
  assert.equal(projectGoalDate(s, 90, '2026-10-31', 0.1), null)
})

test('goal projection: already at the goal shows today even when the loss has levelled off', () => {
  const s = [{ date: '2026-10-01', weight: 89.5, trend: 89.8 }]
  assert.equal(projectGoalDate(s, 90, '2026-10-31', null), '2026-10-31')
  assert.equal(projectGoalDate(s, 90, '2026-10-31', 0.2), '2026-10-31')
  assert.equal(projectGoalDate(s, '90', '2026-10-31', 0), '2026-10-31')
})

test('goalProgress measures everything against the main goal', () => {
  const g = goalProgress(100, 80, 95)
  assert.equal(g.goalKg, 80)
  assert.equal(g.totalKg, 20)
  assert.equal(g.lostKg, 5)
  assert.equal(g.toGoalKg, 15)
  assert.equal(g.fraction, 0.25)
  assert.equal(g.reached, false)
  // strings from the database, no weigh-in yet, above the start, past the goal
  assert.equal(goalProgress('100', '80', null).toGoalKg, 20)
  assert.equal(goalProgress(100, 80, 103).fraction, 0)
  const past = goalProgress(100, 80, 78)
  assert.equal(past.toGoalKg, 0)
  assert.equal(past.fraction, 1)
  assert.equal(past.reached, true)
  // no goal, or not a loss goal
  assert.equal(goalProgress(100, null, 95), null)
  assert.equal(goalProgress(100, 100, 95), null)
})

test('targets compare a string goal weight as a number', () => {
  const p = { sex: 'male', birth_year: 1990, height_cm: 180, start_weight_kg: 100, goal_weight_kg: '85', activity_level: 'light', weekly_rate_kg: 0.5 }
  const t = computeTargets(p, 100)
  assert.ok(t.plannedDeficit > 0)
  assert.equal(t.protein, Math.round(Math.min(1.8 * 85, (t.calories * 0.4) / 4)))
})

test('adaptive TDEE recovers true maintenance from synthetic data', () => {
  // True TDEE 2600, eating 2050 -> 550/day deficit -> 0.5 kg/week
  const daily = {}
  const weights = []
  const start = '2026-09-01'
  for (let i = 0; i < 50; i++) {
    const d = addDays(start, i)
    daily[d] = { calories: 2050 }
    weights.push({ log_date: d, weight_kg: 100 - (i * 550) / 7700 })
  }
  const res = adaptiveTdee({ daily, series: trendSeries(weights), endDate: addDays(start, 49) })
  assert.ok(res, 'should produce an estimate')
  assert.ok(Math.abs(res.tdee - 2600) <= 60, `tdee ${res.tdee}`)
  assert.equal(res.confidence, 'high')
})

test('adaptive TDEE refuses with too little data', () => {
  const res = adaptiveTdee({ daily: { '2026-11-01': { calories: 2000 } }, series: [], endDate: '2026-11-05' })
  assert.equal(res, null)
})

test('logical day respects day-start hour', () => {
  const lateNight = new Date(2026, 10, 7, 2, 30) // 7 Nov 02:30
  assert.equal(logicalToday(4, lateNight), '2026-11-06')
  assert.equal(logicalToday(0, lateNight), '2026-11-07')
  assert.equal(daysBetween('2026-10-30', '2026-11-02'), 3)
  assert.deepEqual(lastNDates('2026-11-02', 3), ['2026-10-31', '2026-11-01', '2026-11-02'])
})

test('unit conversions round-trip', () => {
  assert.deepEqual(cmToFtIn(178), { ft: 5, in: 10 })
  assert.ok(Math.abs(ftInToCm(5, 10) - 177.8) < 0.01)
  assert.ok(Math.abs(kgToLb(100) - 220.46) < 0.01)
})

import {
  treadmillKcal,
  homeWorkoutKcal,
  estimateWorkoutKcal,
  exerciseAllowance,
  workoutSummary,
  kmhToMph,
  mphToKmh,
} from '../src/lib/calc.js'

test('treadmill burn uses ACSM walking/running equations (net kcal)', () => {
  // 100 kg, 5 km/h flat, 30 min: net VO2 = 0.1*83.33 = 8.33 -> 8.33*0.1*5*30 = 125
  assert.equal(treadmillKcal({ weightKg: 100, minutes: 30, speedKmh: 5, inclinePct: 0 }), 125)
  // Same walk at 10% incline adds 1.8*83.33*0.1 = 15 -> net 23.33 -> 350
  assert.equal(treadmillKcal({ weightKg: 100, minutes: 30, speedKmh: 5, inclinePct: 10 }), 350)
  // Running 10 km/h flat, 30 min: net 0.2*166.67 = 33.33 -> 500 (~1 kcal/kg/km)
  assert.equal(treadmillKcal({ weightKg: 100, minutes: 30, speedKmh: 10 }), 500)
  // Auto mode: >= 8 km/h counts as running unless told otherwise
  assert.ok(treadmillKcal({ weightKg: 80, minutes: 20, speedKmh: 8.5, mode: 'walk' }) < treadmillKcal({ weightKg: 80, minutes: 20, speedKmh: 8.5 }))
  // Declines are treated as flat, missing inputs give 0
  assert.equal(treadmillKcal({ weightKg: 100, minutes: 30, speedKmh: 5, inclinePct: -3 }), 125)
  assert.equal(treadmillKcal({ weightKg: 100, minutes: 0, speedKmh: 5 }), 0)
})

test('home workout burn uses net METs', () => {
  // Hard bodyweight circuit MET 8 -> (8-1)*100kg*20/60 = 233
  assert.equal(homeWorkoutKcal({ weightKg: 100, minutes: 20, activity: 'bodyweight', intensity: 'hard' }), 233)
  // Light mobility MET 2.3 -> 1.3*90*10/60 = 19.5 (19.4999… in floating point) -> 19
  assert.equal(homeWorkoutKcal({ weightKg: 90, minutes: 10, activity: 'mobility', intensity: 'light' }), 19)
  assert.equal(estimateWorkoutKcal({ kind: 'home', duration_min: 20, activity: 'bodyweight', intensity: 'hard' }, 100), 233)
  assert.equal(estimateWorkoutKcal({ kind: 'treadmill', duration_min: 30, speed_kmh: 5, incline_pct: 0 }, 100), 125)
})

test('exercise allowance and weekly summary', () => {
  assert.equal(exerciseAllowance(300, 0), 0)
  assert.equal(exerciseAllowance(300, 50), 150)
  const s = workoutSummary([
    { kind: 'treadmill', duration_min: 30, speed_kmh: 5, calories_burned: 125 },
    { kind: 'home', activity: 'weights', duration_min: 25, calories_burned: 150 },
    { kind: 'home', activity: 'mobility', duration_min: 10, calories_burned: 20 },
  ])
  assert.deepEqual(s, { sessions: 3, minutes: 65, kcal: 295, strength: 1, treadmill: 1, treadmillKm: 2.5, guided: 0 })
  assert.ok(Math.abs(kmhToMph(mphToKmh(3)) - 3) < 1e-9)
})

test('weight input accepts a comma decimal and blanks', () => {
  assert.equal(inputToKg('80,5', 'metric'), 80.5)
  assert.ok(Math.abs(inputToKg(' 200 ', 'imperial') - 90.718) < 0.01)
  assert.equal(inputToKg('', 'metric'), null)
  assert.equal(inputToKg('abc', 'metric'), null)
})

test('adaptive TDEE ignores a weigh-in from long before the window', () => {
  const end = '2026-10-31'
  const start = addDays(end, -20)
  const daily = {}
  for (let i = 0; i < 21; i++) daily[addDays(start, i)] = { calories: 2200 }
  // One old weigh-in 60 days back at a much higher weight, then steady weights in the window.
  const weights = [{ log_date: addDays(end, -80), weight_kg: 110 }]
  for (let i = 0; i < 21; i += 2) weights.push({ log_date: addDays(start, i), weight_kg: 90 })
  const res = adaptiveTdee({ daily, series: trendSeries(weights), endDate: end })
  assert.ok(res, 'should still estimate')
  assert.ok(res.spanDays <= 21, `span ${res.spanDays} should stay inside the window`)
})

test('adaptive target uses the planned deficit, so re-applying it does not drift', async () => {
  const { adaptiveTarget } = await import('../src/lib/calc.js')
  const t1 = computeTargets(baseProfile, 100)
  const adaptive = { tdee: 2600 }
  const first = adaptiveTarget(adaptive, t1)
  const t2 = computeTargets({ ...baseProfile, calorie_target_override: first }, 100)
  assert.equal(adaptiveTarget(adaptive, t2), first)
  assert.ok(Math.abs(first - (2600 - 550)) <= 10, `first ${first}`)
})

test('adaptive target never goes below the floor', async () => {
  const { adaptiveTarget } = await import('../src/lib/calc.js')
  const t = computeTargets({ ...baseProfile, sex: 'female' }, 100)
  assert.equal(adaptiveTarget({ tdee: 1300 }, t), 1200)
})

test('manual target: no "raised to the minimum" warning', () => {
  const t = computeTargets({ ...baseProfile, sex: 'female', height_cm: 150, start_weight_kg: 55, goal_weight_kg: 50, activity_level: 'sedentary', calorie_target_override: 1400 }, 55)
  assert.equal(t.calories, 1400)
  assert.ok(!t.warnings.some((w) => /raised/.test(w)), t.warnings.join())
})

// ---------- Meal breakdown ----------
import { macroBreakdown, wholePercents } from '../src/lib/calc.js'

test('wholePercents always sums to 100 and handles zeros', () => {
  assert.deepEqual(wholePercents([1, 1, 1]), [34, 33, 33])
  assert.equal(wholePercents([10, 20, 33.3]).reduce((s, v) => s + v, 0), 100)
  assert.deepEqual(wholePercents([0, 0]), [0, 0])
  assert.deepEqual(wholePercents([5, -3]), [100, 0])
})

test('macroBreakdown: calories by macro, share of day and foods sorted', () => {
  const entries = [
    { id: 'a', name: 'Ackee and saltfish', servings: 1, calories: 380, protein_g: 22, carbs_g: 8, fat_g: 29 },
    { id: 'b', name: 'Fried dumpling', servings: 2, calories: 170, protein_g: 3, carbs_g: 22, fat_g: 8 },
  ]
  const b = macroBreakdown(entries, { calories: 2000, protein: 150, carbs: 200, fat: 60 })
  assert.equal(b.totals.calories, 720)
  assert.deepEqual(b.kcalFrom, { protein: 112, carbs: 208, fat: 405 })
  assert.equal(b.split.protein + b.split.carbs + b.split.fat, 100)
  assert.equal(b.split.fat, 56)
  assert.equal(b.ofDay.calories, 36)
  assert.equal(b.ofDay.protein, 19)
  assert.deepEqual(b.items.map((i) => i.id), ['a', 'b'])
  assert.equal(b.items[0].share + b.items[1].share, 100)
})

test('macroBreakdown: empty meal and no targets', () => {
  const b = macroBreakdown([], null)
  assert.equal(b.totals.calories, 0)
  assert.deepEqual(b.split, { protein: 0, carbs: 0, fat: 0 })
  assert.equal(b.ofDay.calories, null)
  assert.deepEqual(b.items, [])
})

test('weekStart is the Monday of the week', async () => {
  const { weekStart } = await import('../src/lib/calc.js')
  assert.equal(weekStart('2026-11-08'), '2026-11-02') // Sunday → Monday before
  assert.equal(weekStart('2026-11-09'), '2026-11-09') // Monday
  assert.equal(weekStart('2026-11-01'), '2026-10-26')
})

test('bucketAverages: daily, weekly and monthly averages ending today', async () => {
  const { bucketAverages, bucketStats } = await import('../src/lib/calc.js')
  const pts = [
    { date: '2026-11-08', value: 100 },
    { date: '2026-11-07', value: 200 },
    { date: '2026-11-02', value: 300 },
    { date: '2026-10-31', value: 50 },
    { date: '2026-11-09', value: 999 }, // after the end date: ignored
    { date: '2026-11-06', value: 'x' }, // not a number: ignored
  ]
  const days = bucketAverages(pts, 'day', '2026-11-08', 3)
  assert.deepEqual(days.map((b) => b.key), ['2026-11-06', '2026-11-07', '2026-11-08'])
  assert.deepEqual(days.map((b) => b.value), [null, 200, 100])

  const weeks = bucketAverages(pts, 'week', '2026-11-08', 2)
  assert.deepEqual(weeks.map((b) => b.key), ['2026-10-26', '2026-11-02'])
  assert.equal(weeks[1].end, '2026-11-08')
  assert.equal(weeks[1].value, 200) // (100 + 200 + 300) / 3
  assert.equal(weeks[0].value, 50)

  const months = bucketAverages(pts, 'month', '2026-11-08', 3)
  assert.deepEqual(months.map((b) => b.key), ['2026-09-01', '2026-10-01', '2026-11-01'])
  assert.equal(months[1].end, '2026-10-31')
  assert.equal(months[2].value, 200)
  assert.equal(months[0].value, null)

  // Month stepping crosses the year boundary.
  assert.deepEqual(bucketAverages([], 'month', '2026-01-15', 2).map((b) => b.key), ['2025-12-01', '2026-01-01'])

  const s = bucketStats(weeks)
  assert.equal(s.avg, 125)
  assert.equal(s.change, 150)
  assert.equal(bucketStats(bucketAverages([], 'day', '2026-11-08', 3)), null)
})

test('bucketAverages with agg "last" keeps the latest value in each bucket', async () => {
  const { bucketAverages } = await import('../src/lib/calc.js')
  const pts = [
    { date: '2026-11-02', value: 2.5 },
    { date: '2026-11-05', value: 5 },
    { date: '2026-11-03', value: 2.5 },
  ]
  const [wk] = bucketAverages(pts, 'week', '2026-11-08', 1, 'last')
  assert.equal(wk.value, 5)
  assert.equal(bucketAverages(pts, 'week', '2026-11-08', 1)[0].value, 10 / 3)
})

test('goal ETA fits a small tile and says how far away it is', () => {
  assert.equal(formatEta('2026-12-20', '2026-11-09'), '20 Dec')
  assert.equal(formatEta('2027-05-20', '2026-11-09'), 'May ’27')
  assert.equal(formatTimeUntil('2026-11-12', '2026-11-09'), 'in 3 days')
  assert.equal(formatTimeUntil('2026-11-10', '2026-11-09'), 'in 1 day')
  assert.equal(formatTimeUntil('2026-12-20', '2026-11-09'), 'in 6 weeks')
  assert.equal(formatTimeUntil('2027-09-01', '2026-11-09'), 'in 10 months')
  assert.equal(formatTimeUntil('2029-11-09', '2026-11-09'), 'in 3 years')
  assert.equal(formatTimeUntil('2026-11-09', '2026-11-09'), 'now')
})

test('latestWeight is the most recent weigh-in, not the smoothed trend', () => {
  assert.equal(latestWeight([]), null)
  const s = trendSeries([
    { log_date: '2026-01-03', weight_kg: 98 },
    { log_date: '2026-01-01', weight_kg: 100 },
    { log_date: '2026-01-02', weight_kg: 100 },
  ])
  assert.equal(latestWeight(s), 98)
  assert.notEqual(s[s.length - 1].trend, 98)
})

test('latestWeighIn counts a second reading the same day (the trend does not)', () => {
  assert.equal(latestWeighIn([]), null)
  assert.equal(latestWeighIn(null), null)
  const w = [
    { id: 'a', log_date: '2026-01-01', weight_kg: 100, weighed_at: '2026-01-01T12:00:00Z' },
    { id: 'b', log_date: '2026-01-02', weight_kg: 99, weighed_at: '2026-01-02T12:00:00Z' },
    { id: 'c', log_date: '2026-01-02', weight_kg: 98.4, weighed_at: '2026-01-02T22:00:00+00:00' },
    { id: 'd', log_date: '2026-01-02', weight_kg: 97, weighed_at: null }, // old row with no time: earliest
  ]
  assert.equal(latestWeighIn(w).id, 'c')
  // In any order, and up to a given day.
  assert.equal(latestWeighIn([...w].reverse()).id, 'c')
  assert.equal(latestWeighIn(w, '2026-01-01').id, 'a')
  assert.equal(latestWeighIn(w, '2025-12-31'), null)
  // The trend still uses the day's first reading.
  assert.equal(trendSeries(w).at(-1).weight, 97)
})

test('other activities use their MET, scaled for effort, net of resting', () => {
  // Cycling (MET 7), 100 kg, 60 min: (7 - 1) x 100 = 600 kcal
  assert.equal(activityKcal({ weightKg: 100, minutes: 60, met: 7 }), 600)
  assert.equal(activityKcal({ weightKg: 100, minutes: 60, met: 7, intensity: 'hard' }), 775) // 8.75 MET
  assert.equal(activityKcal({ weightKg: 100, minutes: 60, met: 7, intensity: 'light' }), 425) // 5.25 MET
  assert.equal(activityKcal({ weightKg: 100, minutes: 30, met: 1.1, intensity: 'light' }), 0) // never negative
  assert.equal(activityKcal({ weightKg: 0, minutes: 30, met: 7 }), 0)
  assert.equal(estimateWorkoutKcal({ kind: 'other', duration_min: 30, met: 7, intensity: 'moderate' }, 100), 300)
  assert.equal(estimateWorkoutKcal({ kind: 'other', duration_min: 60 }, 100), 300) // unknown type: MET 4
})

test('trendSeries: several weigh-ins on a day count once, as the first of the day', () => {
  const s = trendSeries([
    { log_date: '2026-11-02', weight_kg: 101.5, weighed_at: '2026-11-02T23:00:00.000Z' }, // evening
    { log_date: '2026-11-01', weight_kg: 100 },
    { log_date: '2026-11-02', weight_kg: 99.8, weighed_at: '2026-11-02T11:00:00+00:00' }, // morning
  ])
  assert.equal(s.length, 2)
  assert.equal(s[1].weight, 99.8)
  // A row without a time (logged before times existed) counts as the earliest.
  const t = trendSeries([
    { log_date: '2026-11-02', weight_kg: 99, weighed_at: '2026-11-02T06:00:00Z' },
    { log_date: '2026-11-02', weight_kg: 98 },
  ])
  assert.equal(t[0].weight, 98)
})

// ---------- Motivation ----------

const fullDay = { calories: 1800, protein: 150 }
const dayMap = (dates, totals = fullDay) => Object.fromEntries(dates.map((d) => [d, totals]))

test('isLoggedDay needs 500 kcal', () => {
  assert.equal(isLoggedDay({ calories: 499 }), false)
  assert.equal(isLoggedDay({ calories: 500 }), true)
  assert.equal(isLoggedDay(undefined), false)
})

test('loggingStreak counts consecutive logged days, today pending', () => {
  const daily = dayMap(['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'])
  const s = loggingStreak(daily, '2026-11-20')
  assert.equal(s.days, 5)
  assert.equal(s.todayLogged, false)
  assert.equal(s.since, '2026-11-15')
  daily['2026-11-20'] = fullDay
  assert.equal(loggingStreak(daily, '2026-11-20').days, 6)
  assert.equal(loggingStreak(daily, '2026-11-20').todayLogged, true)
})

test('loggingStreak forgives one missed day a week, not two close together', () => {
  // 10..13 logged, 14 missed, 15..19 logged
  const daily = dayMap(['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'])
  const s = loggingStreak(daily, '2026-11-19')
  assert.equal(s.days, 9)
  assert.deepEqual(s.restDays, ['2026-11-14'])
  // A second miss 3 days earlier (11th) ends it at the 12th.
  delete daily['2026-11-11']
  const s2 = loggingStreak(daily, '2026-11-19')
  assert.equal(s2.days, 7) // 12, 13, 15..19
  assert.equal(s2.since, '2026-11-12')
  // Two missed in a row is never forgiven.
  const d3 = dayMap(['2026-11-10', '2026-11-11', '2026-11-14', '2026-11-15'])
  assert.equal(loggingStreak(d3, '2026-11-15').days, 2)
})

test('loggingStreak: yesterday missed and today not logged yet keeps the streak alive', () => {
  const daily = dayMap(['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'])
  const s = loggingStreak(daily, '2026-11-22')
  assert.equal(s.days, 4)
  assert.deepEqual(s.restDays, ['2026-11-21'])
  assert.equal(s.todayLogged, false)
  // Two days missed before today: gone.
  assert.equal(loggingStreak(daily, '2026-11-23').days, 0)
})

test('loggingStreak ignores light days and is 0 with nothing logged', () => {
  assert.equal(loggingStreak({}, '2026-11-20').days, 0)
  assert.equal(loggingStreak({ '2026-11-19': { calories: 200 } }, '2026-11-20').days, 0)
  // A rest day with nothing logged before it doesn't count.
  const s = loggingStreak(dayMap(['2026-11-19']), '2026-11-20')
  assert.equal(s.days, 1)
  assert.deepEqual(s.restDays, [])
})

test('weekDots gives the 7 days ending today', () => {
  const dots = weekDots(dayMap(['2026-11-20', '2026-11-18']), '2026-11-20')
  assert.equal(dots.length, 7)
  assert.equal(dots[0].date, '2026-11-14')
  assert.deepEqual(dots.map((d) => d.logged), [false, false, false, false, true, false, true])
  assert.equal(dots[6].today, true)
})

test('weekBalance skips unlogged days and counts a started today', () => {
  const days = [
    { date: '2026-11-16', eaten: 1500, target: 2000 }, // +500
    { date: '2026-11-17', eaten: 0, target: 2000 }, // not logged: skipped
    { date: '2026-11-18', eaten: 2300, target: 2000 }, // −300
    { date: '2026-11-19', eaten: 1600, target: 2200 }, // +600 (exercise day)
    { date: '2026-11-20', eaten: 2400, target: 2000 }, // today −400
  ]
  const b = weekBalance(days, '2026-11-20')
  assert.equal(b.balance, 400)
  assert.equal(b.logged, 3)
  assert.equal(b.todayBalance, -400)
  // Nothing eaten today yet: today's full target isn't banked.
  const b2 = weekBalance([...days.slice(0, 4), { date: '2026-11-20', eaten: 0, target: 2000 }], '2026-11-20')
  assert.equal(b2.balance, 800)
})

test('ringsClosed', () => {
  const base = { kcalTarget: 2000, proteinTarget: 150, waterTarget: 2500 }
  assert.deepEqual(ringsClosed({ ...base, kcal: 1900, protein: 140, waterMl: 2500 }), { calories: true, protein: true, water: true })
  assert.deepEqual(ringsClosed({ ...base, kcal: 1500, protein: 100, waterMl: 2000 }), { calories: false, protein: false, water: false })
  assert.equal(ringsClosed({ ...base, kcal: 2100 }).calories, false) // over is not closed
  assert.deepEqual(ringsClosed({ kcal: 100 }), { calories: false, protein: false, water: false })
})

test('weekRecap summarises Monday to Sunday', () => {
  const daily = {
    '2026-11-09': { calories: 1900, protein: 150 },
    '2026-11-10': { calories: 2300, protein: 120 },
    '2026-11-11': { calories: 300, protein: 20 }, // not a logged day
    '2026-11-12': { calories: 1950, protein: 100 },
  }
  const series = [
    { date: '2026-11-08', trend: 100 },
    { date: '2026-11-12', trend: 99.4 },
    { date: '2026-11-15', trend: 99.1 },
  ]
  const r = weekRecap({ start: '2026-11-09', daily, targets: { calories: 2000, protein: 150 }, series, workouts: [{ log_date: '2026-11-10' }, { log_date: '2026-11-20' }] })
  assert.equal(r.end, '2026-11-15')
  assert.equal(r.logged, 3)
  assert.equal(r.avgKcal, 2050)
  assert.equal(r.proteinDays, 1)
  assert.equal(r.onTarget, 2)
  assert.equal(r.bestDay, '2026-11-09')
  assert.ok(Math.abs(r.trendChangeKg - -0.9) < 1e-9)
  assert.equal(r.workouts, 1)
  // Partial week (until Wednesday)
  assert.equal(weekRecap({ start: '2026-11-09', daily, targets: { calories: 2000 }, until: '2026-11-11' }).days, 3)
})

// ---------- Patterns ----------
import { weekdayAverages, weeklyTrendChange, macroShareByWeek, mealSplit, dayLevel, calendarWeeks } from '../src/lib/calc.js'

test('weekdayAverages is Monday first and skips partial days', () => {
  // 2026-11-16 is a Monday
  const daily = {
    '2026-11-16': { calories: 2000, count: 3 },
    '2026-11-23': { calories: 1800, count: 3 },
    '2026-11-21': { calories: 2600, count: 4 }, // Saturday
    '2026-11-17': { calories: 300, count: 1 }, // partial: ignored
    '2026-10-01': { calories: 9000, count: 9 }, // outside the window
  }
  const w = weekdayAverages(daily, '2026-11-01', '2026-11-30')
  assert.equal(w.length, 7)
  assert.deepEqual(w[0], { dow: 0, n: 2, avg: 1900 })
  assert.equal(w[1].avg, null)
  assert.equal(w[5].avg, 2600)
})

test('weeklyTrendChange uses the trend at each week end and leaves empty weeks null', () => {
  const series = [
    { date: '2026-11-01', trend: 100, weight: 100 }, // Sunday before
    { date: '2026-11-04', trend: 99.5, weight: 99 },
    { date: '2026-11-08', trend: 99.2, weight: 99 }, // Sunday
    { date: '2026-11-20', trend: 98.6, weight: 98 },
  ]
  const w = weeklyTrendChange(series, '2026-11-21', 3)
  assert.deepEqual(w.map((x) => x.start), ['2026-11-02', '2026-11-09', '2026-11-16'])
  assert.ok(Math.abs(w[0].changeKg - -0.8) < 1e-9)
  assert.equal(w[1].changeKg, null) // no weigh-in that week
  assert.ok(Math.abs(w[2].changeKg - -0.6) < 1e-9)
})

test('macroShareByWeek gives calorie shares adding to 100', () => {
  const daily = { '2026-11-16': { calories: 2000, protein: 100, carbs: 200, fat: 80, count: 3 } }
  const [prev, cur] = macroShareByWeek(daily, '2026-11-21', 2)
  assert.equal(prev.days, 0)
  assert.equal(prev.protein, null)
  assert.equal(cur.days, 1)
  assert.equal(cur.protein + cur.carbs + cur.fat, 100)
  assert.equal(cur.protein, 21) // 400 of 1920 kcal
})

test('mealSplit totals calories by meal', () => {
  const s = mealSplit([
    { meal: 'breakfast', calories: 300, servings: 1 },
    { meal: 'dinner', calories: 350, servings: 2 },
    { meal: 'snack', calories: 100, servings: 1 },
  ])
  assert.deepEqual(s.map((x) => x.kcal), [300, 0, 700, 100])
  assert.equal(s.reduce((a, x) => a + x.share, 0), 100)
})

test('dayLevel and calendarWeeks', () => {
  assert.equal(dayLevel(undefined, 2000), 'none')
  assert.equal(dayLevel({ calories: 200, count: 1 }, 2000), 'partial')
  assert.equal(dayLevel({ calories: 1500, count: 3 }, 2000), 'under')
  assert.equal(dayLevel({ calories: 1900, count: 3 }, 2000), 'on')
  assert.equal(dayLevel({ calories: 2100, count: 3 }, 2000), 'over')
  const cols = calendarWeeks({ '2026-11-20': { calories: 1900, count: 2 } }, '2026-11-20', 2, () => 2000)
  assert.equal(cols.length, 2)
  assert.equal(cols[1][0].date, '2026-11-16')
  assert.equal(cols[1][4].level, 'on')
  assert.equal(cols[1][5].future, true)
})

// ---------------------------------------------------------------- form values mid-edit
import { validServings, kcalLooksWrong, KCAL_CHECK } from '../src/lib/calc.js'

test('entryTotals treats unusable field values as 0, never NaN', () => {
  for (const bad of ['', 'abc', '-', undefined, null]) {
    const t = entryTotals({ servings: bad === undefined ? undefined : 1, calories: bad, protein_g: bad, carbs_g: 10, fat_g: 2 })
    assert.ok(Object.values(t).every(Number.isFinite), `NaN for ${bad}`)
  }
  assert.deepEqual(entryTotals({ servings: 'abc', calories: 300, protein_g: 10, carbs_g: 10, fat_g: 10 }), { calories: 0, protein: 0, carbs: 0, fat: 0 })
  assert.equal(entryTotals({ calories: 200 }).calories, 200) // servings default 1
})

test('validServings accepts positive numbers only', () => {
  assert.equal(validServings('1.5'), 1.5)
  assert.equal(validServings(2), 2)
  for (const bad of ['', '0', 0, '-1', 'abc', null, undefined, NaN, Infinity]) assert.equal(validServings(bad), null, String(bad))
})

test('kcalLooksWrong flags one item over the check, counting servings', () => {
  assert.equal(kcalLooksWrong({ calories: KCAL_CHECK, servings: 1 }), false)
  assert.equal(kcalLooksWrong({ calories: 45000, servings: 1 }), true) // an extra zero
  assert.equal(kcalLooksWrong({ calories: 1800, servings: 3 }), true)
  assert.equal(kcalLooksWrong({ calories: 'abc', servings: 1 }), false)
})

test('weightStatus: where you are, from the newest reading', () => {
  assert.equal(weightStatus({ weights: [], series: [], startKg: 100, goalKg: 85, today: '2026-01-10' }), null)
  const weights = [
    { id: 'a', log_date: '2026-01-01', weight_kg: 100, weighed_at: '2026-01-01T12:00:00Z' },
    { id: 'b', log_date: '2026-01-09', weight_kg: 98, weighed_at: '2026-01-09T12:00:00Z' },
    { id: 'c', log_date: '2026-01-10', weight_kg: 97.5, weighed_at: '2026-01-10T07:00:00Z' },
    { id: 'd', log_date: '2026-01-10', weight_kg: 97, weighed_at: '2026-01-10T20:00:00Z' },
  ]
  const series = trendSeries(weights)
  const s = weightStatus({ weights, series, startKg: 101, goalKg: 91, today: '2026-01-10' })
  assert.equal(s.newest.id, 'd')
  assert.equal(s.currentKg, 97)
  assert.equal(s.prev.id, 'c') // the earlier reading the same day
  assert.equal(s.sinceLastKg, -0.5)
  assert.equal(s.sinceStartKg, -4)
  assert.equal(s.goal.toGoalKg, 6)
  assert.equal(s.goal.fraction, 0.4)
  // Trend now vs the trend on 3 Jan (last point on or before: 1 Jan).
  assert.equal(s.weekKg, Math.round((series.at(-1).trend - series[0].trend) * 100) / 100)
  assert.ok(s.weekKg < 0)
  // Nothing 7+ days back: no weekly change rather than a made-up one.
  const recent = weights.slice(1)
  assert.equal(weightStatus({ weights: recent, series: trendSeries(recent), startKg: 101, goalKg: 91, today: '2026-01-10' }).weekKg, null)
  // No start weight: no since-start or goal figures.
  const bare = weightStatus({ weights, series, startKg: null, goalKg: null, today: '2026-01-10' })
  assert.equal(bare.sinceStartKg, null)
  assert.equal(bare.goal, null)
})

test('readingStats uses actual readings, not the trend', () => {
  const w = [
    { log_date: '2026-01-01', weight_kg: 100 },
    { log_date: '2026-01-05', weight_kg: 96 },
    { log_date: '2026-01-05', weight_kg: 97 },
    { log_date: '2026-01-09', weight_kg: 98 },
  ]
  assert.deepEqual(readingStats(w, '2026-01-02', '2026-01-09'), { avg: 97, min: 96, max: 98, count: 3 })
  assert.equal(readingStats(w, '2026-02-01', '2026-02-28'), null)
})

// ---------- Guided sessions ----------

import {
  sessionKcal,
  rpeFactor,
  burnRange,
  isGuided,
  guidedSets,
  rpeIntensity,
  loadStep,
  roundLoad,
  formatLoad,
  estimateWorkoutKcal as estimateKcal,
  workoutSummary as summary,
  REST_MET,
  IDLE_MET,
  REST_CAP_S,
} from '../src/lib/calc.js'

test('sessionKcal counts work at the exercise MET and rest at REST_MET', () => {
  // 95 kg, 10 sets of 45 s at MET 7 with 80 s rest: 6 x 95 x 0.125 h + 0.8 x 95 x 0.222 h = 71.25 + 16.9
  const sets = Array.from({ length: 10 }, () => ({ met: 7, sec: 45, rest: 80 }))
  const r = sessionKcal({ weightKg: 95, sets })
  assert.equal(r.kcal, 88)
  assert.equal(r.activeMin, 7.5)
  assert.equal(r.restMin, 13.3)
  assert.deepEqual([r.low, r.high], [66, 110])
})

test('sessionKcal: long waits count as standing still, not recovery', () => {
  const kg = 80
  const capped = sessionKcal({ weightKg: kg, sets: [{ met: 5, sec: 0, rest: REST_CAP_S + 600 }] })
  const expected = ((REST_MET - 1) * kg * REST_CAP_S + (IDLE_MET - 1) * kg * 600) / 3600
  assert.equal(capped.kcal, Math.round(expected))
})

test('sessionKcal: how hard it felt scales the work, not the rest', () => {
  const sets = [{ met: 6, sec: 600, rest: 0 }]
  const easy = sessionKcal({ weightKg: 100, sets, rpe: 3 }).kcal
  const mid = sessionKcal({ weightKg: 100, sets }).kcal
  const hard = sessionKcal({ weightKg: 100, sets, rpe: 10 }).kcal
  assert.ok(easy < mid && mid < hard)
  assert.equal(mid, 83) // 5 x 100 x 1/6 h
  assert.equal(rpeFactor(null), 1)
  assert.equal(rpeFactor(1), 0.8)
  assert.equal(rpeFactor(10), 1.2)
  assert.equal(rpeFactor(6.5), 1)
})

test('sessionKcal: nothing sensible in, zero out', () => {
  assert.equal(sessionKcal({ weightKg: 0, sets: [{ met: 6, sec: 600 }] }).kcal, 0)
  assert.equal(sessionKcal({ weightKg: 90, sets: [] }).kcal, 0)
  assert.equal(sessionKcal({ weightKg: 90, sets: [{ met: 6, sec: -5, rest: -5 }] }).kcal, 0)
})

test('burnRange is a quarter either way', () => {
  assert.deepEqual(burnRange(200), { low: 150, high: 250 })
  assert.deepEqual(burnRange(-3), { low: 0, high: 0 })
})

test('isGuided and guidedSets read timed sets, skipping skipped ones', () => {
  const w = {
    exercises: [
      { ex: 'goblet_squat', name: 'Goblet squat', sets: 2, reps: '10', log: [{ reps: 10, sec: 40, rest: 60 }, { skip: true, sec: 0, rest: 0 }] },
      { ex: 'plank', name: 'Plank', sets: 1, reps: '30s', log: [{ sec: 30, rest: 0 }] },
    ],
  }
  assert.equal(isGuided(w), true)
  assert.equal(isGuided({ exercises: [{ name: 'Squats', sets: 3, reps: '12' }] }), false)
  assert.equal(isGuided(null), false)
  const mets = { goblet_squat: 7, plank: 4 }
  assert.deepEqual(guidedSets(w, (id) => mets[id]), [{ met: 7, sec: 40, rest: 60 }, { met: 4, sec: 30, rest: 0 }])
  // estimateWorkoutKcal uses the sets when it knows the METs, and the old way when it doesn't.
  const kcal = estimateKcal({ ...w, kind: 'home', activity: 'weights', duration_min: 30 }, 90, (id) => mets[id])
  assert.equal(kcal, sessionKcal({ weightKg: 90, sets: guidedSets(w, (id) => mets[id]) }).kcal)
  assert.notEqual(estimateKcal({ ...w, kind: 'home', activity: 'weights', duration_min: 30 }, 90), kcal)
  assert.equal(summary([w, { exercises: [] }]).guided, 1)
})

test('rpeIntensity maps a 1–10 rating onto light, moderate and hard', () => {
  assert.equal(rpeIntensity(3), 'light')
  assert.equal(rpeIntensity(6), 'moderate')
  assert.equal(rpeIntensity(9), 'hard')
  assert.equal(rpeIntensity(null), 'moderate')
})

test('loads: steps, snapping and display follow the units', () => {
  assert.equal(loadStep('db', 'metric', 6), 1)
  assert.equal(loadStep('db', 'metric', 12), 2)
  assert.equal(loadStep('stack', 'metric'), 5)
  assert.ok(Math.abs(loadStep('db', 'imperial', 5) - 2.5 / 2.2046226218) < 1e-9)
  assert.ok(Math.abs(loadStep('stack', 'imperial') - 10 / 2.2046226218) < 1e-9)
  assert.equal(roundLoad(11.3, 'db', 'metric'), 11.5)
  assert.equal(roundLoad(12, 'stack', 'metric'), 12.5)
  assert.equal(formatLoad(roundLoad(11, 'db', 'imperial'), 'imperial'), '25 lb')
  assert.equal(formatLoad(12, 'metric'), '12 kg')
  assert.equal(formatLoad(0, 'metric'), '')
  assert.equal(roundLoad(0, 'db', 'metric'), 0)
})

test('typed numbers: thousands and decimal commas both read correctly', async () => {
  const { parseNum, parseAmount } = await import('../src/lib/calc.js')
  assert.equal(parseNum('1,200'), 1200)
  assert.equal(parseNum('1,234.5'), 1234.5)
  assert.equal(parseNum('1,5'), 1.5)
  assert.equal(parseNum(' 12.5 '), 12.5)
  assert.ok(Number.isNaN(parseNum('')))
  assert.ok(Number.isNaN(parseNum('abc')))
  assert.equal(parseAmount('-5'), 0)
  assert.equal(parseAmount('abc'), 0)
})
