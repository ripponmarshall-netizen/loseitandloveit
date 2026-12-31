// The Edge Function's coach, run for real in Node with stand-ins for Deno,
// Claude and Supabase. The point: a look-up reads as the signed-in user, only
// reads, and sends Claude no more than it asked for. Everyone here is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const world = (globalThis.__world = { clients: [], queries: [], requests: [], turns: [] })
const ROWS = {
  food_entries: [
    { user_id: 'ann', log_date: '2026-09-01', meal: 'lunch', name: 'Ann stew', servings: 1, calories: 700, protein_g: 30, carbs_g: 60, fat_g: 20 },
    { user_id: 'bob', log_date: '2026-09-01', meal: 'lunch', name: 'Bob pie', servings: 1, calories: 900, protein_g: 20, carbs_g: 90, fat_g: 50 },
  ],
}
world.rows = ROWS

const STUBS = {
  '@anthropic-ai/sdk': `
    export default class Anthropic {
      static RateLimitError = class extends Error {}; static AuthenticationError = class extends Error {}; static PermissionDeniedError = class extends Error {}
      static BadRequestError = class extends Error {}; static APIError = class extends Error {}
      beta = { messages: { stream: (req) => {
        const w = globalThis.__world
        w.requests.push(structuredClone(req))
        const final = w.turns.shift()
        return { async *[Symbol.asyncIterator]() { for (const b of final.content) if (b.type === 'text') yield { type: 'content_block_delta', delta: { type: 'text_delta', text: b.text } } }, finalMessage: async () => ({ usage: {}, model: 'stub', ...final }) }
      } } }
    }`,
  // Tables behave as with Row Level Security: a client sees the rows of whoever's token it carries.
  '@supabase/supabase-js': `
    const users = { 'token-ann': { id: 'ann', email: 'ann@example.com' }, 'token-bob': { id: 'bob', email: 'bob@example.com' } }
    export function createClient(url, key, opts = {}) {
      const w = globalThis.__world
      const token = (opts.global?.headers?.Authorization || '').replace('Bearer ', '')
      const client = { key, token }
      w.clients.push(client)
      const from = (table) => {
        const q = { table, token, key, filters: {} }
        w.queries.push(q)
        let rows = (w.rows[table] || []).filter((r) => r.user_id === users[token]?.id)
        const total = () => rows.length
        const chain = {
          select() { q.select = true; return chain },
          eq(c, v) { q.filters[c] = v; rows = rows.filter((r) => r[c] === v); return chain },
          gte(c, v) { rows = rows.filter((r) => r[c] >= v); return chain },
          lte(c, v) { rows = rows.filter((r) => r[c] <= v); return chain },
          order() { return chain }, range() { return chain }, limit() { return chain }, abortSignal() { return chain },
          then(ok) { ok(w.broken ? { data: null, error: { message: 'down' } } : { data: rows, error: null, count: total() }) },
        }
        return new Proxy(chain, { get(t, k) { if (['insert', 'update', 'upsert', 'delete'].includes(k)) throw new Error('write: ' + k); return t[k] } })
      }
      return { from, auth: { getUser: async (t) => ({ data: { user: users[t] || null }, error: null }) }, rpc: async () => ({ data: 1, error: null }) }
    }`,
}
registerHooks({
  resolve(spec, ctx, next) {
    const name = Object.keys(STUBS).find((n) => spec.startsWith(`npm:${n}@`))
    return name ? { url: `data:text/javascript,${encodeURIComponent(STUBS[name])}`, shortCircuit: true } : next(spec, ctx)
  },
})

const ENV = { ANTHROPIC_API_KEY: 'sk-ant-api-made-up', ALLOWED_EMAILS: 'ann@example.com,bob@example.com', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key', SUPABASE_ANON_KEY: 'anon-key' }
let handler
globalThis.Deno = { env: { get: (k) => ENV[k], toObject: () => ENV }, serve: (fn) => (handler = fn) }
const quiet = console.log
console.log = () => {}
await import('../supabase/functions/ai/index.ts')
console.log = quiet

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(new Date())
const call = (id, input, name = 'look_up_history') => ({ type: 'tool_use', id, name, input })
async function ask(token, turns, context = { today }) {
  Object.assign(world, { queries: [], requests: [], turns })
  const res = await handler(new Request('https://example.test/ai', { method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: 'public-key' }, body: JSON.stringify({ action: 'coach', message: 'What did I eat in September?', history: [], context }) }))
  const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l))
  const last = world.requests.at(-1)?.messages.at(-1)
  return { res, events, results: Array.isArray(last?.content) ? last.content.filter((b) => b.type === 'tool_result') : [] }
}
const done = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here you go.' }] }

test('a look-up returns the signed-in person’s logs and nobody else’s, whatever the model sends', async () => {
  for (const [token, mine, theirs] of [['token-ann', 'Ann stew', 'Bob pie'], ['token-bob', 'Bob pie', 'Ann stew']]) {
    const { events, results } = await ask(token, [{ stop_reason: 'tool_use', content: [call('t1', { topic: 'food', from: '2026-09-01', to: '2026-09-01', user_id: 'ann', search: '' })] }, done])
    assert.match(results[0].content, new RegExp(mine))
    assert.ok(!JSON.stringify(world.requests).includes(theirs))
    assert.ok(events.some((e) => e.t === 'status' && e.v === 'Checking your food log'))
    assert.equal(events.at(-1).t, 'done')
    // Read with the person's own sign-in and the public key, never the service key.
    assert.ok(world.queries.length > 0)
    for (const q of world.queries) assert.deepEqual([q.token, q.key, q.select, q.filters.user_id], [token, 'public-key', true, token.slice(6)])
  }
})

test('nothing from the log is read or sent until it is asked for', async () => {
  await ask('token-ann', [done])
  assert.equal(world.queries.length, 0)
  assert.ok(!JSON.stringify(world.requests).includes('Ann stew'))
  assert.deepEqual(world.requests[0].tools.map((t) => t.name), ['search_food_databases', 'look_up_history'])
})

test('several look-ups come back in one message, in order, and bad or failed ones say so', async () => {
  const quietError = console.error
  console.error = () => {}
  try {
    const { results } = await ask('token-ann', [{ stop_reason: 'tool_use', content: [call('a', { topic: 'food' }), call('b', { topic: 'nope' }), call('c', {}, 'delete_everything')] }, done])
    assert.deepEqual(results.map((r) => [r.tool_use_id, !!r.is_error]), [['a', false], ['b', true], ['c', true]])
    world.broken = true
    const down = await ask('token-ann', [{ stop_reason: 'tool_use', content: [call('a', { topic: 'food' })] }, done])
    assert.equal(down.results[0].is_error, true)
    assert.match(down.results[0].content, /couldn't be read just now/)
  } finally {
    world.broken = false
    console.error = quietError
  }
})

test('look-ups stop after a few rounds', async () => {
  const again = () => ({ stop_reason: 'tool_use', content: [call('x', { topic: 'overview' })] })
  await ask('token-ann', [again(), again(), again(), again(), again(), done])
  assert.equal(world.requests.length, 6)
  assert.deepEqual(world.requests.at(-1).tool_choice, { type: 'none' })
  assert.equal(world.requests.at(-2).tool_choice, undefined)
})

test('without a sign-in nothing runs', async () => {
  const { res } = await ask('token-nobody', [done])
  assert.equal(res.status, 401)
  assert.equal(world.requests.length, 0)
})
