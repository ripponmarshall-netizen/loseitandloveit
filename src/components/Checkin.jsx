import { useEffect, useRef, useState } from 'react'
import { useApp } from '../appContext.js'
import { APPETITE, ENERGY, MOOD_BY_V, MOODS, SYMPTOMS } from '../data/glp1.js'
import { BOTTLE_ML, GLASS_ML, glp1Plan, waterTargetMl } from '../lib/glp1.js'
import { displayWeight, inputToKg, isValidWeightKg, weightUnit, weightValue } from '../lib/calc.js'
import { addDays, formatDayLabel, formatTime, logTimeToIso, timeInputValue, timeMs } from '../lib/dates.js'
import { useDay } from '../lib/useDay.js'
import { Chevron, CountUp, Icon, Segmented, Sheet, useSheetClose } from './ui.jsx'
import { TextSwap } from './Motion.jsx'
import { WaterTank } from './WaterTank.jsx'

const MAX_WATER_ML = 15000 // the table's limit for one day

/** The day's water goal from the profile and current weight. */
export function useWaterTarget() {
  const { profile, currentWeightKg } = useApp()
  const kg = currentWeightKg || Number(profile.start_weight_kg)
  return waterTargetMl(kg, profile.water_target_ml)
}

/**
 * Water for a day with instant taps: the number updates straight away and
 * saves shortly after the last tap, so fast double taps never get lost.
 */
export function useWater(date, daily) {
  const { store, bumpData, toast } = useApp()
  const saved = Number(daily?.water_ml) || 0
  const [ml, setMl] = useState(saved)
  // Taps not saved yet: { date, delta }. The difference, not a total: this
  // screen's total can be out of date (another tap still saving, or a sync),
  // so the store adds it to what the day holds by then.
  const pending = useRef(null)
  const timer = useRef()
  const shown = (delta) => Math.max(0, Math.min(MAX_WATER_ML, saved + delta))

  useEffect(() => {
    // A tap still waiting for another day is saved to that day, not shown on this one.
    setMl(shown(pending.current?.date === date ? pending.current.delta : 0))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, date])

  const flush = useRef()
  flush.current = async () => {
    const p = pending.current
    if (p == null) return
    clearTimeout(timer.current)
    pending.current = null
    try {
      // The day the taps were made on, even if the screen has moved to another day since.
      await store.addWater(p.date, p.delta)
      bumpData()
    } catch (e) {
      toast(e.message, 'error')
      if (p.date === date) setMl(shown(pending.current?.delta || 0))
    }
  }
  // Closing the sheet straight after a tap still saves it.
  useEffect(() => () => flush.current(), [])

  function add(delta) {
    // Taps for another day still waiting: save those first.
    if (pending.current && pending.current.date !== date) flush.current()
    const next = Math.max(0, Math.min(MAX_WATER_ML, ml + delta))
    if (next === ml) return
    // A quick double tap can land before React has re-rendered with the first.
    pending.current = { date, delta: (pending.current?.delta || 0) + (next - ml) }
    setMl((m) => Math.max(0, Math.min(MAX_WATER_ML, m + delta)))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => flush.current(), 450)
  }
  return { ml, add }
}

const wholeMl = (n) => Math.round(n).toLocaleString('en-GB')

