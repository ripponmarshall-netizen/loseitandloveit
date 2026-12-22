import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CAP_DEG, MIN_DEG, ringArcs } from '../src/lib/ring.js'

const day = (b, l, d, s) => [{ key: 'breakfast', kcal: b }, { key: 'lunch', kcal: l }, { key: 'dinner', kcal: d }, { key: 'snack', kcal: s }]
const covered = (arcs) => arcs.reduce((s, a) => s + a.len + MIN_DEG, 0)

test('an empty day is one unbroken ring', () => {
  assert.deepEqual(ringArcs(day(0, 0, 0, 0), 1800), [{ key: 'rest', start: 0, len: 360 }])
  assert.deepEqual(ringArcs([], 0), [{ key: 'rest', start: 0, len: 360 }])
})

test('each meal gets its share, in order, with what is left last', () => {
  const arcs = ringArcs(day(450, 450, 0, 0), 1800)
  assert.deepEqual(arcs.map((a) => a.key), ['breakfast', 'lunch', 'rest'])
  assert.ok(Math.abs(arcs[0].len + MIN_DEG - 90) < 1e-6)
  assert.ok(Math.abs(arcs[2].len + MIN_DEG - 180) < 1e-6)
  assert.ok(Math.abs(covered(arcs) - 360) < 1e-6)
})

test('a tiny snack is a dot, never lost, and the ring still adds up', () => {
  const arcs = ringArcs(day(600, 600, 550, 15), 1800)
  const snack = arcs.find((a) => a.key === 'snack')
  assert.equal(snack.len, 0)
  assert.ok(Math.abs(covered(arcs) - 360) < 1e-6)
  for (let i = 1; i < arcs.length; i++) assert.ok(arcs[i].start - CAP_DEG > arcs[i - 1].start + arcs[i - 1].len + CAP_DEG)
})

test('past the target the extra is its own arc and nothing is left', () => {
  const arcs = ringArcs(day(500, 700, 900, 200), 1800)
  assert.deepEqual(arcs.map((a) => a.key), ['breakfast', 'lunch', 'dinner', 'over'])
  assert.ok(Math.abs(covered(arcs) - 360) < 1e-6)
  assert.deepEqual(ringArcs(day(1800, 0, 0, 0), 1800), [{ key: 'breakfast', start: 0, len: 360 }])
})
