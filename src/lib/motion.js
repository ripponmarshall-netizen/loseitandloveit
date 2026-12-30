// What moves when a number, a line of text or a list changes: which digits
// swap, and which rows are on their way in or out. Pure and unit-tested; the
// components are in components/Motion.jsx, the motion itself in styles.css.

/**
 * Split a new number for the swap from the old one: [{ ch, old, i }]. A
 * character that stays where it was has no `i`. The rest are numbered from
 * the left, for the stagger, and carry the digit they replace if there was
 * one. A number that gets longer or shorter swaps every digit.
 */
export function digitParts(from, to) {
  const same = from.length === to.length
  let i = 0
  return [...to].map((ch, k) => {
    if (!/\d/.test(ch) || (same && from[k] === ch)) return { ch }
    const old = from[from.length - (to.length - k)]
    return { ch, old: old && /\d/.test(old) ? old : null, i: i++ }
  })
}

/**
 * The rows to draw for a list that has just changed: [{ id, item, state }].
 * Items new since last time are 'in'; ones that have gone stay where they
 * were, as 'out', until settleRows drops them. The first list shows as it is.
 */
export function mergeRows(prev, items) {
  if (!prev) return items.map((item) => ({ id: item.id, item, state: null }))
  const before = new Map(prev.map((r) => [r.id, r]))
  const rows = items.map((item) => {
    const was = before.get(item.id)
    return { id: item.id, item, state: !was || was.state === 'out' ? 'in' : was.state }
  })
  const now = new Set(items.map((item) => item.id))
  prev.forEach((r, k) => {
    if (now.has(r.id)) return
    const after = k ? rows.findIndex((x) => x.id === prev[k - 1].id) : -1
    rows.splice(after + 1, 0, { ...r, state: 'out' })
  })
  return rows
}

/** The list once its moves are over: `state` 'out' drops those rows, 'in' lets them rest. */
export const settleRows = (rows, state) =>
  state === 'out' ? rows.filter((r) => r.state !== 'out') : rows.map((r) => (r.state === 'in' ? { ...r, state: null } : r))
