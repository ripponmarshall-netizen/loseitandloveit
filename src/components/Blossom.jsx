// Pieces only the Blossom look draws (src/blossom.css): the calorie ring, the
// week of flowers and the petal burst. Classic never renders them.
import { useApp } from '../appContext.js'
import { addDays, formatDayLabel, parseISODate } from '../lib/dates.js'
import { isLoggedDay, weekStart } from '../lib/calc.js'
import { MEALS, MEAL_ICON } from '../lib/meals.js'
import { RING, ringArcs } from '../lib/ring.js'
import { BigNumber, TextSwap, Tick } from './Motion.jsx'
import { Icon } from './ui.jsx'

export const useBlossom = () => useApp().prefs.look !== 'classic'

/** "Good morning, Tanya": by the clock, with the name when there is one. */
export function greeting(name, hour = new Date().getHours()) {
  const part = hour < 4 ? 'Hello' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const first = (name || '').trim().split(/\s+/)[0]
  return first ? `${part}, ${first}` : part
}

/** Where a point sits on the ring, for the icon at the start of each arc. */
const pointAt = (deg) => {
  const a = ((deg - 90) * Math.PI) / 180
  return { x: RING.size / 2 + RING.r * Math.cos(a), y: RING.size / 2 + RING.r * Math.sin(a) }
}

/** The day's calories as a ring: an arc per meal, a pale one for what's left. */
export function DayRing({ meals, target, children }) {
  const arcs = ringArcs(MEALS.map((key, i) => ({ key, kcal: meals[i] })), target)
  const c = RING.size / 2
  // The glow in the middle rises with the day: full once the target is eaten.
  const eaten = target > 0 ? Math.min(1, meals.reduce((s, k) => s + k, 0) / target) : 0
  return (
    <span className="day-ring" style={{ '--f': eaten }}>
      <svg viewBox={`0 0 ${RING.size} ${RING.size}`} aria-hidden="true">
        {arcs.map((a, i) => (
          <circle
            key={a.key}
            className={`ring-arc ${a.key}`}
            cx={c}
            cy={c}
            r={RING.r}
            pathLength="360"
            strokeWidth={RING.stroke}
            style={{ '--start': `${a.start - 90}deg`, '--len': Math.max(0.01, a.len), '--i': i }}
          />
        ))}
        {arcs.filter((a) => a.key !== 'rest').map((a, i) => {
          const p = pointAt(a.start)
          return (
            <g key={a.key} className="ring-icon" style={{ '--x': `${p.x - 10}px`, '--y': `${p.y - 10}px`, '--i': i }}>
              <Icon name={a.key === 'over' ? 'up' : MEAL_ICON[a.key]} size={20} strokeWidth={1.8} />
            </g>
          )
        })}
      </svg>
      <span className="ring-centre">{children}</span>
    </span>
  )
}

/** What the ring says in its middle: kcal left (or over), then eaten of the goal. */
export function RingFigure({ left, over, eaten, target, done }) {
  return (
    <>
      <span className={`ring-num num${over ? ' over' : ''}`}><BigNumber value={Math.abs(left)} /></span>
      <span className="ring-unit">
        {done && <Tick size={15} strokeWidth={2.6} />}
        <TextSwap text={over ? 'kcal over' : 'kcal left'} />
      </span>
      <span className="ring-of num">{eaten} of {target}</span>
    </>
  )
}

const DAY_NUM = new Intl.DateTimeFormat('en-GB', { day: 'numeric' })
const DAY_SHORT = new Intl.DateTimeFormat('en-GB', { weekday: 'short' })

/** Monday to Sunday around the shown day: a flower for each day logged; tap one to open it. */
export function WeekStrip({ recent, date, today, onPick }) {
  const monday = weekStart(date)
  return (
    <div className="week-strip" role="group" aria-label="Days this week">
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(monday, i)
        const when = parseISODate(d)
        const logged = isLoggedDay(recent?.daily[d])
        return (
          <button
            key={d}
            type="button"
            className={`strip-day${logged ? ' logged' : ''}${d === today ? ' today' : ''}${d === date ? ' on' : ''}`}
            style={{ '--i': i }}
            disabled={d > today}
            aria-current={d === date ? 'date' : undefined}
            aria-label={`${formatDayLabel(d, today)}${logged ? ', logged' : ''}`}
            onClick={() => onPick(d)}
          >
            <small>{DAY_SHORT.format(when).slice(0, 2)}</small>
            <span className="num">{DAY_NUM.format(when)}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Hearts, petals and dots thrown out from the middle, once. */
export function PetalBurst() {
  return (
    <span className="confetti petals" aria-hidden="true">
      {Array.from({ length: 16 }, (_, k) => <i key={k} style={{ '--k': k }} />)}
    </span>
  )
}

/** One entry's macros as three small coloured pills. */
export function MacroPills({ totals }) {
  const parts = [['P', totals.protein, 'protein'], ['C', totals.carbs, 'carbs'], ['F', totals.fat, 'fat']].filter(([, v]) => Math.round(v) > 0)
  if (!parts.length) return null
  return (
    <span className="macro-pills num">
      {parts.map(([l, v, k]) => <span key={k} className={k}>{l} {Math.round(v)}</span>)}
    </span>
  )
}
