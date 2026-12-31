import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BADGE_GROUPS, STEP_KG, awardInputs, buildMilestones, celebrations, computeBadges, keepEarned, longestStreak, milestoneProgress, newBadges, notesByBadge, returnDates, seenIdsOf, streakReachedOn,
} from '../src/lib/milestones.js'
import { lbToKg, trendSeries } from '../src/lib/calc.js'
import { addDays, formatMonth } from '../src/lib/dates.js'

const series = (pairs) => pairs.map(([date, trend]) => ({ date, trend, weight: trend }))

test('mini milestones every 5 lb plus 5%, 10% and the goal', () => {
  const start = lbToKg(300)
  const goal = lbToKg(250)
  const ms = buildMilestones({ startKg: start, goalKg: goal, units: 'imperial' })
  const lb = ms.map((m) => Math.round((m.targetKg / lbToKg(1)) * 10) / 10)
  // 5% of 300 = 285 lb and 10% = 270 lb replace the 285 and 270 steps
  assert.deepEqual(lb, [295, 290, 285, 280, 275, 270, 265, 260, 255, 250])
  assert.deepEqual(ms.map((m) => m.kind), ['step', 'step', 'health', 'step', 'step', 'health', 'step', 'step', 'step', 'goal'])
  assert.ok(ms.every((m, i) => i === 0 || m.targetKg < ms[i - 1].targetKg), 'heaviest first')
})

test('metric uses 2 kg steps and no step right next to the goal', () => {
  const ms = buildMilestones({ startKg: 90, goalKg: 83.5, units: 'metric' })
  // steps at 88 and 86 kg; 5% = 85.5 kg replaces the 86 kg step; 84 kg is too close to the goal
  assert.deepEqual(ms.map((m) => m.id), ['step-1', 'pct-5', 'goal'])
  assert.equal(STEP_KG.metric, 2)
  // 84 kg would sit 0.5 kg above the goal: dropped
  assert.ok(!ms.some((m) => Math.abs(m.targetKg - 84) < 1e-9))
})

test('no milestones when not losing weight', () => {
  assert.deepEqual(buildMilestones({ startKg: 80, goalKg: 85 }), [])
  assert.deepEqual(buildMilestones({ startKg: null, goalKg: 70 }), [])
})

test('milestones are reached by the trend, with the first date it got there', () => {
  const s = series([['2026-10-01', 100], ['2026-10-08', 98.5], ['2026-10-15', 97.9], ['2026-10-22', 98.2]])
  const ms = buildMilestones({ startKg: 100, goalKg: 90, series: s, units: 'metric' })
  const step1 = ms.find((m) => m.id === 'step-1') // 98 kg
  assert.equal(step1.reached, true)
  assert.equal(step1.reachedOn, '2026-10-15')
  assert.equal(ms.find((m) => m.id === 'pct-5').reached, false)
  // bouncing back above 98 kg doesn't take the milestone away
  const p = milestoneProgress(ms, 100, 98.2)
  assert.equal(p.reachedCount, 1)
  assert.equal(p.next.id, 'step-2') // 96 kg
  assert.ok(Math.abs(p.toNextKg - 2.2) < 1e-9)
  assert.equal(p.fraction, 0) // above the last milestone again: no progress to the next
  assert.ok(Math.abs(milestoneProgress(ms, 100, 96.5).fraction - 0.75) < 1e-9)
  assert.ok(Math.abs(milestoneProgress(ms, 100, 95).overall - 0.5) < 1e-9)
})

test('trend-based milestones ignore a single light weigh-in', () => {
  const weights = []
  for (let i = 0; i < 10; i++) weights.push({ log_date: addDays('2026-10-01', i), weight_kg: 100 })
  weights.push({ log_date: '2026-10-11', weight_kg: 97 }) // one very light morning
  const ms = buildMilestones({ startKg: 100, goalKg: 90, series: trendSeries(weights), units: 'metric' })
  assert.equal(ms[0].reached, false)
})

test('streaks', () => {
  const d = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-05', '2026-10-06']
  assert.equal(longestStreak(d), 3)
  assert.equal(streakReachedOn(d, 3), '2026-10-03')
  assert.equal(streakReachedOn(d, 4), null)
  // across a month end
  assert.equal(longestStreak(['2026-10-30', '2026-10-31', '2026-11-01']), 3)
  assert.equal(longestStreak([]), 0)
})

