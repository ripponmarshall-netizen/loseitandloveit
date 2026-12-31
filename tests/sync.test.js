import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEngine, newId } from '../src/lib/engine.js'
import { createSync, RemoteError } from '../src/lib/sync.js'

const USER = '11111111-1111-4111-8111-111111111111'

// A tiny in-memory stand-in for Supabase.
function fakeRemote() {
  const tables = {}
  const rows = (t) => (tables[t] ||= [])
  const r = {
    tables,
    online: true,
    calls: [],
    reject: null, // (table, row) => RemoteError | null
    hold: null, // a promise the next upsert waits on
    async ready() {
      return true
    },
    net() {
      if (!r.online) throw new RemoteError('No connection')
    },
    async fetch(table, { since, until, limit } = {}) {
      r.net()
      let out = rows(table).filter((x) => (!since || x.log_date >= since) && (!until || x.log_date <= until))
      if (limit) out = out.slice(-limit)
      return out.map((x) => ({ ...x }))
    },
    async upsert(table, list, opts) {
      r.net()
      r.calls.push({ table, n: list.length, opts })
      if (r.hold) await r.hold
      for (const row of list) {
        const err = r.reject?.(table, row, opts)
        if (err) throw err
      }
      for (const row of list) {
        const match = opts?.onConflict ? (x) => x.log_date === row.log_date : (x) => x.id === row.id
        const i = rows(table).findIndex(match)
        if (i >= 0) rows(table)[i] = { ...rows(table)[i], ...row }
        else rows(table).push({ id: row.id || newId(), ...row })
      }
    },
    async remove(table, id) {
      r.net()
      tables[table] = rows(table).filter((x) => x.id !== id)
    },
    async clear(table) {
      r.net()
      tables[table] = []
    },
  }
  return r
}

function setup({ remote = fakeRemote(), initial } = {}) {
  const events = []
  let saved = initial
  let sync
  const engine = createEngine({ initial, profileId: USER, persist: (db) => (saved = JSON.parse(JSON.stringify(db))), onWrite: (...a) => sync.queue(...a) })
  // defer does nothing: tests call flush() themselves.
  sync = createSync({ engine, remote, userId: USER, emit: (e) => events.push(e), defer: () => {} })
  return { engine, sync, remote, events, saved: () => saved }
}

const entry = (over = {}) => ({ log_date: '2026-11-10', meal: 'lunch', name: 'Patty', calories: 470, ...over })

test('first pull loads the account and reports a change', async () => {
  const remote = fakeRemote()
  remote.tables.profiles = [{ id: USER, display_name: 'R', units: 'imperial' }]
  remote.tables.food_entries = [{ id: 'e1', user_id: USER, ...entry(), created_at: '2026-11-10T12:00:00Z' }]
  const { engine, sync, events } = setup({ remote })
  assert.equal(sync.synced, false)
  assert.equal(await sync.pull({ full: true }), true)
  assert.equal((await engine.getProfile()).display_name, 'R')
  const rows = await engine.listEntries('2026-11-10', '2026-11-10')
  assert.equal(rows.length, 1)
  assert.equal('user_id' in rows[0], false)
  assert.ok(events.some((e) => e.type === 'change'))
  assert.equal(sync.synced, true)
})

test('writes made offline wait in the outbox and reach the server later', async () => {
  const { engine, sync, remote, saved } = setup()
  remote.online = false
  const [row] = await engine.addEntries([entry()])
  await engine.saveDailyLog('2026-11-10', { water_ml: 500 })
  assert.equal(await sync.flush(), false)
  assert.equal(sync.status().pending, 2)
  assert.equal(sync.status().offline, true)
  assert.equal(saved().outbox.length, 2) // survives closing the app
  assert.equal((await engine.listEntries('2026-11-10', '2026-11-10')).length, 1) // still readable

  remote.online = true
  assert.equal(await sync.flush(), true)
  assert.equal(sync.status().pending, 0)
  assert.equal(remote.tables.food_entries[0].id, row.id)
  assert.equal(remote.tables.food_entries[0].user_id, USER)
  assert.equal(remote.tables.daily_logs[0].water_ml, 500)
})

test('the outbox is restored from the device after a restart', async () => {
  const a = setup()
  a.remote.online = false
  await a.engine.addEntries([entry()])
  await a.sync.flush()
  const b = setup({ initial: a.saved() })
  assert.equal(b.sync.status().pending, 1)
  assert.equal(await b.sync.flush(), true)
  assert.equal(b.remote.tables.food_entries.length, 1)
})

test('several edits to one row are sent once, with the latest values', async () => {
  const { engine, sync, remote } = setup()
  const [row] = await engine.addEntries([entry()])
  await engine.updateEntry(row.id, { servings: 2 })
  await engine.updateEntry(row.id, { servings: 3 })
  assert.equal(sync.status().pending, 1)
  await sync.flush()
  assert.equal(remote.tables.food_entries.length, 1)
  assert.equal(remote.tables.food_entries[0].servings, 3)
})

test('an edit made while the row is being sent is sent again', async () => {
  const { engine, sync, remote } = setup()
  const [row] = await engine.addEntries([entry()])
  let release
  remote.hold = new Promise((r) => (release = r))
  const flushing = sync.flush()
  await new Promise((r) => setTimeout(r, 5))
  await engine.updateEntry(row.id, { servings: 4 })
  remote.hold = null
  release()
  await flushing
  await sync.flush()
  assert.equal(remote.tables.food_entries[0].servings, 4)
  assert.equal(sync.status().pending, 0)
})

test('a row added and deleted offline leaves nothing on the server', async () => {
  const { engine, sync, remote } = setup()
  remote.online = false
  const [row] = await engine.addEntries([entry()])
  await engine.deleteEntry(row.id)
  remote.online = true
  await sync.flush()
  assert.equal((remote.tables.food_entries || []).length, 0)
  assert.equal(sync.status().pending, 0)
})

