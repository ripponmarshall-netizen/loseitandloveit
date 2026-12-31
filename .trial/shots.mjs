import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const pw = createRequire(process.cwd() + '/package.json')('playwright')
const engine = process.argv[2]
mkdirSync('shots', { recursive: true })
const browser = await pw[engine].launch()
const problems = []
const note = (...a) => { console.log('NOTE', ...a); }
const fail = (...a) => { problems.push(a.join(' ')); console.log('FAIL', ...a) }

async function open({ build = 'after', w = 402, h = 874, look = 'blossom', theme = 'light', q = '', scale = 2, motion = 'reduce' }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: true, reducedMotion: motion, timezoneId: 'America/Jamaica', locale: 'en-GB' })
  await ctx.addInitScript(([l, t]) => localStorage.setItem('lili:prefs', JSON.stringify({ look: l, theme: t })), [look, theme])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fail(build, look, w, 'page error', e.message))
  page.on('console', (m) => m.type() === 'error' && note(build, 'console', m.text().slice(0, 200)))
  page.on('request', (r) => !/^(http:\/\/127|data:|blob:)/.test(r.url()) && note(build, 'request out', r.url().slice(0, 120)))
  await page.goto(`http://127.0.0.1:4173/${build}/index.html${q}`)
  await page.waitForSelector('.tab-bar', { timeout: 15000 })
  // The home indicator's room on an iPhone 17
  await page.addStyleTag({ content: look === 'classic' ? ':root{--tab-safe:28px !important}' : ':root{--tab-safe:26px !important}' })
  await page.waitForTimeout(500)
  return { ctx, page }
}
const shot = (page, name) => page.screenshot({ path: `shots/${engine}-${name}.jpg`, type: 'jpeg', quality: 78 })
const tab = async (page, l) => { await page.locator(`.tab-bar button[aria-label^="${l}"]`).click(); await page.waitForTimeout(450) }
const overflow = async (page, where) => {
  const o = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const out = [...document.querySelectorAll('.page:not([hidden]) *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > vw + 1 && !e.closest('.chips,svg,.decor') }).slice(0, 3).map((e) => e.className)
    const cut = [...document.querySelectorAll('.page:not([hidden]) :is(.dock-value,.dock-label,.goal-val,.week-title,.chart-value), .page:not([hidden]) h1')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth).map((e) => `${e.className || 'h1'}:${e.textContent}`)
    return { wide: document.documentElement.scrollWidth - vw, out, cut }
  })
  if (o.wide > 0 || o.out.length) fail(where, 'sideways overflow', JSON.stringify(o))
  if (o.cut.length) note(where, 'cut short', JSON.stringify(o.cut))
}

const all = async (opt, tag) => {
  const { ctx, page } = await open(opt)
  await shot(page, `${tag}-1today`); await overflow(page, `${tag} today`)
  const dock = page.locator('.page .log-dock'); await dock.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 70)); await page.waitForTimeout(250)
  await shot(page, `${tag}-2tiles`)
  await tab(page, 'Progress'); await page.waitForTimeout(900); await shot(page, `${tag}-3progress`); await overflow(page, `${tag} progress`)
  for (const [name, n] of [['Food', 4], ['Habits', 5]]) {
    await page.locator('.progress-tabs').getByText(name, { exact: true }).click(); await page.waitForTimeout(500)
    if (name === 'Habits') await page.getByText('Your week’s rhythm').evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 90))
    else await page.locator('#trend-macros').evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 70))
    await page.waitForTimeout(300); await shot(page, `${tag}-${n}${name.toLowerCase()}`); await overflow(page, `${tag} ${name}`)
  }
  await page.evaluate(() => window.scrollTo(0, 0))
  await tab(page, 'Mimi'); await page.waitForTimeout(900); await shot(page, `${tag}-6mimi`); await overflow(page, `${tag} mimi`)
  if (opt.build === 'before') await tab(page, 'Settings')
  else { await page.locator('.page:not([hidden]) .head-avatar').click(); await page.waitForTimeout(450) }
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200)
  await shot(page, `${tag}-7settings`); await overflow(page, `${tag} settings`)
  await page.locator('.tab-bar button[aria-label^="Log"]').click(); await page.waitForTimeout(500); await shot(page, `${tag}-8log`)
  await ctx.close()
}

const step = async (name, fn) => { try { await fn() } catch (e) { fail(name, e.message.split('\n')[0]) } }
for (const look of ['blossom', 'classic']) for (const theme of ['light', 'dark']) {
  await step(`after ${look} ${theme}`, () => all({ look, theme }, `after-${look}-${theme}`))
  if (engine === 'webkit' && theme === 'light') await step(`before ${look}`, () => all({ build: 'before', look, theme }, `before-${look}-${theme}`))
}
for (const look of ['blossom', 'classic']) await step(`320 ${look}`, () => all({ look, w: 320, h: 568 }, `small-${look}`))
await step('five tiles', async () => { const { ctx, page } = await open({ q: '?tiles=5' }); await page.locator('.log-dock').evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 70)); await page.waitForTimeout(200); await shot(page, 'five-tiles'); await ctx.close() })
await step('ipad', async () => { const { ctx, page } = await open({ w: 1024, h: 768, scale: 1 }); await shot(page, 'ipad'); await ctx.close() })

