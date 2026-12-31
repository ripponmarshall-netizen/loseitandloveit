// Mini milestones between the starting weight and the goal, and badges.
// Pure functions: unit-tested in tests/milestones.test.js.
//
// Milestones are judged on the smoothed TREND, not single weigh-ins, so a
// salty dinner can't take one away and one light morning can't award one.

import { dailyTotals, lbToKg, loggingStreak } from './calc.js'
import { addDays, daysBetween, formatMonth } from './dates.js'

// One mini milestone every 5 lb, or every 2 kg.
export const STEP_KG = { imperial: lbToKg(5), metric: 2 }

const EPS = 1e-6

// First date the trend reached `targetKg` or lower (series sorted by date).
function reachedOn(series, targetKg) {
  for (const p of series) if (p.trend <= targetKg + EPS) return p.date
  return null
}

/**
 * Milestones from start to goal, heaviest first:
 *   kind 'step'   every STEP_KG lost
 *   kind 'health' 5% and 10% of starting weight (replace a step that is too close)
 *   kind 'goal'   the goal weight
 * Each: { id, kind, targetKg, lostKg, pct?, reached, reachedOn }.
 */
export function buildMilestones({ startKg, goalKg, series = [], units = 'imperial' }) {
  const start = Number(startKg)
  const goal = Number(goalKg)
  if (!start || !goal || goal >= start) return []
  const step = STEP_KG[units] || STEP_KG.metric

  const raw = []
  for (let i = 1; ; i++) {
    const t = start - i * step
    if (t <= goal + step * 0.4) break // too close to the goal: the goal itself is next
    raw.push({ id: `step-${i}`, kind: 'step', targetKg: t })
  }
  for (const pct of [5, 10]) {
    const t = start * (1 - pct / 100)
    if (t > goal + step * 0.25) raw.push({ id: `pct-${pct}`, kind: 'health', pct, targetKg: t })
  }
  raw.push({ id: 'goal', kind: 'goal', targetKg: goal })

  // A health milestone wins over a step that sits within 40% of a step of it.
  const health = raw.filter((m) => m.kind === 'health')
  const kept = raw.filter((m) => m.kind !== 'step' || !health.some((h) => Math.abs(h.targetKg - m.targetKg) < step * 0.4))

  return kept
    .sort((a, b) => b.targetKg - a.targetKg)
    .map((m) => {
      const on = reachedOn(series, m.targetKg)
      return { ...m, lostKg: start - m.targetKg, reached: Boolean(on), reachedOn: on }
    })
}

/** Where the user is on the milestone path right now. */
export function milestoneProgress(milestones, startKg, currentKg) {
  if (!milestones.length) return null
  const start = Number(startKg)
  const now = Number(currentKg) || start
  const reached = milestones.filter((m) => m.reached)
  const next = milestones.find((m) => !m.reached) || null
  const prevKg = reached.length ? reached[reached.length - 1].targetKg : start
  const fraction = next ? Math.max(0, Math.min(1, (prevKg - now) / (prevKg - next.targetKg))) : 1
  return {
    reachedCount: reached.length,
    total: milestones.length,
    last: reached[reached.length - 1] || null,
    next,
    toNextKg: next ? Math.max(0, now - next.targetKg) : 0,
    fraction,
    overall: Math.max(0, Math.min(1, (start - now) / (start - milestones[milestones.length - 1].targetKg))),
  }
}

// ---------- Badges ----------

// The Dashboard's streak forgives one missed day in any 7 (a rest day): the
// badges count the same way, so a "40-day streak" there is never "12 / 30" here.
export const REST_GAP_DAYS = 7

/**
 * [date, run length so far] for each date (sorted ISO strings). With
 * `graceGap`, a single missed day between logged days doesn't break the run,
 * as long as the last forgiven one was at least that many days before.
 */
