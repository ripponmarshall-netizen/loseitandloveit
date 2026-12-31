import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GROW, tabAt, tabSlot } from '../src/lib/tabSlots.js'

test('the mark covers the current tab, and the tabs fill the bar whichever is open', () => {
  const inner = 288
  const share = inner / (GROW + 2)
  for (let i = 0; i < 3; i++) {
    const s = tabSlot(i, 3, inner, 7)
    assert.ok(Math.abs(s.x - (7 + i * share)) < 1e-9)
    assert.ok(Math.abs(s.w + (2 - i) * share + s.x - 7 - inner) < 1e-9)
  }
})

test('letting go of the mark picks the nearest tab, never one off the ends', () => {
  const inner = 288
  for (let i = 0; i < 3; i++) {
    const { x } = tabSlot(i, 3, inner, 7)
    assert.equal(tabAt(x, 3, inner, 7), i)
    assert.equal(tabAt(x + 20, 3, inner, 7), i)
  }
  assert.equal(tabAt(-50, 3, inner, 7), 0)
  assert.equal(tabAt(999, 3, inner, 7), 2)
  assert.equal(tabAt(10, 3, 0, 0), 0) // a bar with no width yet
})

test('every tab is wide enough to tap on the smallest iPhone', () => {
  const inner = 320 - 2 * 14 - 10 - 58 - 2 * 7
  assert.ok(inner / (GROW + 2) >= 44)
})