test('pull keeps unsent changes and takes everything else from the server', async () => {
  const remote = fakeRemote()
  remote.tables.food_entries = [
    { id: 'keep', ...entry({ name: 'Server copy' }), created_at: '2026-11-10T08:00:00Z' },
    { id: 'edited', ...entry({ name: 'Old name' }), created_at: '2026-11-10T09:00:00Z' },
    { id: 'gone', ...entry({ name: 'Deleted here' }), created_at: '2026-11-10T10:00:00Z' },
  ]
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  // Offline: edit one, delete one, add one. Meanwhile another device adds and removes rows.
  remote.online = false
  await engine.updateEntry('edited', { name: 'New name' })
  await engine.deleteEntry('gone')
  await engine.addEntries([entry({ name: 'Made offline' })])
  await sync.flush()
  remote.tables.food_entries = remote.tables.food_entries.filter((r) => r.id !== 'keep')
  remote.tables.food_entries.push({ id: 'other-device', ...entry({ name: 'From iPad' }), created_at: '2026-11-10T11:00:00Z' })
  remote.online = true
  await sync.pull()
  const names = (await engine.listEntries('2026-11-10', '2026-11-10')).map((r) => r.name).sort()
  assert.deepEqual(names, ['From iPad', 'Made offline', 'New name'])
  assert.deepEqual(remote.tables.food_entries.map((r) => r.name).sort(), ['From iPad', 'Made offline', 'New name'])
})

test('a routine pull leaves days outside the sync window alone', async () => {
  const remote = fakeRemote()
  const old = { id: 'old', ...entry({ log_date: '2020-01-01' }), created_at: '2020-01-01T08:00:00Z' }
  remote.tables.food_entries = [old]
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  assert.equal((await engine.listEntries('2020-01-01', '2020-01-01')).length, 1)
  await sync.pull() // windowed: the fake only returns rows since the window start
  assert.equal((await engine.listEntries('2020-01-01', '2020-01-01')).length, 1)
})

test('a change the server refuses is dropped, reported and undone by the next pull', async () => {
  const { engine, sync, remote, events } = setup()
  await sync.pull({ full: true })
  remote.reject = (table, row) => (row.name === 'Bad' ? new RemoteError('violates check constraint', { permanent: true, code: '23514', status: 400 }) : null)
  await engine.addEntries([entry({ name: 'Good' }), entry({ name: 'Bad' }), entry({ name: 'Fine' })])
  assert.equal(await sync.flush(), true)
  assert.deepEqual(remote.tables.food_entries.map((r) => r.name).sort(), ['Fine', 'Good'])
  assert.equal(events.filter((e) => e.type === 'error').length, 1)
  await sync.pull()
  assert.deepEqual((await engine.listEntries('2026-11-10', '2026-11-10')).map((r) => r.name).sort(), ['Fine', 'Good'])
})

test('a second weigh-in on a database without 0007 is refused with a message naming the migration', async () => {
  const { engine, sync, remote, events } = setup()
  await sync.pull({ full: true })
  // Before 0007: one row per day and no weighed_at column.
  remote.reject = (table, row) => {
    if (table !== 'weights') return null
    if ('weighed_at' in row) return new RemoteError("Could not find the 'weighed_at' column of 'weights' in the schema cache", { permanent: true, code: 'PGRST204', status: 400 })
    if (remote.tables.weights?.some((x) => x.log_date === row.log_date && x.id !== row.id)) return new RemoteError('duplicate key', { permanent: true, code: '23505', status: 409 })
    return null
  }
  await engine.addWeight({ log_date: '2026-11-10', weight_kg: 100 })
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.weights.length, 1)
  await engine.addWeight({ log_date: '2026-11-10', weight_kg: 99.5 })
  await sync.flush()
  assert.equal(remote.tables.weights.length, 1)
  assert.equal(remote.tables.weights[0].weight_kg, 100) // never overwrites the first
  assert.ok(events.some((e) => e.type === 'error' && /0007_multiple_checkins/.test(e.message)), JSON.stringify(events))
})

test('several weigh-ins a day: each kept, sorted by time, synced with weighed_at', async () => {
  const { engine, sync, remote } = setup()
  await sync.pull({ full: true })
  await engine.addWeight({ log_date: '2026-11-10', weight_kg: 101, weighed_at: '2026-11-10T22:00:00.000Z' })
  await engine.addWeight({ log_date: '2026-11-10', weight_kg: 100, weighed_at: '2026-11-10T11:30:00.000Z' })
  await engine.addWeight({ log_date: '2026-11-09', weight_kg: 100.4 })
  const w = await engine.listWeights()
  assert.deepEqual(w.map((x) => x.weight_kg), [100.4, 100, 101])
  assert.ok(w[0].weighed_at, 'a new weigh-in gets the time it was logged')
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.weights.length, 3)
  assert.ok(remote.tables.weights.every((x) => x.weighed_at))
  // Supabase sends '+00:00' timestamps; order must still be by instant.
  remote.tables.weights.find((x) => x.weight_kg === 101).weighed_at = '2026-11-10T22:00:00+00:00'
  remote.tables.weights.find((x) => x.weight_kg === 100).weighed_at = '2026-11-10T11:30:00+00:00'
  await sync.pull({ full: true })
  assert.deepEqual((await engine.listWeights()).map((x) => x.weight_kg), [100.4, 100, 101])
  // Editing without a time keeps the one it had; an older row without one stays without.
  const [first] = await engine.listWeights()
  const edited = await engine.updateWeight(first.id, { log_date: '2026-11-09', weight_kg: 100.2 })
  assert.equal(edited.weighed_at, first.weighed_at)
})