test('badges: earned, progress and dates', () => {
  const daily = {}
  for (let i = 0; i < 8; i++) daily[addDays('2026-10-01', i)] = { calories: 1800, protein: i < 5 ? 130 : 60 }
  daily['2026-10-20'] = { calories: 300, protein: 10 } // incomplete day: ignored
  const weights = [{ log_date: '2026-10-01', weight_kg: 100 }, { log_date: '2026-10-08', weight_kg: 98 }]
  const s = series([['2026-10-01', 100], ['2026-10-08', 97.9]])
  const milestones = buildMilestones({ startKg: 100, goalKg: 90, series: s, units: 'metric' })
  const badges = computeBadges({
    weights, daily, workouts: [{ log_date: '2026-10-03' }], targets: { protein: 140 }, milestones,
    startKg: 100, goalKg: 90, currentKg: 97.9, stepLabel: '2 kg',
  })
  const by = Object.fromEntries(badges.map((b) => [b.id, b]))
  assert.equal(by['weigh-1'].earned, true)
  assert.equal(by['weigh-1'].earnedOn, '2026-10-01')
  assert.equal(by['streak-3'].earnedOn, '2026-10-03')
  assert.equal(by['streak-7'].earned, true)
  assert.equal(by['streak-7'].earnedOn, '2026-10-07')
  assert.equal(by['streak-30'].earned, false)
  assert.equal(by['streak-30'].value, 8)
  assert.equal(by['protein-7'].earned, false) // 5 days at >= 90% of 140 g
  assert.equal(by['protein-7'].value, 5)
  assert.equal(by['workout-1'].earned, true)
  assert.equal(by['step-1'].title, 'First 2 kg')
  assert.equal(by['step-1'].earned, true)
  assert.equal(by['step-1'].earnedOn, '2026-10-08')
  assert.equal(by.goal.earned, false)
  assert.equal(by.halfway.earned, false)
  assert.deepEqual(newBadges(badges, ['weigh-1', 'streak-3']).map((b) => b.id).sort(), ['step-1', 'streak-7', 'workout-1'])
})

test('streak badges forgive a rest day a week, like the Dashboard streak', () => {
  // 1–5 Oct logged, 6th missed, 7–12 logged: one 11-day streak, not 5 then 6.
  const dates = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11', '2026-10-12']
  assert.equal(longestStreak(dates), 6)
  assert.equal(longestStreak(dates, 7), 11)
  assert.equal(streakReachedOn(dates, 7, 7), '2026-10-08')
  // Two misses within a week: the second one ends it.
  assert.equal(longestStreak(['2026-10-01', '2026-10-03', '2026-10-05', '2026-10-06'], 7), 3)
  // Two missed in a row never count.
  assert.equal(longestStreak(['2026-10-01', '2026-10-02', '2026-10-05'], 7), 2)

  const daily = Object.fromEntries(dates.map((d) => [d, { calories: 1800, protein: 50 }]))
  const by = Object.fromEntries(computeBadges({ daily, today: '2026-10-12' }).map((b) => [b.id, b]))
  assert.equal(by['streak-7'].earned, true)
  assert.equal(by['streak-7'].earnedOn, '2026-10-08')
  assert.equal(by['streak-30'].value, 11)
})

const byId = (list) => Object.fromEntries(list.map((b) => [b.id, b]))
const logged = (from, n, skip = () => false) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => addDays(from, i)).filter((_, i) => !skip(i)).map((d) => [d, { calories: 1800, protein: 60 }]))

test('longer runs: 60, 100 and 365 days, with a rest day a week', () => {
  const start = '2026-01-01'
  // Every 7th day off: 366 logged days take 426 calendar days.
  const daily = logged(start, 426, (i) => i % 7 === 6)
  const by = byId(computeBadges({ daily, today: addDays(start, 425) }))
  for (const n of [60, 100, 365]) assert.equal(by[`streak-${n}`].earned, true, `${n} days`)
  assert.equal(by['streak-60'].earnedOn, addDays(start, 68)) // 60 logged and 9 rests, counted from 0
  const short = byId(computeBadges({ daily: logged(start, 59), today: addDays(start, 58) }))
  assert.equal(short['streak-60'].earned, false)
  assert.equal(short['streak-60'].value, 59)
})

test('25 and 50 workouts', () => {
  const workouts = Array.from({ length: 49 }, (_, i) => ({ log_date: addDays('2026-10-01', i) }))
  const by = byId(computeBadges({ workouts }))
  assert.equal(by['workout-25'].earnedOn, '2026-10-25')
  assert.equal(by['workout-50'].earned, false)
  assert.equal(by['workout-50'].value, 49)
})