function runs(dates, graceGap = 0) {
  const out = []
  let run = 0
  let prev = null
  let lastRest = null
  let sinceRest = 0 // logged days since the last forgiven miss
  for (const d of dates) {
    const missed = prev && dayAfter(prev)
    if (prev && missed === d) {
      run++
      sinceRest++
    } else if (graceGap && prev && dayAfter(missed) === d) {
      // One missed day. Forgiven if the last one was long enough ago; if not,
      // the earlier rest day ends the old run and this one starts after it
      // (as the Dashboard counts back from today).
      run = !lastRest || daysBetween(lastRest, missed) >= graceGap ? run + 1 : sinceRest + 1
      lastRest = missed
      sinceRest = 1
    } else {
      run = 1
      lastRest = null
      sinceRest = 1
    }
    prev = d
    out.push([d, run])
  }
  return out
}

// Date on which a run of days first reached n (dates: sorted ISO strings).
export function streakReachedOn(dates, n, graceGap = 0) {
  return runs(dates, graceGap).find(([, r]) => r >= n)?.[0] ?? null
}

export function longestStreak(dates, graceGap = 0) {
  return runs(dates, graceGap).reduce((best, [, r]) => Math.max(best, r), 0)
}

function dayAfter(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + 1))
  return t.toISOString().slice(0, 10)
}

const nth = (sortedDates, n) => (sortedDates.length >= n ? sortedDates[n - 1] : null)
const days = (dates) => [...new Set(dates)].sort()

/**
 * What the badges count, from the raw log:
 *   daily         food totals keyed by date
 *   water         ml keyed by date
 *   moodDates     days with a mood check-in
 *   newFoodDates  the day each different food was first logged
 *   activeDates   days with anything logged by hand (imports aren't "being here")
 */