// ---- does it work
for (const look of ['blossom', 'classic']) for (const w of [402, 320]) await step(`works ${look} ${w}`, async () => {
  const { ctx, page } = await open({ look, w, motion: 'no-preference' })
  const on = () => page.locator('.tab-item.on').getAttribute('aria-label')
  const pageOn = () => page.locator('.page').getAttribute('data-tab')
  const eq = (a, b, m) => (a === b ? null : fail(look, w, m, `wanted ${b}, got ${a}`))
  const fits = async (m) => {
    await page.waitForTimeout(900)
    const g = await page.evaluate(() => {
      const r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, w: b.width, h: b.height } }
      const label = document.querySelector('.tab-item.on .tab-label')
      return { lens: r(document.querySelector('.tab-lens')), on: r(document.querySelector('.tab-item.on')), items: [...document.querySelectorAll('.tab-item, .tab-log, .page:not([hidden]) .head-avatar, .page:not([hidden]) .head-back')].map(r), cut: label.scrollWidth - label.clientWidth }
    })
    if (Math.abs(g.lens.x - g.on.x) > 1.5 || Math.abs(g.lens.w - g.on.w) > 1.5) fail(look, w, m, 'mark off its tab', JSON.stringify(g))
    if (g.items.some((i) => i.w < 43.9 || i.h < 43.9)) fail(look, w, m, 'too small to tap', JSON.stringify(g.items))
    if (g.cut > 0) fail(look, w, m, 'tab name cut', g.cut)
  }
  await fits('start')
  for (const t of ['Progress', 'Mimi', 'Dashboard']) { await tab(page, t); await fits(t) }
  // Settings from each page, and back both ways
  for (const [t, id] of [['Dashboard', 'today'], ['Progress', 'progress'], ['Mimi', 'coach']]) {
    if ((await pageOn()) !== id) await tab(page, t)
    await page.waitForTimeout(500)
    await page.locator('.page:not([hidden]) .head-avatar').click(); await page.waitForTimeout(500)
    eq(await pageOn(), 'settings', 'open Settings'); eq((await on()).startsWith(t), true, `bar keeps ${t}`)
    eq(await page.locator('.tab-item[aria-current]').count(), 0, 'no tab claims to be the page')
    await fits('settings')
    await page.locator('.head-back').click(); await page.waitForTimeout(500); eq(await pageOn(), id, 'back button')
    await page.locator('.page:not([hidden]) .head-avatar').click(); await page.waitForTimeout(500)
    await tab(page, t); eq(await pageOn(), id, 'tab returns')
  }
  // slide the mark
  await tab(page, 'Dashboard'); await page.waitForTimeout(700)
  const b = await page.locator('.tab-set').boundingBox()
  const y = b.y + b.height / 2
  await page.mouse.move(b.x + 40, y); await page.mouse.down()
  for (let i = 1; i <= 12; i++) { await page.mouse.move(b.x + 40 + ((b.width - 60) * i) / 12, y); await page.waitForTimeout(16) }
  await page.mouse.up(); await page.waitForTimeout(600)
  eq(await pageOn(), 'coach', 'slide to Mimi'); await fits('slid')
  await page.mouse.move(b.x + b.width - 40, y); await page.mouse.down()
  for (let i = 1; i <= 8; i++) { await page.mouse.move(b.x + b.width - 40 - i * 4, y); await page.waitForTimeout(16) }
  await page.mouse.up(); await page.waitForTimeout(500); eq(await pageOn(), 'coach', 'a short slide stays')
  // the + sheet, a water log and its undo-free total
  await tab(page, 'Dashboard'); await page.locator('.tab-log').click(); await page.waitForTimeout(700)
  eq(await page.locator('.sheet .dock-item').count(), 6, 'tiles in the + sheet')
  await page.keyboard.press('Escape'); await page.waitForTimeout(500)
  for (const [id, title] of [['meal', null], ['water', 'Water'], ['workout', null], ['mood', null], ['weight', null], ['dose', null]]) {
    await page.locator(`.page .dock-item[data-id="${id}"]`).click(); await page.waitForTimeout(600)
    if (!(await page.locator('.sheet').count())) fail(look, w, id, 'tile opens nothing')
    await page.keyboard.press('Escape'); await page.waitForTimeout(500)
  }
  await ctx.close()
})
// ---- the frame it has inside a page like the trial's: no storage at all
await step('no storage', async () => {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 780 }, hasTouch: true })
  const page = await ctx.newPage(); page.on('pageerror', (e) => fail('frame', e.message))
  await page.setContent('<iframe sandbox="allow-scripts" style="border:0;width:100%;height:760px" src="http://127.0.0.1:4173/single.html"></iframe>')
  const f = page.frameLocator('iframe'); await f.locator('.tab-bar').waitFor({ timeout: 20000 })
  await f.locator('.head-avatar').first().click(); await page.waitForTimeout(900); await shot(page, 'frame')
  if (!(await f.locator('.head-back').isVisible())) fail('frame', 'Settings did not open')
  await ctx.close()
})
console.log(problems.length ? `PROBLEMS ${problems.length}` : 'ALL GOOD')
await browser.close()