test('water: the first full day, then 7 and 30 at the goal, in a row or not', () => {
  const dailyLogs = Array.from({ length: 16 }, (_, i) => ({ log_date: addDays('2026-10-01', i), water_ml: i % 2 ? 2499 : 2500 }))
  const { water } = awardInputs({ dailyLogs })
  const by = byId(computeBadges({ water, waterGoal: 2500 }))
  assert.equal(by['water-1'].earnedOn, '2026-10-01')
  assert.equal(by['water-7'].earnedOn, '2026-10-13')
  assert.equal(by['water-30'].value, 8)
  assert.equal(byId(computeBadges({ water, waterGoal: 0 }))['water-1'].earned, false) // no goal yet
})

test('balance: 7 days of mood check-ins, whatever the mood, and 25 different foods', () => {
  const moods = [0, 0, 1, 2, 3].map((i) => ({ log_date: addDays('2026-10-01', i), mood: 1 }))
  const dailyLogs = [4, 5].map((i) => ({ log_date: addDays('2026-10-01', i), mood: 5 })).concat({ log_date: '2026-10-09', steps: 9000 })
  assert.equal(awardInputs({ moods, dailyLogs }).moodDates.length, 6) // two in a day count once; steps aren't a check-in
  const entries = [
    ['Ackee & saltfish', '2026-10-03'], ['ackee  saltfish', '2026-10-01'], ['Mango', '2026-10-02'],
    ['Quick add', '2026-10-02', 'quick'], ['', '2026-10-02'],
  ].map(([name, log_date, source]) => ({ name, log_date, source, calories: 100, servings: 1 }))
  assert.deepEqual(awardInputs({ entries }).newFoodDates, ['2026-10-01', '2026-10-02'])
  const foods = Array.from({ length: 25 }, (_, i) => addDays('2026-10-01', i))
  const by = byId(computeBadges({ newFoodDates: foods, moodDates: foods.slice(0, 7) }))
  assert.equal(by['foods-25'].earnedOn, '2026-10-25')
  assert.equal(by['mood-7'].earnedOn, '2026-10-07')
})

test('welcome back: after a whole week away, hidden until then, and again next time', () => {
  assert.deepEqual(returnDates(['2026-10-01', '2026-10-08']), []) // six days with nothing
  assert.deepEqual(returnDates(['2026-10-01', '2026-10-09', '2026-10-10', '2026-11-20']), ['2026-10-09', '2026-11-20'])
  const { activeDates } = awardInputs({
    weights: [{ log_date: '2026-10-01' }], workouts: [{ log_date: '2026-10-04', source: 'apple' }], dailyLogs: [{ log_date: '2026-10-05', water_ml: 0, steps: 4000 }, { log_date: '2026-10-09', water_ml: 250 }],
  })
  assert.deepEqual(activeDates, ['2026-10-01', '2026-10-09']) // imports aren't being here; one glass is
  assert.equal(byId(computeBadges({ activeDates: ['2026-10-01'] })).back.secret, true)

  const once = computeBadges({ activeDates })
  assert.deepEqual(newBadges(once, []).map((b) => b.id), ['back'])
  const seen = once.filter((b) => b.earned).flatMap(seenIdsOf)
  assert.deepEqual(newBadges(once, seen), [])
  const twice = computeBadges({ activeDates: [...activeDates, '2026-12-01'] })
  assert.deepEqual(newBadges(twice, seen).map((b) => b.id), ['back'])
})

test('a badge for every month with 20 days logged, and always one still to earn', () => {
  assert.equal(formatMonth('2026-09-01', 'short'), 'Sep')
  const months = (daily, today) => computeBadges({ daily, today }).filter((b) => b.group === 'month')
  // Part way through: this month only.
  let m = months(logged('2026-12-01', 10), '2026-12-10')
  assert.deepEqual(m.map((b) => [b.id, b.title, b.earned, b.value]), [['month-2026-12', 'December', false, 10]])
  // Won on the 20th day: next month opens.
  m = months(logged('2026-12-01', 20), '2026-12-20')
  assert.deepEqual(m.map((b) => [b.id, b.earned]), [['month-2027-01', false], ['month-2026-12', true]])
  assert.equal(m[1].earnedOn, '2026-12-20')
  assert.equal(m[0].title, 'January')
  // Still possible to the very last day, today included…
  assert.deepEqual(months(logged('2026-12-12', 19), '2026-12-31').map((b) => b.id), ['month-2026-12'])
  // …and out of reach it steps aside instead of showing a miss.
  assert.deepEqual(months(logged('2026-12-12', 18), '2026-12-31').map((b) => b.id), ['month-2027-01'])
  // Earned months stay, with their year once it's over; missed ones don't show.
  const long = { ...logged('2026-10-01', 31), ...logged('2026-11-01', 19), ...logged('2026-12-01', 31) }
  assert.deepEqual(months(long, '2027-01-02').map((b) => b.title), ['January', 'December 2026', 'October 2026'])
})

