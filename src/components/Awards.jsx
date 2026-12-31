// The awards behind the whole app: works them out from the log, keeps what
// this device has already celebrated, and shows a new one on the Dashboard or
// Progress, whichever is open. Progress draws the grid from the same list.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../appContext.js'
import { addDays } from '../lib/dates.js'
import { awardInputs, buildMilestones, celebrations, computeBadges, keepEarned, notesByBadge, seenIdsOf } from '../lib/milestones.js'
import { useWaterTarget } from './Checkin.jsx'
import { BadgeCelebration } from './Milestones.jsx'

const AwardsCtx = createContext({ badges: [], fresh: [], notes: {}, daily: null })
export const useAwards = () => useContext(AwardsCtx)

const RECENT_DAYS = 372
const START = '2000-01-01'
const SETTLE_MS = 900 // a sheet closes and its toast lands before a badge takes the screen
const RETRY_MS = 1000

const seenKey = (who) => `lili:badges-seen:${who}`
function readSeen(who) {
  try {
    const list = JSON.parse(localStorage.getItem(seenKey(who)) || 'null')
    return Array.isArray(list) ? list : null
  } catch {
    return null
  }
}
function writeSeen(who, ids) {
  try {
    localStorage.setItem(seenKey(who), JSON.stringify(ids))
  } catch {
    /* private mode: badges may celebrate again next time */
  }
}

const loadLog = (store, from, to) =>
  Promise.all([store.listEntries(from, to), store.listDailyLogs(from, to), store.listMoods(from, to), store.listWorkouts(from, to)])

/** What the badges count, over the whole log. Days over a year old are read once: they don't change as you log. */
function useAwardLog() {
  const { store, today, weights, dataVersion } = useApp()
  const [log, setLog] = useState(null)
  const older = useRef(null)
  useEffect(() => {
    let alive = true
    const from = addDays(today, -RECENT_DAYS)
    if (older.current?.store !== store || older.current.from !== from) older.current = { store, from, rows: loadLog(store, START, addDays(from, -1)) }
    Promise.all([older.current.rows, loadLog(store, from, today)])
      .then(([a, b]) => alive && setLog(a.map((rows, i) => [...rows, ...b[i]])))
      .catch(() => {
        older.current = null // try again with the next change
      })
    return () => {
      alive = false
    }
  }, [store, today, dataVersion])
  return useMemo(() => {
    if (!log) return null
    const [entries, dailyLogs, moods, workouts] = log
    return { ...awardInputs({ entries, dailyLogs, moods, weights, workouts }), workouts }
  }, [log, weights])
}

/** Something is open that a badge must not land on: a sheet, a workout, or the app isn't in front. */
const busy = () => document.hidden || !!document.querySelector('.sheet, .screen, .celebrate')

/** `who`: the account, or 'local'. Mount it with that as its key. */
export function AwardsProvider({ who, active, children }) {
  const { store, profile, weights, series, targets, today, units, openProgress } = useApp()
  const log = useAwardLog()
  const waterGoal = useWaterTarget()
  const [notes, setNotes] = useState({})
  const [seen, setSeen] = useState(() => readSeen(who))
  const [fresh, setFresh] = useState([])
  const [showing, setShowing] = useState(null)

  useEffect(() => {
    let alive = true
    store.listAwardNotes().then((rows) => alive && setNotes(notesByBadge(rows))).catch(() => {})
    return () => {
      alive = false
    }
  }, [store, today])

  const startKg = Number(profile.start_weight_kg)
  const goalKg = Number(profile.goal_weight_kg)
  const trendKg = series[series.length - 1]?.trend
  const badges = useMemo(() => {
    if (!log) return null
    return computeBadges({
      ...log, weights, targets, waterGoal, startKg, goalKg, currentKg: trendKg, today,
      milestones: buildMilestones({ startKg, goalKg, series, units }), stepLabel: units === 'imperial' ? '5 lb' : '2 kg',
    })
  }, [log, weights, targets, waterGoal, startKg, goalKg, trendKg, today, series, units])

  const mark = useCallback((ids) => {
    setSeen((cur) => {
      const next = [...new Set([...(cur || []), ...ids])]
      writeSeen(who, next)
      return next
    })
  }, [who])

  // The first time on a device, everything already earned is marked quietly (no flood of
  // celebrations). Notes aren't: someone wrote those, so they show even if their badge came first.
  useEffect(() => {
    if (!badges || seen) return
    mark(badges.filter((b) => b.earned).flatMap(seenIdsOf))
  }, [badges, seen, mark])

  const kept = useMemo(() => (badges ? keepEarned(badges, seen || [], today) : []), [badges, seen, today])
  const waiting = useMemo(() => (seen ? celebrations(kept, seen, notes) : []), [kept, seen, notes])
  const queue = useRef(waiting)
  queue.current = waiting
  // It counts as seen once it shows, so one that is still waiting when the app closes isn't lost.
  useEffect(() => {
    if (!active || !waiting.length || showing) return
    let timer
    const attempt = () => {
      if (busy()) return (timer = setTimeout(attempt, RETRY_MS))
      const steps = queue.current
      if (!steps.length) return
      setFresh(steps.flatMap((s) => (s.badges || [s.badge]).map((b) => b.id)))
      setShowing(steps)
      mark(steps.flatMap((s) => s.ids))
    }
    timer = setTimeout(attempt, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [active, waiting, showing, mark])

  const done = useCallback(() => setShowing(null), [])
  const seeAll = useCallback(() => {
    setShowing(null)
    openProgress('awards')
  }, [openProgress])
  const value = useMemo(
    () => ({ badges: kept, fresh, notes, daily: log?.daily || null }),
    [kept, fresh, notes, log],
  )

  return (
    <AwardsCtx.Provider value={value}>
      {children}
      {showing && <BadgeCelebration steps={showing} notes={notes} units={units} onDone={done} onSeeAll={seeAll} />}
    </AwardsCtx.Provider>
  )
}