export function WaterSheet({ date, daily, onClose }) {
  const { today } = useApp()
  const target = useWaterTarget()
  // `daily` is the day as it was when the sheet opened; the live one replaces it.
  const live = useDay(date)
  const { ml, add } = useWater(date, live ? live.daily : daily)
  const [pours, setPours] = useState(0) // each drink added is poured in
  const [sheetRef, dismiss] = useSheetClose(onClose)
  const glasses = Math.round(ml / GLASS_ML)
  const pct = Math.round((ml / target) * 100)
  const day = formatDayLabel(date, today)
  const pour = (amount) => {
    add(amount)
    setPours((n) => n + 1)
  }
  return (
    <Sheet ref={sheetRef} title={`Water${day === 'Today' ? '' : ` · ${day}`}`} onClose={onClose}>
      <WaterTank level={ml / target} pours={pours}>
        <div className="water-read" aria-hidden="true">
          <div className="water-amount num">
            <CountUp value={ml} from={ml} duration={700} /><small> ml</small>
          </div>
          <div className="water-of num">
            <strong>{pct}%</strong> of {wholeMl(target)} ml · {glasses} glass{glasses === 1 ? '' : 'es'}
          </div>
        </div>
        <span className="sr-only" role="status">{`${wholeMl(ml)} ml, ${pct}% of ${wholeMl(target)} ml`}</span>
        <div className="water-add">
          <button className="water-less" disabled={ml <= 0} onClick={() => add(-GLASS_ML)} aria-label={`Take off a glass, ${GLASS_ML} ml`}>
            <Icon name="minus" size={22} strokeWidth={2} />
          </button>
          {[['Glass', GLASS_ML], ['Bottle', BOTTLE_ML]].map(([name, amount]) => (
            <button key={name} className="btn" onClick={() => pour(amount)} aria-label={`Add a ${name.toLowerCase()}, ${amount} ml`}>
              <Icon name="plus" size={20} strokeWidth={2} />
              <span>{name}<small className="num">{amount} ml</small></span>
            </button>
          ))}
        </div>
      </WaterTank>
      <p className="list-footer mt-0 mb-4">
        Goal ≈ 30 ml per kg of body weight; drink more in the heat, when you’re active, or if you’re being sick. Change it in Settings → Tracking.
      </p>
      <button className="btn secondary block" onClick={dismiss}>Done</button>
    </Sheet>
  )
}

/** Today's mood check-ins so far, for the mood sheet. */
function useMoods(date) {
  const { store, dataVersion } = useApp()
  const [moods, setMoods] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let cancelled = false
    store
      .listMoods(date, date)
      .then((rows) => !cancelled && (setMoods(rows), setError(null)))
      .catch((e) => !cancelled && (setMoods([]), setError(e.message)))
    return () => {
      cancelled = true
    }
  }, [store, date, dataVersion])
  return { moods, error }
}

/**
 * A mood check-in (mood and energy right now, as often as you like through
 * the day) plus the day's appetite, symptoms and note.
 */
