// The Blossom dashboard's calorie ring: chunky, separate, round-ended arcs.
// Pure geometry (degrees, clockwise from the top): tested in tests/ring.test.js.

export const RING = { size: 300, r: 124, stroke: 36 }

/** How far one round end reaches past the end of its line, in degrees. */
export const CAP_DEG = ((RING.stroke / 2 / RING.r) * 180) / Math.PI
const GAP_DEG = 4
/** The least room an arc needs: a single dot, and the gap after it. */
export const MIN_DEG = 2 * CAP_DEG + GAP_DEG

/**
 * Lay the day around the ring.
 * meals: [{ key, kcal }] in the order they are eaten; target: the day's kcal.
 * Returns [{ key, start, len }]: where each line starts and how long it is
 * before its round ends. What's left to eat comes last as 'rest'; anything
 * past the target is 'over'. An arc too small to draw becomes a dot, and the
 * bigger ones make room for it, so the whole always adds up to one ring.
 */
export function ringArcs(meals, target) {
  const goal = Math.max(0, Number(target) || 0)
  let room = goal
  let over = 0
  const parts = []
  for (const m of meals) {
    const kcal = Math.max(0, Number(m.kcal) || 0)
    const within = Math.min(kcal, room)
    if (within > 0) parts.push({ key: m.key, v: within })
    over += kcal - within
    room -= within
  }
  if (over > 0) parts.push({ key: 'over', v: over })
  if (room > 0) parts.push({ key: 'rest', v: room })
  const total = parts.reduce((s, p) => s + p.v, 0)
  if (!total) return [{ key: 'rest', start: 0, len: 360 }]
  if (parts.length === 1) return [{ key: parts[0].key, start: 0, len: 360 }]

  // Give the small ones their minimum, then share the rest out. Shrinking the
  // big ones can push another under the minimum, so repeat until it settles.
  const small = new Set()
  let spans
  for (;;) {
    const big = parts.filter((p) => !small.has(p.key))
    const sum = big.reduce((s, p) => s + p.v, 0)
    const free = 360 - small.size * MIN_DEG
    spans = parts.map((p) => (small.has(p.key) ? MIN_DEG : (p.v / sum) * free))
    const next = parts.find((p, i) => !small.has(p.key) && spans[i] < MIN_DEG - 1e-9)
    if (!next) break
    small.add(next.key)
  }
  let at = 0
  return parts.map((p, i) => {
    const arc = { key: p.key, start: at + CAP_DEG + GAP_DEG / 2, len: Math.max(0, spans[i] - MIN_DEG) }
    at += spans[i]
    return arc
  })
}
