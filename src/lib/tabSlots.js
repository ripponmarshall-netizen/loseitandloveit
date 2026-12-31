// Where the tab bar's mark sits. The current tab shows its name, so it is GROW
// times as wide as the others; every tab before it is one plain share wide.
// Worked out, not measured: the tabs are still widening when the mark sets off.

export const GROW = 2.1

/** inner: the room for the tabs; pad: the space before the first. Returns { x, w } for tab `i` as the current one. */
export function tabSlot(i, count, inner, pad = 0) {
  const share = inner / (GROW + count - 1)
  return { x: pad + i * share, w: GROW * share }
}

/** The tab the mark is nearest when it is let go with its left edge at `x`. */
export function tabAt(x, count, inner, pad = 0) {
  const share = inner / (GROW + count - 1)
  if (!(share > 0)) return 0
  return Math.max(0, Math.min(count - 1, Math.round((x - pad) / share)))
}