test('mood check-ins: many a day, the daily row mirrors the latest, delete falls back', async () => {
  const { engine, sync, remote } = setup()
  await sync.pull({ full: true })
  await engine.addMood('2026-11-10', { mood: 4, energy: 3, logged_at: '2026-11-10T12:00:00.000Z' })
  await engine.addMood('2026-11-10', { mood: 2, logged_at: '2026-11-10T20:00:00.000Z' })
  const late = await engine.addMood('2026-11-10', { mood: 5, energy: 9, logged_at: '2026-11-10T23:00:00.000Z' })
  assert.equal(late.energy, 5) // clamped to the check constraint
  await assert.rejects(engine.addMood('2026-11-10', { mood: null }), /Pick a mood/)
  let [daily] = await engine.listDailyLogs('2026-11-10', '2026-11-10')
  assert.equal(daily.mood, 5)
  assert.equal(daily.energy, 5)
  assert.deepEqual((await engine.listMoods('2026-11-10', '2026-11-10')).map((m) => m.mood), [4, 2, 5])
  await engine.deleteMood(late.id)
  ;[daily] = await engine.listDailyLogs('2026-11-10', '2026-11-10')
  assert.equal(daily.mood, 2)
  assert.equal(daily.energy, null)
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.mood_logs.length, 2)
  assert.equal(remote.tables.daily_logs[0].mood, 2)
  // Water and symptoms on the same day are untouched by mood check-ins.
  await engine.saveDailyLog('2026-11-10', { water_ml: 750, symptoms: ['nausea'] })
  await engine.addMood('2026-11-10', { mood: 3, logged_at: '2026-11-10T23:30:00.000Z' })
  ;[daily] = await engine.listDailyLogs('2026-11-10', '2026-11-10')
  assert.equal(daily.water_ml, 750)
  assert.deepEqual(daily.symptoms, ['nausea'])
  assert.equal(daily.mood, 3)
})

test("a day's one mood from before 0007 becomes its first check-in, with the daily row's id", async () => {
  const engine = createEngine({ persist: () => {} })
  const d = await engine.saveDailyLog('2026-11-01', { mood: 2, energy: 1 })
  await engine.addMood('2026-11-01', { mood: 4, logged_at: new Date(Date.parse(d.updated_at) + 60e3).toISOString() })
  const list = await engine.listMoods('2026-11-01', '2026-11-01')
  assert.deepEqual(list.map((m) => m.mood), [2, 4])
  assert.equal(list[0].id, d.id) // same id the migration's backfill uses, so it is never doubled
  // A day that already has check-ins is not backfilled again.
  await engine.addMood('2026-11-01', { mood: 3, logged_at: new Date(Date.parse(d.updated_at) + 120e3).toISOString() })
  assert.equal((await engine.listMoods('2026-11-01', '2026-11-01')).length, 3)
})

test('mood check-ins sync is skipped, not fatal, before the table exists', async () => {
  const remote = fakeRemote()
  const fetch = remote.fetch
  remote.fetch = async (table, opts) => {
    if (table === 'mood_logs') throw new RemoteError('relation "public.mood_logs" does not exist', { permanent: true, code: '42P01', status: 404 })
    return fetch(table, opts)
  }
  const { engine, sync } = setup({ remote })
  assert.equal(await sync.pull({ full: true }), true)
  await engine.addMood('2026-11-10', { mood: 4 })
  assert.equal((await engine.listMoods('2026-11-10', '2026-11-10')).length, 1)
})

test('importing a backup twice does not double weigh-ins or mood check-ins', async () => {
  const engine = createEngine({ persist: () => {} })
  const data = {
    weights: [
      { log_date: '2026-11-01', weight_kg: 100, weighed_at: '2026-11-01T11:00:00.000Z' },
      { log_date: '2026-11-01', weight_kg: 101, weighed_at: '2026-11-01T23:00:00.000Z' },
      { log_date: '2026-11-02', weight_kg: 5 }, // bad row: skipped, not fatal
    ],
    mood_logs: [{ log_date: '2026-11-01', mood: 4, logged_at: '2026-11-01T12:00:00.000Z' }],
  }
  await engine.importAll(data)
  await engine.importAll(data)
  assert.equal((await engine.listWeights()).length, 2)
  assert.equal((await engine.listMoods('2026-11-01', '2026-11-01')).length, 1)
  assert.equal((await engine.listDailyLogs('2026-11-01', '2026-11-01'))[0].mood, 4)
})

test('profile: saved offline, kept through a pull, then pushed without unknown columns', async () => {
  const remote = fakeRemote()
  remote.tables.profiles = [{ id: USER, display_name: 'Old', units: 'imperial' }]
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  remote.online = false
  await engine.saveProfile({ display_name: 'New', conditions: [] })
  remote.online = true
  remote.reject = (table, row) => ('conditions' in row ? new RemoteError("Could not find the 'conditions' column of 'profiles' in the schema cache", { permanent: true, code: 'PGRST204', status: 400 }) : null)
  await sync.pull()
  assert.equal((await engine.getProfile()).display_name, 'New')
  assert.equal(remote.tables.profiles[0].display_name, 'New')
  assert.equal(sync.status().pending, 0)
})

test('clearing the chat removes it on the server and keeps later messages', async () => {
  const remote = fakeRemote()
  remote.tables.coach_messages = [{ id: 'm1', role: 'user', content: 'hi', created_at: '2026-11-01T00:00:00Z' }]
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  remote.online = false
  await engine.clearCoachMessages()
  await engine.addCoachMessage({ role: 'user', content: 'fresh start' })
  remote.online = true
  await sync.pull()
  assert.deepEqual((await engine.listCoachMessages()).map((m) => m.content), ['fresh start'])
  assert.deepEqual(remote.tables.coach_messages.map((m) => m.content), ['fresh start'])
})