export function MoodSheet({ date, daily, onClose, initialMood }) {
  const { store, bumpData, toast, today, profile } = useApp()
  const onGlp1 = !!glp1Plan(profile)
  const isToday = date === today
  const { moods, error: moodError } = useMoods(date)
  const [mood, setMood] = useState(initialMood ?? null)
  const [energy, setEnergy] = useState(null)
  const [time, setTime] = useState(() => (isToday ? '' : '12:00'))
  const [appetite, setAppetite] = useState(daily?.appetite ?? null)
  const [symptoms, setSymptoms] = useState(daily?.symptoms || [])
  const [note, setNote] = useState(daily?.note || '')
  const [busy, setBusy] = useState(false)
  const [sheetRef, dismiss] = useSheetClose(onClose)
  const day = formatDayLabel(date, today)
  const urgent = symptoms.some((s) => SYMPTOMS.find((x) => x.id === s)?.urgent)
  // A day logged before moods could repeat shows its one mood as a check-in.
  // Only once the check-ins have loaded (and loaded fine), or it would stand in for real ones.
  const list = moods?.length ? moods : moods && !moodError && daily?.mood ? [{ id: 'legacy', mood: daily.mood, energy: daily.energy, legacy: true }] : []

  // Only what was changed here is saved, so a sync that lands while the sheet
  // is open isn't undone by the answers it opened with.
  const patch = {}
  if ((appetite ?? null) !== (daily?.appetite ?? null)) patch.appetite = appetite
  if (note.trim() !== (daily?.note || '')) patch.note = note.trim() || null
  if ([...symptoms].sort().join() !== [...(daily?.symptoms || [])].sort().join()) patch.symptoms = symptoms
  const dayChanged = Object.keys(patch).length > 0

  const toggle = (id) => setSymptoms((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function save() {
    if (mood == null && !dayChanged) return dismiss()
    // Blank = now today; midday on a past day (never today's clock on an old date).
    const loggedAt = mood == null ? undefined : time || !isToday ? logTimeToIso(date, time || '12:00', profile.day_start_hour ?? 0) : undefined
    if (loggedAt && Date.parse(loggedAt) > Date.now() + 5 * 60e3) return toast('That time hasn’t happened yet.', 'error')
    setBusy(true)
    try {
      if (mood != null) {
        await store.addMood(date, { mood, energy, logged_at: loggedAt })
      }
      if (dayChanged) await store.saveDailyLog(date, patch)
      bumpData()
      toast(mood != null ? `Feeling ${MOOD_BY_V[mood].label.toLowerCase()}, saved` : 'Check-in saved')
      dismiss()
    } catch (e) {
      toast(e.message, 'error')
      setBusy(false)
    }
  }

  async function remove(m) {
    if (!window.confirm(`Delete the ${m.logged_at ? `${formatTime(m.logged_at)} ` : ''}check-in (${MOOD_BY_V[m.mood]?.label})?`)) return
    try {
      if (m.legacy) await store.saveDailyLog(date, { mood: null, energy: null })
      else await store.deleteMood(m.id)
      bumpData()
      toast('Check-in deleted')
    } catch (e) {
      toast(e.message, 'error')
    }
  }

  return (
    <Sheet ref={sheetRef} title={`How are you feeling${isToday ? ' now' : ` · ${day}`}?`} onClose={onClose}>
      <div className="mood-row" role="radiogroup" aria-label="Mood">
        {MOODS.map((m) => (
          <button
            key={m.v}
            type="button"
            role="radio"
            aria-checked={mood === m.v}
            className={`mood-btn${mood === m.v ? ' on' : ''}`}
            onClick={() => setMood(mood === m.v ? null : m.v)}
          >
            <Icon name={m.icon} />
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      <div className="list-header">Energy</div>
      <Segmented label="Energy" value={energy} onChange={(v) => setEnergy(v === energy ? null : v)} options={ENERGY} />

      <label className="field mt-3">
        <span>Time{isToday ? ' (leave blank for now)' : !time ? ' (12:00 pm if left blank)' : ''}</span>
        <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </label>

      {list.length > 0 && (
        <>
          <div className="list-header">{isToday ? 'Earlier today' : 'Check-ins that day'}</div>
          <div className="list">
            {[...list].reverse().map((m) => {
              const mv = MOOD_BY_V[m.mood]
              const en = ENERGY.find(([v]) => v === m.energy)?.[1]
              return (
                <div key={m.id} className="list-row has-icon">
                  <span className="row-icon" aria-hidden="true">{mv && <Icon name={mv.icon} />}</span>
                  <span className="label">
                    {mv?.label}
                    <span className="sub">{[m.logged_at ? formatTime(m.logged_at) : m.legacy ? 'Earlier' : '', en && `Energy: ${en.toLowerCase()}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  <button type="button" className="icon-btn filled" onClick={() => remove(m)} aria-label={`Delete ${mv?.label} check-in`}>
                    <Icon name="trash" />
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}
      {moodError && <p className="small muted">Couldn’t load earlier check-ins: {moodError}</p>}

      <div className="list-header">Appetite today{onGlp1 ? ' (GLP-1 often lowers it)' : ''}</div>
      <Segmented label="Appetite" value={appetite} onChange={(v) => setAppetite(v === appetite ? null : v)} options={APPETITE} />

      <div className="list-header">Anything bothering you today?</div>
      <div className="chip-wrap">
        {SYMPTOMS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`chip${symptoms.includes(s.id) ? ' tinted' : ''}`}
            aria-pressed={symptoms.includes(s.id)}
            onClick={() => toggle(s.id)}
          >
            <span className="chip-tick" aria-hidden="true"><Icon name="check" size={14} strokeWidth={3} /></span>{s.label}
          </button>
        ))}
      </div>
      {urgent && (
        <div className="card warn small mt-3" role="alert">
          <strong>Get medical help today.</strong> Severe stomach pain that won’t settle (sometimes spreading to the back), or not being able to keep
          fluids down, can be serious{onGlp1 ? ' on a GLP-1 medicine' : ''}. In an emergency call 110.
        </div>
      )}

      <label className="field mt-4">
        <span>Note for the day (optional)</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Slept badly, busy day at work…" maxLength={1000} />
      </label>
      <button className="btn block" disabled={busy} onClick={save}>
        <TextSwap text={mood != null ? 'Save check-in' : dayChanged ? 'Save' : 'Done'} />
      </button>
      <p className="list-footer mt-3">Check in as often as you like. Your latest mood is the one shown for the day.</p>
    </Sheet>
  )
}

const r1 = (n) => Math.round(n * 10) / 10
// "today" / "yesterday" mid-sentence, but dates keep their capitals ("Fri 6 Nov").
const relDay = (iso, today) => {
  const label = formatDayLabel(iso, today)
  return /^(Today|Yesterday|Tomorrow)$/.test(label) ? label.toLowerCase() : label
}

// "−1.2 lb" style change between two weights in kg.
export function weightDelta(kg, prevKg, units) {
  if (prevKg == null) return null
  const v = weightValue(Number(kg) - Number(prevKg), units)
  if (Math.abs(v) < 0.05) return `±0 ${weightUnit(units)}`
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} ${weightUnit(units)}`
}

/**
 * Log a weigh-in on any day up to today (as many a day as you like), or edit
 * an existing one: its date, time, weight and note. `weight` = the weigh-in to
 * edit; `date` = default day.
 */
export function WeightSheet({ weight, date: initialDate, initialValue, onClose }) {
  const { store, today, units, weights, reloadWeights, toast, profile, openSheet } = useApp()
  const editing = Boolean(weight)
  const dayStart = profile?.day_start_hour ?? 0
  const [date, setDate] = useState(weight?.log_date || (initialDate && initialDate <= today ? initialDate : today))
  // Blank = now (new weigh-ins today); otherwise the time it was taken.
  const [time, setTime] = useState(weight?.weighed_at ? timeInputValue(weight.weighed_at) : '')
  const [shown] = useState(() => (weight ? String(r1(weightValue(Number(weight.weight_kg), units))) : ''))
  const [val, setVal] = useState(weight ? shown : initialValue != null ? String(initialValue) : '')
  const [note, setNote] = useState(weight?.note || '')
  const [busy, setBusy] = useState(false)
  const [sheetRef, dismiss] = useSheetClose(onClose)

  // Untouched, an edited weigh-in keeps its exact weight (the box shows it to 0.1).
  const kg = editing && val === shown ? Number(weight.weight_kg) : inputToKg(val, units)
  const future = date > today
  const needsTime = !time && date !== today && !(editing && date === weight.log_date)
  // A weigh-in moved to today with no time is stamped now; to another day, 7:00 am.
  const movedToToday = editing && !time && date === today && date !== weight.log_date
  const weighedAt = time ? logTimeToIso(date, time, dayStart) : needsTime ? logTimeToIso(date, '07:00', dayStart) : movedToToday ? new Date().toISOString() : null
  const futureTime = Boolean(weighedAt) && Date.parse(weighedAt) > Date.now() + 5 * 60e3
  const valid = Boolean(date) && !future && !futureTime && kg != null && isValidWeightKg(kg)
  const sameDay = weights.filter((w) => w.log_date === date && w.id !== weight?.id)
  // The weigh-in just before this one (weights are sorted by day, then time).
  const at = timeMs
  const myTime = weighedAt ? at(weighedAt) : editing && date === weight.log_date ? at(weight.weighed_at) : Date.now()
  const prev = [...weights].reverse().find((w) => w.id !== weight?.id && (w.log_date < date || (w.log_date === date && at(w.weighed_at) < myTime)))

  async function run(fn, msg) {
    setBusy(true)
    try {
      await fn()
      await reloadWeights()
      toast(msg)
      dismiss()
    } catch (e) {
      toast(e.message, 'error')
      setBusy(false)
    }
  }

  function save(e) {
    e.preventDefault()
    if (!valid) return
    const row = { log_date: date, weight_kg: kg, note, weighed_at: weighedAt }
    run(() => (editing ? store.updateWeight(weight.id, row) : store.addWeight(row)), editing ? 'Weigh-in updated' : 'Weight saved')
  }

  function remove() {
    const at = weight.weighed_at ? ` at ${formatTime(weight.weighed_at)}` : ''
    if (!window.confirm(`Delete the weigh-in for ${formatDayLabel(weight.log_date, today)}${at}?`)) return
    run(() => store.deleteWeight(weight.id), 'Weigh-in deleted')
  }

  const quick = [
    [today, 'Today'],
    [addDays(today, -1), 'Yesterday'],
    [addDays(today, -2), formatDayLabel(addDays(today, -2), today)],
  ]

  return (
    <Sheet ref={sheetRef} title={editing ? 'Edit weigh-in' : 'Weigh-in'} onClose={onClose}>
      <form onSubmit={save}>
        <label className="field">
          <span>Weight ({weightUnit(units)})</span>
          <input
            className="input weight-input num"
            inputMode="decimal"
            autoFocus={!editing}
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder={units === 'imperial' ? 'e.g. 185.4' : 'e.g. 84.1'}
          />
          {val && kg == null && <small className="danger-text">Numbers only, e.g. 185.4</small>}
          {val && kg != null && !isValidWeightKg(kg) && <small className="danger-text">That doesn’t look like a realistic adult weight.</small>}
          {prev && kg != null && isValidWeightKg(kg) && (
            <small className="muted">
              {weightDelta(kg, prev.weight_kg, units)} vs {prev.log_date === date && prev.weighed_at ? formatTime(prev.weighed_at) : relDay(prev.log_date, today)} ({displayWeight(Number(prev.weight_kg), units)})
            </small>
          )}
        </label>

        <label className="field">
          <span>Date</span>
          <input className="input date-input" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <div className="chip-wrap date-chips">
          {quick.map(([d, label]) => (
            <button key={d} type="button" className={`chip${date === d ? ' tinted' : ''}`} aria-pressed={date === d} onClick={() => setDate(d)}>
              {label}
            </button>
          ))}
        </div>
        {future && <p className="small danger-text">That date is in the future.</p>}

        <label className="field">
          <span>Time{needsTime ? ' (7:00 am if left blank)' : !time && !editing ? ' (leave blank for now)' : ''}</span>
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          {futureTime && !future && <small className="danger-text">That time hasn’t happened yet.</small>}
        </label>

        <label className="field">
          <span>Note (optional)</span>
          <input className="input" maxLength={300} placeholder="Salty dinner, period week, poor sleep…" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {sameDay.length > 0 && (
          <section className="mb-4">
            <div className="list-header mt-1">Also logged {relDay(date, today)}</div>
            <div className="list">
              {sameDay.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className="list-row"
                  onClick={() => openSheet('weight', { weight: w })}
                  aria-label={`Edit the ${formatTime(w.weighed_at) || 'earlier'} weigh-in`}
                >
                  <span className="label">{formatTime(w.weighed_at) || 'Earlier'}</span>
                  <strong className="num">{displayWeight(Number(w.weight_kg), units)}</strong>
                  <Chevron />
                </button>
              ))}
            </div>
          </section>
        )}

        <button className="btn block" disabled={busy || !valid}>
          {editing ? 'Save changes' : 'Save'}
        </button>
        {editing && (
          <button type="button" className="btn destructive block mt-3" disabled={busy} onClick={remove}>
            Delete weigh-in
          </button>
        )}
        <p className="list-footer mt-3">
          Log as many as you like. Your trend uses each day’s first weigh-in, so for the fairest comparison weigh in the morning, after the toilet, before food.
        </p>
      </form>
    </Sheet>
  )
}
