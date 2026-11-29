// Following a training block: which week it is, which session is next, and
// how many guided sessions there were. No exercise data here, so screens that
// only need these (Mimi's chat) stay light. Pure: tested in tests/programme.test.js.

import { addDays, daysBetween, timeMs } from './dates.js'

/** Which week of the block today is in (1-based; past the end means the block is over). */
export function blockWeek(plan, today) {
  if (!plan?.starts_on) return 1
  return Math.max(1, Math.floor(daysBetween(plan.starts_on, today) / 7) + 1)
}

export const blockOver = (plan, today) => blockWeek(plan, today) > (plan?.weeks || 4)

const planWorkouts = (plan, workouts) =>
  (workouts || [])
    .filter((w) => w.plan_id && w.plan_id === plan?.id && w.session_key)
    .sort((a, b) => (a.log_date !== b.log_date ? (a.log_date < b.log_date ? -1 : 1) : timeMs(a.started_at || a.created_at) - timeMs(b.started_at || b.created_at)))

/** The session to do next: the one after the last done in this plan. */
export function nextSessionKey(plan, workouts) {
  const keys = (plan?.sessions || []).map((s) => s.key)
  if (!keys.length) return null
  const last = planWorkouts(plan, workouts).pop()
  if (!last) return keys[0]
  const i = keys.indexOf(last.session_key)
  return keys[(i + 1) % keys.length]
}

/** This block-week's sessions done against the plan's days a week. */
export function weekProgress(plan, workouts, today) {
  const week = blockWeek(plan, today)
  const from = addDays(plan.starts_on, (week - 1) * 7)
  const to = addDays(from, 6)
  const done = planWorkouts(plan, workouts).filter((w) => w.log_date >= from && w.log_date <= to)
  return { week, from, to, done: done.length, target: plan.days_per_week, doneToday: done.some((w) => w.log_date === today) }
}

/** Guided sessions per week, for the last `weeks` weeks (newest last). */
export function guidedPerWeek(workouts, today, weeks = 4) {
  return Array.from({ length: weeks }, (_, i) => {
    const to = addDays(today, -7 * (weeks - 1 - i))
    const from = addDays(to, -6)
    return (workouts || []).filter((w) => w.log_date >= from && w.log_date <= to && Array.isArray(w.exercises) && w.exercises.some((x) => x.log?.length)).length
  })
}
