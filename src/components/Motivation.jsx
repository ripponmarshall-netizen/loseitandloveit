// What keeps you going, on the Today screen: this week (streak, its seven
// days, the calorie balance, weight since start), the goal-hit cheer and the
// Sunday recap.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../appContext.js'
import {
  dailyTotals, exerciseAllowance, goalProgress, latestWeighIn, loggingStreak, weekBalance, weekDots, weekRecap,
  weekStart, weightUnit, weightValue,
} from '../lib/calc.js'
import { addDays, formatShortDate, parseISODate } from '../lib/dates.js'
import { buildMilestones, milestoneProgress } from '../lib/milestones.js'
import { milestoneText } from './Milestones.jsx'
import { useAwards } from './Awards.jsx'
import { useBlossom } from './Blossom.jsx'
import { CardHeader, Icon } from './ui.jsx'

const fmt = (n) => Math.round(n).toLocaleString('en-GB')
const NARROW_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'narrow' })
const LONG_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })

const readJson = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}
const writeJson = (key, v) => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* private mode: worst case a cheer or the recap shows again */
  }
}

// ---------------------------------------------------------------- data

const HISTORY_DAYS = 120

/** Food totals by day and workouts for the last few months (read from the copy on the phone). */
export function useRecentLog() {
  const { store, today, dataVersion } = useApp()
  const [state, setState] = useState(null)
  useEffect(() => {
    let alive = true
    const from = addDays(today, -(HISTORY_DAYS - 1))
    Promise.all([store.listEntries(from, today), store.listWorkouts(from, today).catch(() => [])])
      .then(([entries, workouts]) => alive && setState({ from, daily: dailyTotals(entries), workouts }))
      .catch(() => alive && setState({ from, daily: {}, workouts: [] }))
    return () => {
      alive = false
    }
  }, [store, today, dataVersion])
  return state
}

/** Each day's calorie target: the base target plus that day's exercise allowance. */
function targetFor(date, workouts, targets, eatbackPct) {
  const burned = workouts.filter((w) => w.log_date === date).reduce((s, w) => s + (Number(w.calories_burned) || 0), 0)
  return (targets?.calories || 0) + exerciseAllowance(burned, eatbackPct)
}

// ---------------------------------------------------------------- this week

/**
 * The week in three lines: the streak with its last seven days, then calories
 * against the target since Monday, weight since the start, and the next
 * milestone. On a past day only that week's balance shows.
 */
