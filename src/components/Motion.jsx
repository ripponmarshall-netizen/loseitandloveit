// Small motions for things that change in place. The ideas for the digits, the
// rows, the tick, the chip, the text and the icon swap come from the free
// transitions at transitions.dev (Jakub Antalik), redone with Mimi's own
// springs and durations and without their blur, which is slow on an iPhone.
import { useEffect, useState } from 'react'
import { digitParts, mergeRows, settleRows } from '../lib/motion.js'
import { CountUp, Icon, reducedMotion } from './ui.jsx'

const DIGITS_MS = 1000 // the wait, the stagger and the spring in styles.css, with room to spare
const SWAP_MS = 400
const ROW_OUT_MS = 650
const ROW_IN_MS = 1900

/** The value before this one, for as long as the swap between them runs. */
function useSwap(text, value, ms) {
  const [s, setS] = useState({ text, value, old: null, up: true, n: 0 })
  // Set while rendering, so the swap starts in the same frame as the change.
  if (s.text !== text) setS({ text, value, old: reducedMotion() ? null : s.text, up: value >= s.value, n: s.n + 1 })
  useEffect(() => {
    if (s.old == null) return
    const t = setTimeout(() => setS((x) => ({ ...x, old: null })), ms)
    return () => clearTimeout(t)
  }, [s.n, s.old, ms])
  return s
}

/**
 * A number whose changed digits swap: the old ones leave upwards and the new
 * ones spring in. `quiet` is a small cross-fade instead, up or down with the
 * value, for numbers that change often. At rest it is plain text.
 */
export function Digits({ text, value = 0, quiet = false }) {
  const s = useSwap(String(text), value, DIGITS_MS)
  if (s.old == null) return s.text
  return (
    <span key={s.n} className={`digits${quiet ? ' quiet' : ''}`} style={{ '--dir': s.up ? 1 : -1 }}>
      {digitParts(s.old, s.text).map((d, k) =>
        d.i == null ? (
          <span key={k}>{d.ch}</span>
        ) : (
          <span key={k} className="digit" style={{ '--i': Math.min(d.i, 3) }}>
            {d.old && <span className="old" aria-hidden="true">{d.old}</span>}
            <span className="new">{d.ch}</span>
          </span>
        ),
      )}
    </span>
  )
}

/** The day's big number: counts up when the day opens, then swaps digits as things are logged. */
export function BigNumber({ value }) {
  const [opening, setOpening] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setOpening(false), 900)
    return () => clearTimeout(t)
  }, [])
  return opening ? <CountUp value={value} /> : <Digits text={Math.round(value).toLocaleString('en-GB')} value={value} />
}

/** A few words that change in place: the old lift away, the new come up. */
export function TextSwap({ text }) {
  const s = useSwap(text, 0, SWAP_MS)
  if (s.old == null) return s.text
  return (
    <span key={s.n} className="text-swap">
      <span className="old" aria-hidden="true">{s.old}</span>
      <span className="new">{s.text}</span>
    </span>
  )
}

/** Two icons in one place, the second shown when `on`. */
export function IconSwap({ on, a, b }) {
  return (
    <span className={`icon-swap${on ? ' on' : ''}`} aria-hidden="true">
      <Icon name={a} />
      <Icon name={b} />
    </span>
  )
}

/** A tick that draws itself when it appears. */
export const Tick = (props) => <Icon name="check" className="tick" pathLength={1} {...props} />

/**
 * A list whose rows open when they are added and fold away when they go.
 * `children` draws one item. The rows there at first don't move.
 */
export function Rows({ items, children }) {
  const [s, setS] = useState(() => ({ items, rows: mergeRows(null, items) }))
  if (s.items !== items) setS({ items, rows: reducedMotion() ? mergeRows(null, items) : mergeRows(s.rows, items) })
  // Which rows are on their way, as text, so another change of the same kind starts the clock again.
  const moving = (state) => s.rows.filter((r) => r.state === state).map((r) => r.id).join()
  const out = moving('out')
  const fresh = moving('in')
  useEffect(() => {
    const settle = (state, ms) => setTimeout(() => setS((x) => ({ ...x, rows: settleRows(x.rows, state) })), ms)
    const timers = [out && settle('out', ROW_OUT_MS), fresh && settle('in', ROW_IN_MS)]
    return () => timers.forEach((t) => clearTimeout(t))
  }, [out, fresh])
  return s.rows.map((r) => (
    <div key={r.id} className={`row-fold${r.state ? ` ${r.state}` : ''}`} inert={r.state === 'out'}>
      <div className="row-clip">{children(r.item)}</div>
    </div>
  ))
}
