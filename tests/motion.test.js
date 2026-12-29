import { test } from 'node:test'
import assert from 'node:assert/strict'
import { digitParts, mergeRows, settleRows } from '../src/lib/motion.js'

test('only the digits that changed swap, numbered from the left', () => {
  assert.deepEqual(digitParts('1,299', '1,305'), [{ ch: '1' }, { ch: ',' }, { ch: '3', old: '2', i: 0 }, { ch: '0', old: '9', i: 1 }, { ch: '5', old: '9', i: 2 }])
  assert.deepEqual(digitParts('1.2', '1.4'), [{ ch: '1' }, { ch: '.' }, { ch: '4', old: '2', i: 0 }])
})

test('a shorter or longer number swaps every digit, lined up from the right', () => {
  assert.deepEqual(digitParts('1,020', '870'), [{ ch: '8', old: '0', i: 0 }, { ch: '7', old: '2', i: 1 }, { ch: '0', old: '0', i: 2 }])
  assert.deepEqual(digitParts('95', '105'), [{ ch: '1', old: null, i: 0 }, { ch: '0', old: '9', i: 1 }, { ch: '5', old: '5', i: 2 }])
})

const list = (...ids) => ids.map((id) => ({ id }))
const show = (rows) => rows.map((r) => r.id + (r.state === 'in' ? '+' : r.state === 'out' ? '-' : '')).join(' ')

test('the first list shows without moving', () => {
  assert.equal(show(mergeRows(null, list('a', 'b'))), 'a b')
})

test('added rows open, and removed ones fold where they were', () => {
  let rows = mergeRows(null, list('a', 'b', 'c', 'd'))
  rows = mergeRows(rows, list('a', 'd', 'e'))
  assert.equal(show(rows), 'a b- c- d e+')
  assert.equal(show(settleRows(rows, 'out')), 'a d e+')
  assert.equal(show(settleRows(rows, 'in')), 'a b- c- d e')
  assert.equal(show(mergeRows(mergeRows(null, list('a', 'b')), list('b'))), 'a- b')
})

test('undo while a row is folding opens it again; a second delete keeps the first in place', () => {
  const rows = mergeRows(mergeRows(null, list('a', 'b', 'c')), list('a', 'c'))
  assert.equal(show(mergeRows(rows, list('a', 'b', 'c'))), 'a b+ c')
  assert.equal(show(mergeRows(rows, list('c'))), 'a- b- c')
})

test('a changed item is shown as it is now', () => {
  const rows = mergeRows([{ id: 'a', item: { id: 'a', kcal: 1 }, state: null }], [{ id: 'a', kcal: 2 }])
  assert.deepEqual(rows, [{ id: 'a', item: { id: 'a', kcal: 2 }, state: null }])
})