test('once earned, always earned, even a month that has left the log', () => {
  const badges = computeBadges({ daily: logged('2026-12-01', 3), today: '2026-12-03' })
  const kept = keepEarned(badges, ['streak-7', 'month-2026-10', 'month-2025-11', 'note:goal', 'back:2026-10-09'], '2026-12-03')
  const by = byId(kept)
  assert.equal(by['streak-7'].earned, true)
  assert.equal(by['month-2026-10'].earned, true)
  assert.equal(by['month-2025-11'].title, 'November 2025')
  assert.deepEqual(kept.filter((b) => b.group === 'month').map((b) => b.id), ['month-2026-12', 'month-2026-10', 'month-2025-11'])
  assert.equal(kept.length, badges.length + 2)
  assert.deepEqual(keepEarned(badges, [], '2026-12-03'), badges)
})

test('every badge has a place, a unique id and a goal', () => {
  const badges = computeBadges({ today: '2026-12-03', milestones: buildMilestones({ startKg: 100, goalKg: 80, units: 'metric' }), startKg: 100, goalKg: 80 })
  const groups = BADGE_GROUPS.map(([id]) => id)
  assert.equal(new Set(badges.map((b) => b.id)).size, badges.length)
  assert.ok(badges.every((b) => groups.includes(b.group) && b.goal > 0 && b.title && b.desc && (b.mark.icon || b.mark.text)))
  // The 13 there were before are all still here, under the same ids, so nothing celebrates twice.
  for (const id of ['weigh-1', 'streak-3', 'step-1', 'protein-7', 'streak-7', 'weigh-10', 'workout-1', 'pct-5', 'workout-10', 'pct-10', 'halfway', 'streak-30', 'goal']) assert.ok(badges.some((b) => b.id === id), id)
})

test('celebrations: one or two on their own, more on one screen, and notes with their badge', () => {
  const b = (id, earned = true, more = {}) => ({ id, earned, ...more })
  const shape = (steps) => steps.map((s) => (s.badges ? s.badges.map((x) => x.id) : s.only ? `${s.badge.id} note` : s.badge.id))
  const notes = notesByBadge([{ badge_id: 'c', body: ' Placeholder ', signed: '' }, { badge_id: 'x', body: '  ' }, null])
  assert.deepEqual(notes, { c: { body: 'Placeholder', signed: null } })
  const list = [b('a'), b('b'), b('c'), b('d', false)]
  // Several at once share a screen; the one with a note gets its own after it.
  let steps = celebrations(list, [], notes)
  assert.deepEqual(shape(steps), [['a', 'b', 'c'], 'c note'])
  assert.deepEqual(celebrations(list, steps.flatMap((s) => s.ids), notes), [])
  // One new badge shows its own note, once.
  steps = celebrations(list, ['a', 'b'], notes)
  assert.deepEqual(shape(steps), ['c'])
  assert.deepEqual(steps[0].ids, ['c', 'note:c'])
  // No notes, or none yet: the badge doesn't wait. The note shows when it arrives.
  steps = celebrations(list, ['a', 'b'], {})
  assert.deepEqual(steps[0].ids, ['c'])
  assert.deepEqual(shape(celebrations(list, ['a', 'b', 'c'], notes)), ['c note'])
  // A device that marked the badges quietly still shows the note; so does a badge kept after its numbers dipped.
  assert.deepEqual(shape(celebrations(list, list.filter((x) => x.earned).flatMap(seenIdsOf), notes)), ['c note'])
  assert.deepEqual(shape(celebrations(keepEarned([b('c', false)], ['c']), ['c'], notes)), ['c note'])
  // A note for something not earned yet stays put.
  assert.deepEqual(celebrations(list, ['a', 'b', 'c'], { d: { body: 'Later' } }), [])
  assert.deepEqual(notesByBadge(undefined), {})
})