export function awardInputs({ entries = [], dailyLogs = [], moods = [], weights = [], workouts = [] }) {
  const water = {}
  for (const l of dailyLogs) if (Number(l.water_ml) > 0) water[l.log_date] = Number(l.water_ml)
  const moodDates = days([...moods.map((m) => m.log_date), ...dailyLogs.filter((l) => l.mood).map((l) => l.log_date)])
  const firstSeen = new Map()
  for (const e of entries) {
    if (e.source === 'quick') continue // a quick add is a number, not a food
    const name = String(e.name || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    if (name && !(firstSeen.get(name) <= e.log_date)) firstSeen.set(name, e.log_date)
  }
  return {
    daily: dailyTotals(entries),
    water,
    moodDates,
    newFoodDates: [...firstSeen.values()].sort(),
    activeDates: days([
      ...entries.map((e) => e.log_date), ...Object.keys(water), ...moodDates, ...weights.map((w) => w.log_date),
      ...workouts.filter((w) => w.source !== 'apple').map((w) => w.log_date),
    ]),
  }
}

export const AWAY_DAYS = 7
/** Days someone came back after AWAY_DAYS or more days with nothing logged. */
export function returnDates(activeDates) {
  return activeDates.filter((d, i) => i > 0 && daysBetween(activeDates[i - 1], d) > AWAY_DAYS)
}

// ---------- the monthly badge ----------

export const MONTH_DAYS = 20 // logged days that earn a month
const nextMonth = (month) => addDays(`${month}-28`, 5).slice(0, 7)

/** One month's badge. `list`: that month's logged days, sorted. The year shows once it isn't this one. */
function monthBadge(month, list, today) {
  const first = `${month}-01`
  const name = formatMonth(first)
  const ahead = today && month > today.slice(0, 7)
  return {
    id: `month-${month}`, group: 'month',
    title: today && !ahead && month.slice(0, 4) !== today.slice(0, 4) ? `${name} ${month.slice(0, 4)}` : name,
    desc: `Log ${MONTH_DAYS} days in ${name}${ahead ? '. It opens on the 1st' : ''}`,
    mark: { text: formatMonth(first, 'short') },
    earned: list.length >= MONTH_DAYS, earnedOn: nth(list, MONTH_DAYS), value: Math.min(list.length, MONTH_DAYS), goal: MONTH_DAYS,
  }
}

/**
 * The months, newest first: every one earned, and one still to earn. That is
 * this month while 20 days are possible, and next month after that, so there
 * is always one ahead and never one that can't be won. Missed months don't show.
 */
function monthBadges(logged, today) {
  const by = new Map()
  for (const d of logged) by.set(d.slice(0, 7), [...(by.get(d.slice(0, 7)) || []), d])
  const now = today?.slice(0, 7)
  const out = [...by].filter(([m, list]) => list.length >= MONTH_DAYS && m !== now).map(([m, list]) => monthBadge(m, list, today))
  if (now) {
    const list = by.get(now) || []
    const next = nextMonth(now)
    const daysLeft = daysBetween(today, `${next}-01`) - (list.includes(today) ? 1 : 0)
    if (list.length + daysLeft >= MONTH_DAYS) out.push(monthBadge(now, list, today))
    if (list.length >= MONTH_DAYS || list.length + daysLeft < MONTH_DAYS) out.push(monthBadge(next, by.get(next) || [], today))
  }
  return out.sort((a, b) => (a.id < b.id ? 1 : -1))
}

/** The headings the badges sit under, in order. */
export const BADGE_GROUPS = [
  ['streak', 'Streaks'],
  ['month', 'Every month'],
  ['food', 'Food and water'],
  ['move', 'Moving and mood'],
  ['weight', 'Weight'],
]

/**
 * Badge list with progress, from the weigh-ins, workouts, targets and
 * milestones, and from what `awardInputs` counts (daily, water, moodDates,
 * newFoodDates, activeDates). None rewards eating less.
 * `mark` is what the badge shows: a number ({ text, unit }), a line icon ({ icon }), or both.
 * Each: { id, group, title, desc, mark, earned, earnedOn, value, goal }.
 *   secret   not shown until earned (nobody should take a week off to win one)
 *   seenIds  for a badge that can be won again: the ids of each time, the newest last
 */
export function computeBadges({
  weights = [], daily = {}, workouts = [], targets, milestones = [], startKg, goalKg, currentKg, stepLabel = '5 lb', today = null,
  water = {}, waterGoal = 0, moodDates = [], newFoodDates = [], activeDates = [],
}) {
  const weighDates = [...new Set(weights.map((w) => w.log_date))].sort()
  const logged = Object.keys(daily).filter((d) => daily[d]?.calories >= 500).sort()
  const proteinGoal = targets?.protein ? targets.protein * 0.9 : null
  const proteinDays = proteinGoal ? logged.filter((d) => daily[d].protein >= proteinGoal) : []
  const workoutDates = workouts.map((w) => w.log_date).sort()
  const waterDays = waterGoal > 0 ? Object.keys(water).filter((d) => water[d] >= waterGoal).sort() : []
  const returns = returnDates(activeDates)
  // The streak shown on the Dashboard right now counts too (it can start with a rest day the walk above splits differently).
  const current = today ? loggingStreak(daily, today, { graceGap: REST_GAP_DAYS }) : null
  const best = Math.max(longestStreak(logged, REST_GAP_DAYS), current?.days || 0)
  const streakOn = (n) =>
    streakReachedOn(logged, n, REST_GAP_DAYS) ?? (current?.days >= n ? logged.filter((d) => d >= current.since)[n - 1] ?? null : null)
  const ms = (pred) => milestones.find(pred)
  const firstStep = ms((m) => m.kind === 'step') || ms((m) => m.kind !== 'step')
  const pct5 = ms((m) => m.id === 'pct-5')
  const pct10 = ms((m) => m.id === 'pct-10')
  const goal = ms((m) => m.kind === 'goal')
  const lostKg = Math.max(0, Number(startKg) - Number(currentKg || startKg))
  const toLose = Number(startKg) - Number(goalKg)
  const halfwayTarget = toLose > 0 ? Number(startKg) - toLose / 2 : null

  const count = (id, title, desc, mark, list, n) => ({
    id, title, desc, mark, earned: list.length >= n, earnedOn: nth(list, n), value: Math.min(list.length, n), goal: n,
  })
  const streak = (id, title, desc, mark, n) => ({
    id, title, desc, mark, earned: best >= n, earnedOn: best >= n ? streakOn(n) : null, value: Math.min(best, n), goal: n,
  })
  const weight = (id, title, desc, mark, m) =>
    m && {
      id, title, desc, mark, earned: m.reached, earnedOn: m.reachedOn,
      value: Math.min(lostKg, m.lostKg), goal: m.lostKg, weightBased: true,
    }

  const group = (name, list) => list.filter(Boolean).map((b) => ({ ...b, group: name }))
  return [
    ...group('streak', [
      streak('streak-3', 'On a roll', 'Reach a 3-day logging streak', { text: '3' }, 3),
      streak('streak-7', 'Full week', 'Reach a 7-day logging streak', { text: '7' }, 7),
      streak('streak-30', 'Habit made', 'Reach a 30-day logging streak (a rest day a week is fine)', { text: '30' }, 30),
      streak('streak-60', 'Second nature', 'Reach a 60-day logging streak (a rest day a week is fine)', { text: '60' }, 60),
      streak('streak-100', 'One hundred', 'Reach a 100-day logging streak (a rest day a week is fine)', { text: '100' }, 100),
      streak('streak-365', 'A whole year', 'Reach a 365-day logging streak (a rest day a week is fine)', { text: '365', top: true }, 365),
      {
        id: 'back', title: 'Welcome back', desc: 'You logged again after a week away. A break isn’t a failure', mark: { icon: 'sunrise' },
        earned: returns.length > 0, earnedOn: returns.at(-1) ?? null, value: Math.min(returns.length, 1), goal: 1,
        secret: true, seenIds: returns.map((d) => `back:${d}`),
      },
    ]),
    ...monthBadges(logged, today),
    ...group('food', [
      count('protein-7', 'Protein pro', 'Hit your protein target on 7 days', { icon: 'target' }, proteinDays, 7),
      count('foods-25', 'Good variety', 'Log 25 different foods', { icon: 'fork', text: '25' }, newFoodDates, 25),
      count('water-1', 'First full day', 'Reach your water goal for a day', { icon: 'drop' }, waterDays, 1),
      count('water-7', 'Well watered', 'Reach your water goal on 7 days', { icon: 'drop', text: '7' }, waterDays, 7),
      count('water-30', 'Free flowing', 'Reach your water goal on 30 days', { icon: 'drop', text: '30' }, waterDays, 30),
    ]),
    ...group('move', [
      count('workout-1', 'Moving', 'Log your first workout', { icon: 'run' }, workoutDates, 1),
      count('workout-10', 'Ten sessions', 'Log 10 workouts', { icon: 'dumbbell' }, workoutDates, 10),
      count('workout-25', 'Getting stronger', 'Log 25 workouts', { icon: 'dumbbell', text: '25' }, workoutDates, 25),
      count('workout-50', 'Fifty sessions', 'Log 50 workouts', { icon: 'dumbbell', text: '50' }, workoutDates, 50),
      count('mood-7', 'Checking in', 'Log how you feel on 7 days', { icon: 'smile' }, moodDates, 7),
    ]),
    ...group('weight', [
      count('weigh-1', 'First step', 'Log your first weigh-in', { icon: 'leaf' }, weighDates, 1),
      count('weigh-10', 'Steady scale', 'Log 10 weigh-ins', { icon: 'scale' }, weighDates, 10),
      weight('step-1', `First ${stepLabel}`, `Trend down ${stepLabel} from your start`, { text: `−${parseInt(stepLabel, 10)}`, unit: stepLabel.replace(/^[\d\s]+/, '') }, firstStep),
      weight('pct-5', '5% lighter', 'The first health milestone', { text: '5', unit: '%' }, pct5),
      weight('pct-10', '10% lighter', 'Big health benefits kick in', { text: '10', unit: '%' }, pct10),
      halfwayTarget && {
        id: 'halfway', title: 'Halfway', desc: 'Half the way to your goal', mark: { text: '½' },
        earned: lostKg >= toLose / 2, earnedOn: milestones.length ? reachedOnFromMilestones(milestones, halfwayTarget) : null,
        value: Math.min(lostKg, toLose / 2), goal: toLose / 2, weightBased: true,
      },
      weight('goal', 'Goal reached', 'You made it', { icon: 'flag', top: true }, goal),
    ]),
  ]
}

// Halfway isn't a milestone, so take the date of the first reached milestone at or below it.
function reachedOnFromMilestones(milestones, targetKg) {
  return milestones.find((m) => m.reached && m.targetKg <= targetKg + EPS)?.reachedOn ?? null
}

/** Every id that marks an earned badge as celebrated. */
export const seenIdsOf = (b) => [b.id, ...(b.seenIds || [])]

/** Badges earned now that aren't in `seen` (a list of ids). One that can be won again is new each time. */
export function newBadges(badges, seen) {
  const s = new Set(seen)
  return badges.filter((b) => b.earned && !s.has(b.seenIds?.at(-1) ?? b.id))
}

/**
 * Once earned, always earned: a badge stays even if its numbers later dip
 * (a higher target, an entry deleted). A month that has left the log comes back too.
 */
export function keepEarned(badges, keptIds, today = null) {
  const kept = new Set(keptIds)
  const have = new Set(badges.map((b) => b.id))
  const stay = (b) => (!b.earned && kept.has(b.id) ? { ...b, earned: true, value: b.goal } : b)
  const months = [...kept]
    .filter((id) => /^month-\d{4}-\d{2}$/.test(id) && !have.has(id))
    .map((id) => stay(monthBadge(id.slice(6), [], today)))
  if (!months.length) return badges.map(stay)
  const at = badges.findIndex((b) => b.group === 'month')
  const all = [...badges.filter((b) => b.group === 'month'), ...months].sort((a, b) => (a.id < b.id ? 1 : -1))
  const rest = badges.filter((b) => b.group !== 'month')
  return [...rest.slice(0, at < 0 ? rest.length : at), ...all, ...rest.slice(at < 0 ? rest.length : at)].map(stay)
}

// ---------- celebrating ----------

export const noteId = (badgeId) => `note:${badgeId}`
const GROUP_FROM = 3 // this many new badges at once share one screen

/**
 * The screens to show, given what is earned, what has been celebrated on this
 * device and the notes written for this person ({ badgeId: { body, signed } }):
 *   { badge }          one new badge, with its note if there is one
 *   { badges }         several at once, on one screen, so there's no queue to tap through
 *   { badge, only: 'note' }  a note for a badge that has already been celebrated
 * Each has `ids`: what to mark as seen once it shows.
 */
export function celebrations(badges, seen, notes = {}) {
  const s = new Set(seen)
  const found = newBadges(badges, seen)
  const together = found.length >= GROUP_FROM
  const fresh = new Set(found.map((b) => b.id))
  const noted = badges.filter((b) => b.earned && notes[b.id] && !s.has(noteId(b.id)) && (together || !fresh.has(b.id)))
  return [
    ...(together ? [{ badges: found, ids: found.flatMap(seenIdsOf) }] : found.map((badge) => ({ badge, ids: [...seenIdsOf(badge), ...(notes[badge.id] ? [noteId(badge.id)] : [])] }))),
    ...noted.map((badge) => ({ badge, only: 'note', ids: [noteId(badge.id)] })),
  ]
}

/** Notes from the database as { badgeId: { body, signed } }; anything odd is left out. */
export function notesByBadge(rows) {
  const out = {}
  for (const r of Array.isArray(rows) ? rows : []) {
    const body = String(r?.body ?? '').trim()
    if (r?.badge_id && body) out[r.badge_id] = { body, signed: String(r.signed ?? '').trim() || null }
  }
  return out
}