export function ThisWeek({ recent, date }) {
  const { today, series, weights, profile, units, openProgress } = useApp()
  const blossom = useBlossom()
  const awards = useAwards()
  const balance = useWeekBalance(recent, date)
  const startKg = Number(profile.start_weight_kg)
  const goalKg = Number(profile.goal_weight_kg)
  const newest = latestWeighIn(weights)
  const nowKg = newest ? Number(newest.weight_kg) : undefined
  const ms = useMemo(() => buildMilestones({ startKg, goalKg, series, units }), [startKg, goalKg, series, units])

  if (!recent) return <section className="week week-loading" aria-hidden="true" />
  const isToday = date === today
  const unit = weightUnit(units)

  const facts = []
  if (balance) {
    const under = balance.kcal >= 0
    facts.push({ id: 'balance', label: 'Kcal this week', tone: under ? 'good' : 'over', value: fmt(Math.abs(balance.kcal)), unit: under ? 'under' : 'over' })
  }
  if (!isToday) {
    if (!facts.length) return null
    return (
      <section className="week" aria-label="Calories that week">
        <p className="week-row m-0">
          <span className="week-text">
            <span className="week-title num">{facts[0].value} kcal {facts[0].unit} target</span>
            <span className="week-sub">Monday to this day, {balance.days} day{balance.days === 1 ? '' : 's'} logged</span>
          </span>
        </p>
      </section>
    )
  }

  let streak = loggingStreak(recent.daily, today)
  // A streak as long as this screen's few months of history: count it in the whole log, as the badges do.
  if (awards.daily && streak.since && streak.since <= addDays(recent.from, 1)) {
    const whole = loggingStreak(awards.daily, today)
    if (whole.days > streak.days) streak = whole
  }
  const rest = new Set(streak.restDays)
  const dots = weekDots(recent.daily, today)
  const goal = goalProgress(startKg, goalKg, nowKg)
  const next = milestoneProgress(ms, startKg, nowKg)?.next
  const lostKg = nowKg != null ? startKg - nowKg : null
  const loggedThisWeek = dots.filter((d) => d.logged).length

  const n = streak.days
  const title = n ? `${n}-day streak` : 'Start a streak'
  const yesterdayRest = rest.has(addDays(today, -1)) && !streak.todayLogged
  const sub = !n
    ? 'Log today to start one'
    : streak.todayLogged
      ? 'Today’s logged'
      : yesterdayRest
        ? 'Rest day yesterday. Log today to keep it'
        : `Log today to make it ${n + 1}`

  if (lostKg != null && Math.abs(weightValue(lostKg, units)) >= 0.1) {
    facts.push({ id: 'lost', label: 'Since start', value: `${lostKg > 0 ? '−' : '+'}${weightValue(Math.abs(lostKg), units).toFixed(1)}`, unit })
  }
  // "0% to goal" on day one reads as a telling-off: it shows from the first 1%.
  if (goal?.reached) facts.push({ id: 'goal', label: 'Goal', value: 'Reached' })
  else if (next && next.kind !== 'goal') facts.push({ id: 'next', label: 'Next milestone', value: milestoneText(next, units) })
  else if (goal && Math.round(goal.fraction * 100) >= 1) facts.push({ id: 'goal', label: 'To goal', value: `${Math.round(goal.fraction * 100)}%` })
  if (!newest) facts.push({ id: 'weigh', label: 'Weight', value: 'Weigh in' })

  const spoken = facts.map((f) => `${f.label}: ${f.value}${f.unit ? ` ${f.unit}` : ''}`).join('. ')
  return (
    <section className="week">
      <button
        type="button"
        className="week-row"
        onClick={() => openProgress('awards')}
        aria-label={`${title}. ${sub}. ${loggedThisWeek} of the last 7 days logged. Open milestones and awards.`}
      >
        {blossom && <span className="streak-bloom num" aria-hidden="true">{n || <Icon name="heart" />}</span>}
        <span className="week-text">
          <span className="week-title">{title}</span>
          <span className="week-sub">{sub}</span>
        </span>
        <span className="week-dots-row" aria-hidden="true">
          {dots.map((d) => (
            <span key={d.date} className={`wins-dot${d.logged ? ' on' : ''}${d.today ? ' now' : ''}${rest.has(d.date) ? ' rest' : ''}`}>
              <i />
              <small>{NARROW_DAY.format(parseISODate(d.date))}</small>
            </span>
          ))}
        </span>
      </button>
      {facts.length > 0 && (
        <dl className="week-facts m-0" aria-label={spoken}>
          {facts.slice(0, 3).map((f) => (
            <div key={f.id}>
              <dt>{f.label}</dt>
              <dd className={`num ${f.tone || ''}`}>{f.value}{f.unit && <small> {f.unit}</small>}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

/** Calories against the target from Monday to the shown day: { kcal (+ is under), days }, or null. */
function useWeekBalance(recent, date) {
  const { targets, profile } = useApp()
  if (!recent || !targets?.calories || date < recent.from) return null
  const days = []
  for (let d = weekStart(date); d <= date; d = addDays(d, 1)) {
    days.push({ date: d, eaten: recent.daily[d]?.calories || 0, target: targetFor(d, recent.workouts, targets, profile.exercise_eatback_pct) })
  }
  const b = weekBalance(days, date)
  const counted = b.logged + ((recent.daily[date]?.calories || 0) > 0 ? 1 : 0)
  return counted ? { kcal: b.balance, days: counted } : null
}

// ---------------------------------------------------------------- goal cheer

const CHEER = {
  calories: 'Calories on target',
  protein: 'Protein goal hit',
  water: 'Water goal hit',
}

/**
 * Cheer once when a daily goal (calories, protein, water) is hit while you
 * watch, with a toast (the day line pulses for calories). What's already closed when the day first loads is noted quietly, so
 * opening the app never replays old cheers.
 * Returns the keys of the goals being cheered right now.
 */
export function useGoalCheer({ date, active, ready, closed }) {
  const { toast } = useApp()
  const [cheer, setCheer] = useState([])
  const timer = useRef()
  const key = `lili:rings:${date}`
  const now = ['calories', 'protein', 'water'].filter((k) => closed[k])
  const sig = now.join(',')
  useEffect(() => {
    if (!active || !ready) return
    const seen = readJson(key)
    if (!Array.isArray(seen)) return writeJson(key, now)
    const fresh = now.filter((k) => !seen.includes(k))
    if (!fresh.length) return
    writeJson(key, [...new Set([...seen, ...now])])
    setCheer(fresh)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCheer([]), 1600)
    toast(now.length === 3 ? 'Calories, protein and water all on target' : CHEER[fresh[fresh.length - 1]])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, active, ready, key])
  useEffect(() => () => clearTimeout(timer.current), [])
  return cheer
}

// ---------------------------------------------------------------- Sunday recap

/**
 * On Sundays: the week so far. On Mondays: last week. Dismissed per week.
 * Mimi's take is one tap away in cloud mode.
 */
export function WeekRecapCard({ recent }) {
  const { today, targets, series, units, mode, askCoach, profile } = useApp()
  const dow = (parseISODate(today).getDay() + 6) % 7 // 0 = Monday
  const isSunday = dow === 6
  const isMonday = dow === 0
  const start = isSunday ? weekStart(today) : addDays(weekStart(today), -7)
  const key = `lili:recap:${start}`
  const [hidden, setHidden] = useState(() => !!readJson(key))
  useEffect(() => setHidden(!!readJson(key)), [key])
  if ((!isSunday && !isMonday) || hidden || !recent || start < recent.from) return null

  const r = weekRecap({ start, daily: recent.daily, targets, series, workouts: recent.workouts, until: isSunday ? today : undefined })
  if (!r.logged && !r.workouts && r.trendChangeKg == null) return null

  const change = r.trendChangeKg == null ? null : weightValue(r.trendChangeKg, units)
  const changeText = change == null ? '—' : `${change < 0 ? '−' : change > 0 ? '+' : ''}${Math.abs(change).toFixed(1)} ${weightUnit(units)}`
  const range = `${formatShortDate(r.start)} – ${formatShortDate(r.end)}`
  const dismiss = () => {
    writeJson(key, true)
    setHidden(true)
  }
  const ask = () =>
    askCoach(
      `Here's my week (${range}): I logged food on ${r.logged} of ${r.days} days` +
        (r.avgKcal ? `, averaging ${fmt(r.avgKcal)} kcal against a ${fmt(targets?.calories || 0)} kcal target` : '') +
        `, hit my protein target on ${r.proteinDays} day${r.proteinDays === 1 ? '' : 's'}, my trend moved ${changeText} and I did ${r.workouts} workout${r.workouts === 1 ? '' : 's'}.` +
        ` What went well, and what's the one thing I should focus on next week?`,
    )

  return (
    <section className="card recap rise" style={{ '--i': 2 }} aria-labelledby="recap-title">
      <CardHeader id="recap-title" eyebrow={range} title={isSunday ? 'Your week so far' : 'Last week'}>
        <button type="button" className="icon-btn quiet" aria-label="Hide this week’s recap" onClick={dismiss}>
          <Icon name="close" />
        </button>
      </CardHeader>
      <div className="recap-grid">
        <RecapStat label="Days logged" value={`${r.logged}/${r.days}`} />
        <RecapStat label="Avg kcal" value={r.avgKcal ? fmt(r.avgKcal) : '—'} sub={targets?.calories ? `target ${fmt(targets.calories)}` : null} />
        <RecapStat label="Protein days" value={r.proteinDays} />
        <RecapStat label="Trend" value={changeText} good={change != null && change < 0} />
        <RecapStat label="Workouts" value={r.workouts} />
        <RecapStat label="On target" value={`${r.onTarget} day${r.onTarget === 1 ? '' : 's'}`} />
      </div>
      {r.bestDay && <p className="small recap-best">Best day: <strong>{LONG_DAY.format(parseISODate(r.bestDay))}</strong></p>}
      {mode === 'cloud' && (
        <button type="button" className="btn secondary sm block mt-4" onClick={ask}>
          Ask Mimi for next week’s focus
        </button>
      )}
      {mode !== 'cloud' && profile && <p className="tiny muted mt-3">Sign in to ask Mimi what to focus on next week.</p>}
    </section>
  )
}

function RecapStat({ label, value, sub, good }) {
  return (
    <div className="recap-stat">
      <div className="tiny muted">{label}</div>
      <div className={`recap-v num${good ? ' good' : ''}`}>{value}</div>
      {sub && <div className="tiny muted num">{sub}</div>}
    </div>
  )
}
