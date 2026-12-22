// Per-device preferences (not synced): appearance and which food databases to use.
// Kept in localStorage so they apply instantly, before the profile loads.

import { isChristmasSeason } from './dates.js'

const KEY = 'lili:prefs'

export const DEFAULT_PREFS = {
  theme: 'system', // 'system' | 'light' | 'dark'
  look: 'blossom', // 'blossom' (pastel, src/blossom.css) | 'classic' (flat ink, styles.css alone)
  christmas: true, // snow and Mimi's Santa hat, 1 Dec to 6 Jan
  usda: true, // USDA FoodData Central
  off: true, // Open Food Facts
  aiChecks: true, // AI estimates look foods up in the databases first
  checkinHours: 3, // Mimi's check-ins: every 2 or 3 hours while the app is open, 0 = off
}

export function readPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function writePrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    /* private mode: preferences just won't persist */
  }
}

// The browser's own bars, to match --bg in styles.css and blossom.css.
const BAR = { blossom: { light: '#fdf4ec', dark: '#1c1420' }, classic: { light: '#ffffff', dark: '#0c1120' } }

export function applyLook(look) {
  document.documentElement.dataset.look = look === 'classic' ? 'classic' : 'blossom'
}

// index.html runs the same logic inline before first paint (no flash).
export function applyTheme(theme, look) {
  const root = document.documentElement
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme
  else delete root.dataset.theme
  const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', BAR[look === 'classic' ? 'classic' : 'blossom'][dark ? 'dark' : 'light']))
}

// Christmas touches (styles.css, :root.festive). index.html runs the same
// check inline before first paint, so the splash penguin wears the hat too.
export function applyFestive(on, now = new Date()) {
  document.documentElement.classList.toggle('festive', on !== false && isChristmasSeason(now))
}