test('a missing optional table does not stop the rest from syncing', async () => {
  const remote = fakeRemote()
  remote.tables.food_entries = [{ id: 'e1', ...entry(), created_at: '2026-11-10T12:00:00Z' }]
  const fetch = remote.fetch
  remote.fetch = async (table, opts) => {
    if (table === 'coach_insights') throw new RemoteError("Could not find the table 'public.coach_insights' in the schema cache", { permanent: true, code: 'PGRST205', status: 404 })
    return fetch(table, opts)
  }
  const { engine, sync } = setup({ remote })
  assert.equal(await sync.pull({ full: true }), true)
  assert.equal((await engine.listEntries('2026-11-10', '2026-11-10')).length, 1)
})

test('when storage is short, old days leave the device but unsent rows stay', async () => {
  const { engine, sync, remote } = setup()
  remote.online = false
  await engine.addEntries([entry({ log_date: '2020-01-01', name: 'Old, unsent' })])
  engine.db.entries.push({ id: 'old-synced', ...entry({ log_date: '2020-01-02' }), created_at: '2020-01-02T00:00:00Z' })
  await engine.addEntries([entry({ name: 'Recent' })])
  sync.prune()
  assert.deepEqual(engine.db.entries.map((r) => r.name).sort(), ['Old, unsent', 'Recent'])
  assert.ok(sync.floor)
})

test('the full dose history comes back newest first, however long it is, even past what the device keeps', async () => {
  const remote = fakeRemote()
  const day = (i) => new Date(Date.UTC(2020, 0, 1 + i * 7)).toISOString()
  remote.tables.medication_doses = Array.from({ length: 45 }, (_, i) => ({ id: `d${i}`, user_id: USER, log_date: day(i).slice(0, 10), taken_at: day(i), dose: 1, unit: 'mg', route: 'injection' }))
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  const all = ['1900-01-01', '9999-12-31'] // what the Progress list asks for
  const rows = await engine.listDoses(...all)
  assert.equal(rows.length, 45)
  assert.equal(rows[0].id, 'd44')
  assert.equal(rows[44].id, 'd0')
  // Storage ran short: the old ones left the device, and asking for everything brings them back.
  sync.prune()
  assert.equal((await engine.listDoses(...all)).length, 0)
  await sync.fetchRange('doses', ...all)
  assert.equal((await engine.listDoses(...all)).length, 45)
})

