import { useEffect, useRef, useState } from 'react'
import { useApp } from '../appContext.js'
import { MEALS, MEAL_ICON, MEAL_LABEL } from '../lib/meals.js'
import { entryTotals, exerciseAllowance, kcalLooksWrong, parseAmount, ringsClosed, sumEntries, validServings } from '../lib/calc.js'
import { addDays, formatDayLabel, formatLongDate } from '../lib/dates.js'
import { dailyNudge, glp1Plan } from '../lib/glp1.js'
import { useDay } from '../lib/useDay.js'
import { useWater, useWaterTarget } from './Checkin.jsx'
import { LogDock } from './QuickLog.jsx'
import { Avatar, CountUp, Icon, PageHeader, SectionTitle, Sheet, Stepper, useSheetClose } from './ui.jsx'
import { ThisWeek, WeekRecapCard, useGoalCheer, useRecentLog } from './Motivation.jsx'
import { MacroSplit } from './MealBreakdown.jsx'
import { DayRing, MacroPills, PetalBurst, RingFigure, WeekStrip, greeting, useBlossom } from './Blossom.jsx'

const fmt = (n) => Math.round(n).toLocaleString('en-GB')

export default function Today() {
  const { store, date, setDate, today, targets, bumpData, openAdd, openSheet, openProgress, toast, profile, setTab } = useApp()
  const blossom = useBlossom()
  const day = useDay(date)
  const [editing, setEditing] = useState(null)
  const [copying, setCopying] = useState(false)
  const entries = day?.entries ?? null
  const workouts = day?.workouts || []
  const daily = day?.daily || null

  const totals = sumEntries(entries || [])
  const burned = workouts.reduce((s, w) => s + (Number(w.calories_burned) || 0), 0)
  const allowance = exerciseAllowance(burned, profile.exercise_eatback_pct)
  const target = (targets?.calories || 0) + allowance
  const left = target - totals.calories
  const isToday = date === today

  const plan = glp1Plan(profile)
  const waterTarget = useWaterTarget()
  const water = useWater(date, daily)
  const now = new Date()
  const nudge = isToday
    ? dailyNudge({
        onGlp1: !!plan,
        hour: now.getHours() + now.getMinutes() / 60,
        eatenKcal: totals.calories,
        proteinG: totals.protein,
        targets,
        sex: profile.sex,
        waterMl: water.ml,
        waterTarget,
        symptoms: daily?.symptoms || [],
      })
    : null

  async function copyYesterday() {
    if (copying) return
    setCopying(true)
    try {
      const prev = await store.listEntries(addDays(date, -1), addDays(date, -1))
      if (!prev.length) return toast('Nothing logged the day before.')
      const added = await store.addEntries(prev.map((e) => ({ ...e, log_date: date })))
      bumpData()
      toast(`Copied ${prev.length} item${prev.length > 1 ? 's' : ''}`, 'info', {
        label: 'Undo',
        run: async () => {
          try {
            for (const e of added || []) await store.deleteEntry(e.id)
            bumpData()
          } catch (err) {
            toast(err.message, 'error')
          }
        },
      })
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setCopying(false)
    }
  }

  const recent = useRecentLog()
  const proteinTarget = targets?.protein || 0
  const closed = ringsClosed({ kcal: totals.calories, kcalTarget: target, protein: totals.protein, proteinTarget, waterMl: water.ml, waterTarget })
  const allClosed = closed.calories && closed.protein && closed.water
  const cheer = useGoalCheer({ date, active: isToday, ready: entries !== null && day?.daily !== undefined, closed })
  const over = left < 0
  const openMacros = () => openProgress('macros')
  // One stretch of the day line per meal, as a share of the target (or of what was eaten, once over).
  const scale = Math.max(target, totals.calories) || 1
  const mealKcal = MEALS.map((m) => sumEntries((entries || []).filter((e) => e.meal === m)).calories)
  const fresh = useFreshIds(entries, date)

  // Stepping between days slides the day in from the side you moved towards.
  const shownDate = useRef(date)
  const dayDir = useRef(null)
  if (shownDate.current !== date) {
    dayDir.current = date > shownDate.current ? 'fwd' : 'back'
    shownDate.current = date
  }

  const avatar = (
    <button className="head-avatar" aria-label="Your profile and settings" onClick={() => setTab('settings')}>
      <Avatar profile={profile} size={blossom ? 48 : 38} />
    </button>
  )

  return (
    <div className="dashboard">
      <PageHeader
        title={formatDayLabel(date, today)}
        lead={blossom ? avatar : null}
        eyebrow={isToday ? (blossom ? greeting(profile.display_name) : formatLongDate(date)) : <button className="eyebrow eyebrow-link" onClick={() => setDate(today)}>Back to today</button>}
      >
        <div className="day-nav">
          <button className="icon-btn" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
            <Icon name="left" />
          </button>
          <button className="icon-btn" aria-label="Next day" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}>
            <Icon name="right" />
          </button>
        </div>
        {!blossom && avatar}
      </PageHeader>

      {blossom && <WeekStrip recent={recent} date={date} today={today} onPick={setDate} />}

      <div key={date} className="day-swap" data-dir={dayDir.current || undefined}>
      <section>
        <button
          className="hero"
          onClick={() => openSheet('meal', { date, meal: 'all', onEdit: setEditing })}
          aria-label={`${fmt(Math.abs(left))} kcal ${over ? 'over' : 'left'}: ${fmt(totals.calories)} eaten of ${fmt(target)}. Open the day’s nutrition breakdown`}
        >
          {blossom ? (
            <>
              <DayRing meals={mealKcal} target={target}>
                <RingFigure left={left} over={over} done={closed.calories} eaten={fmt(totals.calories)} target={fmt(target)} />
              </DayRing>
              {burned > 0 && (
                <span className="ring-burn num"><Icon name="flame" size={16} /> {allowance > 0 ? `+${fmt(allowance)} from exercise` : `${fmt(burned)} burned`}</span>
              )}
              {cheer.length > 0 && <PetalBurst />}
            </>
          ) : (
            <>
              <span className={`hero-line${over ? ' over' : ''}`}>
                <span className="hero-big num"><CountUp value={Math.abs(left)} /></span>
                <span className="hero-unit">{over ? 'kcal over' : 'kcal left'}</span>
                {closed.calories && <span className="hero-check"><Icon name="check" size={15} strokeWidth={2.6} /></span>}
              </span>
              <DayLine meals={mealKcal} target={target} scale={scale} cheer={cheer.includes('calories')} />
              <span className="hero-foot">
                <span><b className="num">{fmt(totals.calories)}</b> eaten</span>
                {burned > 0 && <span className="num">{allowance > 0 ? `+${fmt(allowance)} from exercise` : `${fmt(burned)} burned`}</span>}
                <span><b className="num">{fmt(target)}</b> goal</span>
              </span>
            </>
          )}
        </button>
        <div className="goal-cols">
          <Goal label="Protein" value={Math.round(totals.protein)} target={proteinTarget} unit="g" color="var(--protein)" done={closed.protein} onClick={openMacros} />
          <Goal label="Carbs" value={Math.round(totals.carbs)} target={targets?.carbs || 0} unit="g" color="var(--carbs)" limit onClick={openMacros} />
          <Goal label="Fat" value={Math.round(totals.fat)} target={targets?.fat || 0} unit="g" color="var(--fat)" limit onClick={openMacros} />
          <Goal
            label="Water"
            value={formatLitres(water.ml)}
            frac={waterTarget > 0 ? water.ml / waterTarget : 0}
            target={formatLitres(waterTarget)}
            unit="L"
            color="var(--water)"
            done={closed.water}
            onClick={() => openSheet('water', { date, daily })}
          />
        </div>
        {allClosed && isToday && (
          <p className="all-closed-note"><Icon name="check" size={18} strokeWidth={2} /> Calories, protein and water all on target.</p>
        )}
      </section>

      <LogDock date={date} />

      {nudge && (
        <div className={`nudge ${nudge.tone}`} role={nudge.tone === 'urgent' ? 'alert' : 'status'}>
          <Icon name={nudge.tone === 'urgent' ? 'info' : 'heart'} size={18} />
          <span>{nudge.text}</span>
        </div>
      )}

      <ThisWeek recent={recent} date={date} />

      {isToday && <WeekRecapCard recent={recent} />}

      <SectionTitle title="Food" note={totals.calories > 0 ? `${fmt(totals.calories)} kcal` : null} />
      {entries === null ? (
        <div className="list skeleton-list" aria-label="Loading food">
          {[0, 1, 2].map((i) => (
            <div key={i} className="list-row skeleton-row" style={{ '--i': i }}>
              <span className="grow">
                <span className="skeleton sk-line" />
                <span className="skeleton sk-line short" />
              </span>
            </div>
          ))}
        </div>
      ) : (
        <>
          {entries.length === 0 && <p className="meal-empty-note small muted">Nothing logged yet. Pick a meal, or type what you ate above.</p>}
          {MEALS.map((meal, i) => {
            const list = entries.filter((e) => e.meal === meal)
            return (
              <div key={meal} className={`meal-group ${meal}${list.length ? '' : ' empty'}`} style={{ '--i': i }}>
                {blossom && <span className="meal-icon" aria-hidden="true"><Icon name={MEAL_ICON[meal]} /></span>}
                <div className="meal-row">
                  {list.length ? (
                    <button
                      className="meal-open"
                      onClick={() => openSheet('meal', { date, meal, onEdit: setEditing })}
                      aria-label={`${MEAL_LABEL[meal]} nutrition: ${fmt(mealKcal[i])} kcal`}
                    >
                      <span className="label headline">{MEAL_LABEL[meal]}</span>
                      <span className="value num">{mealKcal[i] > 0 ? fmt(mealKcal[i]) : ''}</span>
                    </button>
                  ) : (
                    <button className="meal-open" tabIndex={-1} aria-hidden="true" onClick={() => openAdd({ meal })}>
                      <span className="label headline">{MEAL_LABEL[meal]}</span>
                    </button>
                  )}
                  <button className="meal-add" onClick={() => openAdd({ meal })} aria-label={`Add to ${MEAL_LABEL[meal]}`}>
                    <Icon name="plus" />
                  </button>
                </div>
                {list.map((e) => (
                  <button key={e.id} className={`entry-row${fresh.has(e.id) ? ' fresh' : ''}`} onClick={() => setEditing(e)}>
                    <span className="label">
                      <span className="ellipsis d-block">{e.name}</span>
                      <span className="sub ellipsis">
                        {Number(e.servings) !== 1 && `${Number(e.servings)} × `}
                        {e.serving || (e.source === 'quick' ? 'Quick add' : '1 serving')}
                        {e.source === 'ai' && ' · AI estimate'}
                      </span>
                      {blossom && <MacroPills totals={entryTotals(e)} />}
                    </span>
                    <span className="entry-kcal">{fmt(entryTotals(e).calories)}</span>
                  </button>
                ))}
              </div>
            )
          })}
        </>
      )}

      {day?.checkinError && <p className="list-footer danger-text">{day.checkinError}</p>}

      {entries && entries.length === 0 && (
        <div className="copy-day">
          <button className="btn sm gray" disabled={copying} onClick={copyYesterday}>Copy the day before</button>
        </div>
      )}
      </div>

      {editing && <EditEntry entry={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

/**
 * Entries that just appeared on the day being shown (added, copied or brought
 * back by Undo), so they can flash once. Opening a day never counts as new.
 */
function useFreshIds(entries, date) {
  const [fresh, setFresh] = useState(() => new Set())
  const prev = useRef(null)
  const timer = useRef()
  useEffect(() => {
    if (!entries) return
    const before = prev.current
    prev.current = { date, ids: new Set(entries.map((e) => e.id)) }
    if (!before || before.date !== date) return
    const added = entries.filter((e) => !before.ids.has(e.id)).map((e) => e.id)
    if (!added.length) return
    setFresh(new Set(added))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setFresh(new Set()), 1800)
  }, [entries, date])
  useEffect(() => () => clearTimeout(timer.current), [])
  return fresh
}

const formatLitres = (ml) => {
  const l = (Number(ml) || 0) / 1000
  return l >= 10 ? l.toFixed(0) : l.toFixed(1)
}

/** The day's calories as one bar: a stretch per meal, empty up to the target, --over past it. */
function DayLine({ meals, target, scale, cheer }) {
  let room = target // what's left of the target as the meals are laid along it
  const parts = []
  meals.forEach((kcal, i) => {
    const within = Math.max(0, Math.min(kcal, room))
    if (within > 0) parts.push({ key: MEALS[i], w: within / scale })
    if (kcal > within) parts.push({ key: `${MEALS[i]}-over`, w: (kcal - within) / scale, over: true })
    room -= within
  })
  return (
    <span className={`day-line${cheer ? ' cheer' : ''}`} aria-hidden="true">
      {parts.map((p) => <i key={p.key} className={p.over ? 'over' : undefined} style={{ '--w': p.w * 100 }} />)}
    </span>
  )
}

/**
 * One daily goal in a column: name, amount, how far along. A tick marks a goal
 * that's hit (protein, water), an arrow a limit that's passed (carbs, fat:
 * `limit`), where a full bar alone would look like success. `frac` overrides
 * value / target when the shown numbers are rounded (litres).
 */
function Goal({ label, value, target, unit, color, frac, done = false, limit = false, onClick }) {
  const f = frac ?? (Number(target) > 0 ? value / target : 0)
  const pct = Math.min(100, Math.max(0, Math.round(f * 100)))
  const over = limit && f > 1
  const state = done ? ', goal hit' : over ? ', over the goal' : ''
  const aria = `${label}: ${value} of ${target} ${unit}${state}. ${label === 'Water' ? 'Log water' : 'Open macro trends in Progress'}`
  return (
    <button type="button" className={`goal-col${over ? ' over' : ''}`} style={{ '--c': color }} onClick={onClick} aria-label={aria}>
      <span className="goal-label">
        {label}
        {done && <Icon name="check" size={13} strokeWidth={3} />}
        {over && <Icon name="up" size={13} strokeWidth={3} />}
      </span>
      <span className="goal-val num">{value}<small> {unit}</small></span>
      <span className="goal-bar" aria-hidden="true"><i style={{ width: `${pct}%`, '--p': pct }} /></span>
      <span className="goal-of num">of {target} {unit}</span>
    </button>
  )
}

function EditEntry({ entry, onClose }) {
  const { store, bumpData, toast } = useApp()
  const [e, setE] = useState({
    name: entry.name,
    meal: entry.meal,
    servings: Number(entry.servings),
    calories: String(Number(entry.calories)),
    protein_g: String(Number(entry.protein_g)),
    carbs_g: String(Number(entry.carbs_g)),
    fat_g: String(Number(entry.fat_g)),
  })
  const [busy, setBusy] = useState(false)
  const [sheetRef, dismiss] = useSheetClose(onClose)
  const set = (k) => (ev) => setE((s) => ({ ...s, [k]: ev.target.value }))
  // While the servings field is empty or 0 the total reads 0, but the breakdown
  // stays put: if it vanished, tapping Save (which tidies the field on blur)
  // would bring it back and push the button out from under the finger.
  const servings = validServings(e.servings)
  const totals = entryTotals({ ...e, servings: servings ?? 0 })
  const perServing = entryTotals({ ...e, servings: 1 })

  async function run(fn, msg, action) {
    setBusy(true)
    try {
      await fn()
      bumpData()
      toast(msg, 'info', action)
      dismiss()
    } catch (err) {
      toast(err.message, 'error')
      setBusy(false)
    }
  }

  // Deleting is one tap, so it can be undone: the entry comes back in its old place.
  const undoDelete = {
    label: 'Undo',
    run: async () => {
      try {
        await store.restoreEntries([entry])
        bumpData()
      } catch (err) {
        toast(err.message, 'error')
      }
    },
  }

  const patch = () => ({
    name: e.name.trim() || entry.name,
    meal: e.meal,
    servings: servings ?? 1,
    calories: parseAmount(e.calories),
    protein_g: parseAmount(e.protein_g),
    carbs_g: parseAmount(e.carbs_g),
    fat_g: parseAmount(e.fat_g),
  })

  return (
    <Sheet ref={sheetRef} title="Edit entry" onClose={onClose}>
      <label className="field">
        <span>Name</span>
        <input className="input" value={e.name} onChange={set('name')} />
      </label>
      <div className="amount-row mt-0">
        <div>
          <span className="field-label">Servings{entry.serving ? ` · ${entry.serving}` : ''}</span>
          <Stepper value={e.servings} onChange={(v) => setE((s) => ({ ...s, servings: v }))} />
        </div>
        <div className="amount-total">
          <span className="field-label">Total</span>
          <span className="figure"><CountUp value={totals.calories} from={totals.calories} /></span>
          <span className="figure-unit"> kcal</span>
        </div>
      </div>
      {perServing.calories > 0 && (
        <div className="card">
          <MacroSplit entries={[{ ...e, servings: servings ?? 1, id: entry.id }]} size={124} />
        </div>
      )}
      <span className="field-label">Per serving</span>
      <div className="grid4">
        <label className="field"><span>kcal</span><input className="input" inputMode="decimal" value={e.calories} onChange={set('calories')} /></label>
        <label className="field"><span>Protein</span><input className="input" inputMode="decimal" value={e.protein_g} onChange={set('protein_g')} /></label>
        <label className="field"><span>Carbs</span><input className="input" inputMode="decimal" value={e.carbs_g} onChange={set('carbs_g')} /></label>
        <label className="field"><span>Fat</span><input className="input" inputMode="decimal" value={e.fat_g} onChange={set('fat_g')} /></label>
      </div>
      <label className="field">
        <span>Meal</span>
        <select className="input" value={e.meal} onChange={set('meal')}>
          {MEALS.map((m) => (
            <option key={m} value={m}>{MEAL_LABEL[m]}</option>
          ))}
        </select>
      </label>
      <div className="btn-col">
        <button
          className="btn block"
          disabled={busy}
          onClick={() => {
            const p = patch()
            if (kcalLooksWrong(p) && !window.confirm(`${fmt(entryTotals(p).calories)} kcal for this entry. Is that right?`)) return
            run(() => store.updateEntry(entry.id, p), 'Updated')
          }}
        >
          Save
        </button>
        <button className="btn secondary block" disabled={busy} onClick={() => run(() => store.saveFood({ ...patch(), serving: entry.serving }), 'Saved to My foods')}>
          Save to My foods
        </button>
        <button className="btn destructive block" disabled={busy} onClick={() => run(() => store.deleteEntry(entry.id), `Deleted ${entry.name}`, undoDelete)}>Delete</button>
      </div>
    </Sheet>
  )
}