test('engine: one implementation behaves like the old local store', async () => {
  const engine = createEngine({ persist: () => {} })
  const food = await engine.saveFood({ name: 'Box lunch', calories: 800 })
  const [e] = await engine.addEntries([entry({ food_id: food.id }), entry({ food_id: 'builtin:patty', meal: 'nope', servings: 0 })])
  assert.equal(e.food_id, food.id)
  const all = await engine.listEntries('2026-11-10', '2026-11-10')
  assert.equal(all[1].food_id, null)
  assert.equal(all[1].meal, 'snack')
  assert.ok(all[1].servings > 0)
  await engine.deleteFood(food.id)
  assert.equal((await engine.listEntries('2026-11-10', '2026-11-10'))[0].food_id, null)
  await engine.addWeight({ log_date: '2026-11-09', weight_kg: 100 })
  const w = await engine.addWeight({ log_date: '2026-11-10', weight_kg: 99 })
  // Two on one day is fine now.
  await engine.updateWeight(w.id, { log_date: '2026-11-09', weight_kg: 99 })
  assert.equal((await engine.listWeights()).filter((x) => x.log_date === '2026-11-09').length, 2)
  await assert.rejects(engine.addWeight({ log_date: '2026-11-10', weight_kg: 5 }), /realistic/)
  assert.match(newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('workouts and food are cleaned to the table check constraints, so sync never drops them', async () => {
  const eng = createEngine({ persist: () => {} })
  const t = await eng.addWorkout({
    log_date: '2026-11-01', kind: 'treadmill', duration_min: 900, speed_kmh: 40, incline_pct: 60, distance_km: 250,
  })
  assert.equal(t.duration_min, 600)
  assert.equal(t.speed_kmh, 25)
  assert.equal(t.incline_pct, 40)
  assert.equal(t.distance_km, 100)
  const slow = await eng.addWorkout({ log_date: '2026-11-01', kind: 'treadmill', duration_min: -5, speed_kmh: 0, incline_pct: -9 })
  assert.equal(slow.duration_min, 1) // negative falls back to the default, never <= 0
  assert.equal(slow.speed_kmh, null)
  assert.equal(slow.incline_pct, -5)
  const home = await eng.addWorkout({ log_date: '2026-11-01', kind: 'home', duration_min: 0.04, activity: 'yoga', intensity: 'extreme' })
  assert.equal(home.duration_min, 0.1)
  assert.equal(home.activity, 'bodyweight')
  assert.equal(home.intensity, 'moderate')
  const [e] = await eng.addEntries([{ log_date: '2026-11-01', meal: 'lunch', name: 'Typo', calories: 12345678, protein_g: 1e6 }])
  assert.equal(e.calories, 999999.9)
  assert.equal(e.protein_g, 99999.9)
})

test('Apple Fitness imports keep their own ids, so a second import adds nothing', async () => {
  const { engine, sync, remote } = setup()
  const w = { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', log_date: '2026-11-02', started_at: '2026-11-02 07:05:12 -0500', kind: 'other', name: 'Outdoor cycle', duration_min: 41.5, distance_km: 14.2, activity: 'hiit', calories_burned: 312, calories_source: 'device', source: 'apple' }
  assert.deepEqual(await engine.importWorkouts([w]), { added: 1, skipped: 0 })
  assert.deepEqual(await engine.importWorkouts([w]), { added: 0, skipped: 1 })
  const [row] = await engine.listWorkouts('2026-11-02', '2026-11-02')
  assert.equal(row.id, w.id)
  assert.equal(row.kind, 'other')
  assert.equal(row.distance_km, 14.2)
  assert.equal(row.calories_source, 'device')
  assert.equal(row.source, 'apple')
  assert.equal(row.created_at, '2026-11-02T12:05:12.000Z')
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.workouts[0].id, w.id)
  assert.equal(remote.tables.workouts[0].kind, 'other')
})

test('before migration 0006, an imported workout syncs as an at-home one instead of being dropped', async () => {
  const remote = fakeRemote()
  remote.reject = (table, row) =>
    table === 'workouts' && (row.kind === 'other' || row.calories_source === 'device')
      ? new RemoteError('new row violates check constraint "workouts_kind_check"', { permanent: true, code: '23514' })
      : null
  const { engine, sync } = setup({ remote })
  await engine.importWorkouts([{ id: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001', log_date: '2026-11-02', kind: 'other', name: 'Swim', duration_min: 30, distance_km: 1, activity: 'hiit', calories_burned: 250, calories_source: 'device', source: 'apple' }])
  assert.equal(await sync.flush(), true)
  const [r] = remote.tables.workouts
  assert.equal(r.kind, 'home')
  assert.equal(r.activity, 'hiit')
  assert.equal(r.distance_km, null)
  assert.equal(r.calories_source, 'manual')
  assert.equal(r.calories_burned, 250)
})

test('unknown workout kinds and calorie sources are cleaned to what the table allows', async () => {
  const eng = createEngine({ persist: () => {} })
  const w = await eng.addWorkout({ log_date: '2026-11-01', kind: 'zumba', calories_source: 'guess', distance_km: 3 })
  assert.equal(w.kind, 'home')
  assert.equal(w.calories_source, 'estimate')
  assert.equal(w.distance_km, null)
  assert.equal(w.source, null)
})

test('repeating a workout copies it to the new day as your own entry, and syncs', async () => {
  const { engine, sync, remote } = setup()
  await engine.importWorkouts([{ id: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000009', log_date: '2026-11-02', kind: 'other', name: 'Outdoor cycle', duration_min: 45, distance_km: 14, activity: 'hiit', intensity: 'hard', calories_burned: 410, calories_source: 'device', source: 'apple' }])
  const r = await engine.repeatWorkout('aaaaaaaa-bbbb-4ccc-8ddd-000000000009', '2026-11-05')
  assert.notEqual(r.id, 'aaaaaaaa-bbbb-4ccc-8ddd-000000000009')
  assert.equal(r.log_date, '2026-11-05')
  assert.equal(r.name, 'Outdoor cycle')
  assert.equal(r.duration_min, 45)
  assert.equal(r.intensity, 'hard')
  assert.equal(r.calories_burned, 410)
  assert.equal(r.calories_source, 'manual') // not from the watch any more
  assert.equal(r.source, null)
  assert.equal((await engine.listWorkouts('2026-11-01', '2026-11-30')).length, 2)
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.workouts.length, 2)
  await assert.rejects(engine.repeatWorkout('nope', '2026-11-05'), /not found|Workout/i)
})

test('an old mood never outranks a new check-in, even when water moved the daily row later', async () => {
  let clock = '2026-11-11T22:00:00.000Z'
  const engine = createEngine({ persist: () => {}, now: () => clock })
  await engine.saveDailyLog('2026-11-11', { mood: 2 }) // updated_at 22:00 (e.g. a late water tap)
  clock = '2026-11-12T15:00:00.000Z'
  await engine.addMood('2026-11-11', { mood: 5, logged_at: '2026-11-11T17:00:00.000Z' }) // midday Jamaica
  assert.equal((await engine.listDailyLogs('2026-11-11', '2026-11-11'))[0].mood, 5)
  assert.deepEqual((await engine.listMoods('2026-11-11', '2026-11-11')).map((m) => m.mood), [2, 5])
})

test('moving a weigh-in to another day without a time drops the old time', async () => {
  const engine = createEngine({ persist: () => {} })
  const w = await engine.addWeight({ log_date: '2026-11-10', weight_kg: 100, weighed_at: '2026-11-10T12:00:00Z' })
  assert.equal((await engine.updateWeight(w.id, { log_date: '2026-11-10', weight_kg: 99 })).weighed_at, '2026-11-10T12:00:00.000Z')
  assert.equal((await engine.updateWeight(w.id, { log_date: '2026-11-11', weight_kg: 99 })).weighed_at, null)
})

test('restoring a backup matches weigh-in times however the server wrote them', async () => {
  const engine = createEngine({
    persist: () => {},
    initial: { weights: [{ id: 'w1', log_date: '2026-11-01', weight_kg: 100, weighed_at: '2026-11-01T11:00:00+00:00' }] },
  })
  await engine.importAll({ weights: [{ log_date: '2026-11-01', weight_kg: 100, weighed_at: '2026-11-01T11:00:00.000Z' }] })
  assert.equal((await engine.listWeights()).length, 1)
})

test('restoring a backup twice adds food, workouts and doses once, keeping their times and food links', async () => {
  const src = createEngine({ persist: () => {} })
  const food = await src.saveFood({ name: 'Ackee and saltfish', calories: 320 })
  await src.addEntries([
    { log_date: '2026-11-01', name: 'Ackee and saltfish', calories: 320, food_id: food.id },
    { log_date: '2026-11-01', name: 'Fried dumpling', calories: 180 },
  ])
  await src.addWorkout({ log_date: '2026-11-01', kind: 'home', duration_min: 20 })
  await src.addDose({ log_date: '2026-11-01', dose: 2.5, taken_at: '2026-11-01T12:00:00.000Z' })
  const data = JSON.parse(JSON.stringify(await src.exportAll()))

  // Onto a fresh device, twice.
  const { engine, sync, remote } = setup()
  await engine.importAll(data)
  await engine.importAll(data)
  const entries = await engine.listEntries('2026-11-01', '2026-11-01')
  assert.deepEqual(entries.map((e) => e.name), ['Ackee and saltfish', 'Fried dumpling'])
  assert.deepEqual(entries.map((e) => e.created_at), data.entries.map((e) => e.created_at))
  const foods = await engine.listFoods()
  assert.equal(foods.length, 1)
  assert.equal(entries[0].food_id, foods[0].id)
  assert.equal((await engine.listWorkouts('2026-11-01', '2026-11-01')).length, 1)
  assert.equal((await engine.listDoses('2026-11-01', '2026-11-01')).length, 1)
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.food_entries.length, 2)

  // Back onto the device it came from: nothing new.
  await src.importAll(data)
  assert.equal((await src.listEntries('2026-11-01', '2026-11-01')).length, 2)
  assert.equal((await src.listFoods()).length, 1)
})

test('undoing a delete puts the entry back in its place, as the same row on the server', async () => {
  const { engine, sync, remote } = setup()
  const rows = await engine.addEntries([entry({ name: 'Porridge' }), entry({ name: 'Patty' }), entry({ name: 'Tea' })])
  await sync.flush()
  const patty = (await engine.listEntries('2026-11-10', '2026-11-10'))[1]
  await engine.deleteEntry(patty.id)
  const [back] = await engine.restoreEntries([patty])
  assert.equal(back.id, patty.id)
  assert.deepEqual((await engine.listEntries('2026-11-10', '2026-11-10')).map((e) => e.name), ['Porridge', 'Patty', 'Tea'])
  // Restoring twice, or something that's still here, adds nothing.
  assert.equal((await engine.restoreEntries([patty, rows[0]])).length, 0)
  assert.equal(await sync.flush(), true)
  assert.deepEqual(remote.tables.food_entries.map((e) => e.id).sort(), rows.map((e) => e.id).sort())
})

test('undoing a workout delete keeps its id, time and Apple source', async () => {
  const { engine, sync, remote } = setup()
  await engine.importWorkouts([{ id: 'apple-1', log_date: '2026-11-10', kind: 'other', activity: 'bodyweight', name: 'Cycling', duration_min: 40, calories_burned: 300, calories_source: 'device', source: 'apple', started_at: '2026-11-10 07:05:12 -0500' }])
  const [w] = await engine.listWorkouts('2026-11-10', '2026-11-10')
  await engine.deleteWorkout(w.id)
  const back = await engine.restoreWorkout(w)
  assert.equal(back.id, 'apple-1')
  assert.equal(back.source, 'apple')
  assert.equal(back.created_at, w.created_at)
  assert.equal((await engine.importWorkouts([{ ...w, started_at: null }])).added, 0) // a later import still knows it
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.workouts.length, 1)
})

test('restoring a backup skips check-ins without a date and saves once', async () => {
  let saves = 0
  const engine = createEngine({ persist: () => saves++ })
  await engine.importAll({
    app: 'loseitandloveit',
    daily_logs: [
      { log_date: '2026-11-01', water_ml: 1500 },
      { log_date: '2026-11-02', water_ml: 2000 },
      { water_ml: 999 }, // no date: an old or edited backup
      null,
    ],
  })
  const logs = await engine.listDailyLogs('2026-01-01', '2026-12-31')
  assert.deepEqual(logs.map((l) => l.water_ml), [1500, 2000])
  assert.equal(saves, 1)
  await assert.rejects(engine.saveDailyLog('', { water_ml: 250 }), /date/)
})

test('sleep and steps from Apple Health: saved per day without touching water or mood, and re-importing changes nothing', async () => {
  let saves = 0
  const engine = createEngine({ persist: () => saves++ })
  await engine.saveDailyLog('2026-11-10', { water_ml: 1500 })
  await engine.addMood('2026-11-10', { mood: 4 })
  saves = 0
  const days = [
    { log_date: '2026-11-10', sleep_min: 412, steps: 8123 },
    { log_date: '2026-11-11', steps: 4021 },
    { log_date: 'bad', steps: 10 },
    { log_date: '2026-11-12', sleep_min: 9999 }, // clamped to a day
  ]
  assert.equal(await engine.saveDailyHealth(days), 3)
  assert.equal(saves, 1)
  const logs = await engine.listDailyLogs('2026-11-10', '2026-11-12')
  assert.deepEqual(logs.map((l) => [l.log_date, l.water_ml, l.mood, l.sleep_min ?? null, l.steps ?? null]), [
    ['2026-11-10', 1500, 4, 412, 8123],
    ['2026-11-11', 0, null, null, 4021],
    ['2026-11-12', 0, null, 1440, null],
  ])
  assert.equal(await engine.saveDailyHealth(days), 0)
})

test('before 0009, sleep and steps stay on the device through a pull instead of being wiped', async () => {
  const remote = fakeRemote()
  // A database without the new columns quietly ignores them, as PostgREST's error repair does.
  const { engine, sync } = setup({ remote })
  await engine.saveDailyHealth([{ log_date: '2026-11-10', sleep_min: 400, steps: 9000 }])
  await sync.flush()
  for (const row of remote.tables.daily_logs) {
    delete row.sleep_min
    delete row.steps
  }
  await sync.pull({ full: true })
  const [log] = await engine.listDailyLogs('2026-11-10', '2026-11-10')
  assert.equal(log.sleep_min, 400)
  assert.equal(log.steps, 9000)
  // Once the server has the column, its value wins.
  remote.tables.daily_logs[0].steps = 9100
  await sync.pull({ full: true })
  assert.equal((await engine.listDailyLogs('2026-11-10', '2026-11-10'))[0].steps, 9100)
})

test('missed searches and AI corrections: logged, a repeat search kept once, synced quietly', async () => {
  const { engine, sync, remote, events } = setup()
  await engine.logFoodFeedback({ kind: 'search_miss', query: 'Stew peas ' })
  await engine.logFoodFeedback({ kind: 'search_miss', query: 'stew  peas', picked: 'Pea soup (USDA)' })
  await engine.logFoodFeedback({ kind: 'ai_correction', name: 'Cookshop box', serving: '1 box', est_kcal: 700, kcal: 950, protein_g: '40', carbs_g: 'x' })
  const list = await engine.listFoodFeedback()
  assert.equal(list.length, 2)
  const miss = list.find((f) => f.kind === 'search_miss')
  assert.equal(miss.query, 'Stew peas')
  assert.equal(miss.picked, 'Pea soup (USDA)')
  const fix = list.find((f) => f.kind === 'ai_correction')
  assert.deepEqual([fix.est_kcal, fix.kcal, fix.protein_g, fix.carbs_g], [700, 950, 40, null])
  await assert.rejects(engine.logFoodFeedback({ kind: 'nope' }))
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.food_feedback.length, 2)

  // Before 0009 the table is missing: the rows stay on the phone, with no error for the user.
  remote.reject = (table) => (table === 'food_feedback' ? new RemoteError('relation "public.food_feedback" does not exist', { permanent: true, code: '42P01' }) : null)
  await engine.logFoodFeedback({ kind: 'search_miss', query: 'gizzada' })
  assert.equal(await sync.flush(), true)
  assert.equal(events.filter((e) => e.type === 'error').length, 0)
  assert.equal((await engine.listFoodFeedback()).length, 3)
})

// ---------------------------------------------------------------- workout buddy (0010)

const PLAN = {
  starts_on: '2026-11-30',
  weeks: 4,
  days_per_week: 3,
  title: 'Full body, 3 days',
  source: 'rules',
  sessions: [
    { key: 'A', name: 'Session A', items: [{ ex: 'goblet_squat', sets: 3, reps: [8, 12], rest: 75 }, { ex: 'plank', sets: 2, secs: 30, rest: 45 }] },
    { key: 'B', name: 'Session B', items: [{ ex: 'db_rdl', sets: 3, reps: [12, 8], rest: 75 }] },
  ],
}

test('guided workouts keep their timed sets and session details, cleaned to the table constraints', async () => {
  const eng = createEngine({ persist: () => {} })
  const w = await eng.addWorkout({
    log_date: '2026-11-29', kind: 'home', name: 'Session A', duration_min: 31, activity: 'weights', calories_burned: 180,
    started_at: '2026-11-29T11:00:00.000Z', ended_at: '2026-11-29T11:31:00.000Z', active_min: 9.44, rpe: 14,
    plan_id: 'not-a-uuid', session_key: 'ABCDEFGHIJ',
    exercises: [
      { ex: 'goblet_squat', name: 'Goblet squat', sets: 2, reps: '10–12', log: [{ reps: 12, kg: 12.345, sec: 41.26, rest: 75 }, { skip: true }] },
      { ex: 'Bad Id!', name: 'Plank', sets: 1, reps: '30s', log: [{ reps: null, kg: -2, sec: 99999, rest: -5 }] },
    ],
  })
  assert.equal(w.started_at, '2026-11-29T11:00:00.000Z')
  assert.equal(w.active_min, 9.4)
  assert.equal(w.rpe, 10)
  assert.equal(w.plan_id, null)
  assert.equal(w.session_key, 'ABCDEFGH')
  assert.deepEqual(w.exercises[0].log, [{ reps: 12, kg: 12.35, sec: 41.3, rest: 75 }, { skip: true }])
  assert.equal(w.exercises[1].ex, undefined)
  assert.deepEqual(w.exercises[1].log, [{ reps: null, kg: null, sec: 3600, rest: 0 }])
  // A repeat on another day is a copy of the work, not of that session's clock or plan.
  const copy = await eng.repeatWorkout(w.id, '2026-11-30')
  assert.equal(copy.started_at, null)
  assert.equal(copy.session_key, null)
  assert.equal(copy.exercises[0].log.length, 2)
})

test('Apple imports keep when they started', async () => {
  const eng = createEngine({ persist: () => {} })
  await eng.importWorkouts([{ id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1', log_date: '2026-11-02', started_at: '2026-11-02 07:05:12 -0500', kind: 'other', name: 'Walk', duration_min: 20 }])
  const [row] = await eng.listWorkouts('2026-11-02', '2026-11-02')
  assert.equal(row.started_at, '2026-11-02T12:05:12.000Z')
})

test('before 0010, guided workouts still sync without the new columns, which stay on the device', async () => {
  const remote = fakeRemote()
  const NEW = ['started_at', 'ended_at', 'active_min', 'rpe', 'plan_id', 'session_key']
  remote.reject = (table, row) => {
    const col = table === 'workouts' && NEW.find((c) => c in row)
    return col ? new RemoteError(`Could not find the '${col}' column of 'workouts' in the schema cache`, { permanent: true, code: 'PGRST204', status: 400 }) : null
  }
  const { engine, sync } = setup({ remote })
  const w = await engine.addWorkout({ log_date: '2026-11-29', kind: 'home', name: 'Session A', duration_min: 30, rpe: 7, active_min: 12, started_at: '2026-11-29T11:00:00Z' })
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.workouts.length, 1)
  for (const c of NEW) assert.equal(c in remote.tables.workouts[0], false)
  await sync.pull({ full: true })
  const [row] = await engine.listWorkouts('2026-11-29', '2026-11-29')
  assert.equal(row.id, w.id)
  assert.equal(row.rpe, 7)
  assert.equal(row.active_min, 12)
})

test('training plans: one active at a time, cleaned, and synced to training_plans', async () => {
  const { engine, sync, remote } = setup()
  const a = await engine.savePlan(PLAN)
  assert.equal(a.status, 'active')
  assert.deepEqual(a.sessions[1].items[0].reps, [8, 12]) // put in order
  assert.equal(a.sessions[0].items[1].reps, null) // timed
  const b = await engine.savePlan({ ...PLAN, title: 'Next block', starts_on: '2026-12-28' })
  assert.equal((await engine.activePlan()).id, b.id)
  assert.equal((await engine.listPlans()).find((x) => x.id === a.id).status, 'ended')
  const reviewed = await engine.updatePlan(b.id, { review: 'Added a set to squats.', reviewed_at: '2026-12-31T10:00:00Z' })
  assert.equal(reviewed.review, 'Added a set to squats.')
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.training_plans.length, 2)
  assert.equal(remote.tables.training_plans.find((x) => x.id === b.id).user_id, USER)
  await engine.endPlan(b.id)
  assert.equal(await engine.activePlan(), null)
  await assert.rejects(engine.savePlan({ ...PLAN, starts_on: 'soon' }), /start date/)
  await assert.rejects(engine.savePlan({ ...PLAN, sessions: [{ key: 'A', items: [{ ex: 'Not valid!' }] }] }), /at least one session/)
})

test('before 0010, plans stay on the device and the sync names the migration', async () => {
  const remote = fakeRemote()
  remote.reject = (table) => (table === 'training_plans' ? new RemoteError('relation "public.training_plans" does not exist', { permanent: true, code: '42P01' }) : null)
  const origFetch = remote.fetch
  remote.fetch = async (table, opts) => {
    if (table === 'training_plans') throw new RemoteError('relation "public.training_plans" does not exist', { permanent: true, code: '42P01' })
    return origFetch(table, opts)
  }
  const { engine, sync, events } = setup({ remote })
  await engine.savePlan(PLAN)
  await sync.flush()
  assert.ok(events.some((e) => e.type === 'error' && /0010_workout_buddy/.test(e.message)))
  // A pull doesn't fail because the table is missing.
  assert.equal(await sync.pull({ full: true }), true)
})

test('the buddy setup answers are cleaned, and kept on the device before 0010', async () => {
  const remote = fakeRemote()
  remote.tables.profiles = [{ id: USER, display_name: 'R', units: 'imperial' }]
  remote.reject = (table, row) => ('training_prefs' in row ? new RemoteError("Could not find the 'training_prefs' column of 'profiles' in the schema cache", { permanent: true, code: 'PGRST204', status: 400 }) : null)
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  const p = await engine.saveProfile({
    training_prefs: { kit: ['dumbbells', 'laser', 'dumbbells'], days: 9, minutes: 5, goal: 'win', level: 'some', quiet: 1, limits: ['knees', 'elbows'], db_max_kg: 22.3, screen: { at: '2026-11-29T10:00:00Z', flags: ['bp', 'nope'] } },
  })
  assert.deepEqual(p.training_prefs, {
    v: 1, kit: ['dumbbells'], days: 6, minutes: 10, goal: 'lose_fat', level: 'some', quiet: true, limits: ['knees'], db_max_kg: 22.5, notes: null,
    screen: { at: '2026-11-29T10:00:00.000Z', flags: ['bp'] },
  })
  await sync.flush()
  await sync.pull({ full: true })
  assert.deepEqual((await engine.getProfile()).training_prefs.kit, ['dumbbells'])
  assert.equal(remote.tables.profiles[0].training_prefs, undefined)
  assert.equal((await engine.saveProfile({ training_prefs: null })).training_prefs, null)
})

test('the engine’s kit keys match the exercise library', async () => {
  const { KIT } = await import('../src/data/exercises.js')
  const { TRAINING_KIT } = await import('../src/lib/engine.js')
  assert.deepEqual([...TRAINING_KIT].sort(), Object.keys(KIT).sort())
})

test('backups bring plans back once, with only one active', async () => {
  const a = createEngine({ persist: () => {} })
  await a.savePlan(PLAN)
  const backup = await a.exportAll()
  const b = createEngine({ persist: () => {} })
  await b.savePlan({ ...PLAN, title: 'Mine' })
  await b.importAll(backup)
  await b.importAll(backup)
  const plans = await b.listPlans()
  assert.equal(plans.length, 2)
  assert.equal(plans.filter((x) => x.status === 'active').length, 1)
  assert.equal((await b.activePlan()).title, 'Mine')
})

test('water is added to what the day holds now, so two places logging at once both count', async () => {
  const engine = createEngine({ persist() {} })
  assert.equal((await engine.addWater('2026-11-10', 250)).water_ml, 250) // first of the day makes the row
  await engine.saveDailyLog('2026-11-10', { water_ml: 1250, symptoms: ['nausea'] }) // a sync, or another screen
  await engine.addWater('2026-11-10', 500)
  const [day] = await engine.listDailyLogs('2026-11-10', '2026-11-10')
  assert.equal(day.water_ml, 1750)
  assert.deepEqual(day.symptoms, ['nausea'])
  assert.equal((await engine.addWater('2026-11-10', -5000)).water_ml, 0) // never below nothing
  assert.equal((await engine.addWater('2026-11-10', 99999)).water_ml, 15000) // the table's limit
  await assert.rejects(engine.addWater('', 250), /date/)
})

test('water added offline reaches the account once, as the day total', async () => {
  const remote = fakeRemote()
  const { engine, sync } = setup({ remote })
  await sync.pull({ full: true })
  remote.online = false
  await engine.addWater('2026-11-10', 250)
  await engine.addWater('2026-11-10', 500)
  remote.online = true
  assert.equal(await sync.flush(), true)
  assert.equal(remote.tables.daily_logs.length, 1)
  assert.equal(remote.tables.daily_logs[0].water_ml, 750)
})
