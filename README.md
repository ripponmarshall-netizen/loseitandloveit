# Mimi

A phone-first calorie tracker PWA with **Mimi the Penguin**, a Claude-powered coach. It has Jamaican foods built in. *One one coco full basket.*

The app was called Lose It & Love It until v0.10.0. The repo, the Supabase project, the site URL and the backup file's `app` id keep the old name, `loseitandloveit`.

**Stack:** React 19 + Vite 8 (static site on GitHub Pages) · Supabase (Postgres + Auth + one Edge Function) · Claude API (only called from the Edge Function).

## What v1 does

| Area | Features |
|---|---|
| Motivation | On the Dashboard, **this week** in one block: a **days-logged streak** (a day counts once it has 500+ kcal; one missed day in any 7 is forgiven as a rest day, so a busy day doesn't wipe it out; the streak badges count the same way), the last 7 days, calories against target since Monday (unlogged days left out), weight since start and the next milestone. Tap it for Milestones and Awards. Hitting your calories (90–100% of target), protein (90%+) or water gets a cheer. On Sundays and Mondays, a **week recap** with a one-tap "ask Mimi for next week's focus". |
| Awards | Progress → **Awards**: badges under five headings, each earned once and kept. **Streaks**: 3, 7, 30, 60, 100 and 365 days logged. **Every month**: 20 days logged in a month, with a new one each month; when this month's is won or out of reach, next month's shows instead. **Food and water**: protein on 7 days, 25 different foods, and the water goal on 1, 7 and 30 days. **Moving and mood**: 1, 10, 25 and 50 workouts, and 7 days of mood check-ins. **Weight**: weigh-ins, 5 lb, 5%, 10%, halfway and the goal. **Welcome back** is for logging again after a week away and stays hidden until it's earned. A new badge celebrates on the Dashboard or Progress, once nothing else is open; three or more at once share one screen. None rewards eating less. Someone can leave **private notes** that show with a badge (see migration 0011). |
| Log | Four meals per day, a servings stepper, edit and delete, "copy the day before" |
| Nutrition breakdown | Tap a meal (or the macro bars for the whole day) to see its calories, a donut chart of where they come from (protein, carbs, fat), its share of your daily targets and each food's share. Editing a food shows its own split. |
| Add food | Search 133 built-in Jamaican staples, cookshop meals and basics, your saved foods and recent items, plus **USDA FoodData Central** and **Open Food Facts** (type a barcode number to look up a packaged product). Log database foods by servings or grams. **AI estimate** from a text description and/or a photo. Quick add. |
| Food databases | The AI estimate and the coach call a `search_food_databases` tool that checks your saved foods, the Jamaican list, USDA and Open Food Facts before giving numbers. Each AI item shows the reference it used. Toggle sources in Settings → Food databases. |
| Targets | Mifflin-St Jeor BMR × activity, minus the deficit for your chosen pace. Safety floor (1200/1500 kcal) and a cap of 1% body weight per week. Protein, carbs and fat targets. Manual overrides. |
| Weight | Weigh-ins, a smoothed trend line (gap-aware EMA), weekly rate, goal ETA |
| Exercise | **Treadmill** (minutes, speed, incline, walk/run) and **at-home workouts** (bodyweight, dumbbells, HIIT, skipping, mobility) with exercise lists and presets. Net burn from the ACSM treadmill equations or MET values. Optional "eat back" of 0/25/50/100% to the food target. Weekly summary on Progress. |
| Workout buddy | Workouts → **Workout buddy**. A short health check (the usual pre-exercise questions; any "yes" keeps plans gentle and suggests seeing a doctor), your kit (bodyweight, dumbbells, a sturdy chair or step, a skipping rope, and the stations of a home multi-gym), days, minutes, goal, experience, no-jumping and body limits. Then a **4-week plan**, from Mimi or from the app's own rules: warm-up, balanced main moves and stretches, trimmed to your minutes. **52 exercises**, each with a moving stick-figure demo (`src/lib/pose.js`), the muscles it works, steps, common mistakes, easier and harder versions and swaps. The **session screen** times every set and rest (rest countdown with 3-2-1 beeps, timed holds that finish themselves, switch-sides cue), keeps the screen awake, lets you correct reps and weight during the rest, swap, skip, add a set or pause, and survives the phone locking or the app closing (resume from the pill above the tab bar). At the end: how hard was it (1–10), then the **burn as a range** worked out from the timed work, the rests, your effort and your weight, and what to aim for next time. Each exercise moves up by double progression (top of the range on every set means a step up in weight, or more reps at your heaviest dumbbells); week 3 adds a set to the main moves. Mimi only picks exercises from the app's list (enforced by the request's schema), every plan is checked again against your kit and limits before it's saved, and a weekly check-in lets her adjust the plan from what you logged. Ready-made quick sessions too. |
| Adaptive maintenance | Works out your *real* TDEE from logged intake vs trend change (needs about 2–3 weeks of data). One tap to re-base your target on it. |
| Log anything | The centre **+** opens a Log sheet: type "2 glasses water", "30 min walk", "212 lb", "feeling good", "Mounjaro 5 mg" or a food and it goes to the right place. A grid for meal, drink, water, exercise, mood, weight and GLP-1, with the top two suggested by time of day and what's due. |
| GLP-1 | Ozempic, Wegovy, Rybelsus, Mounjaro, Zepbound, Saxenda, Victoza, Trulicity, Byetta, Bydureon or any other. Log doses with the usual dose ladder, date/time and an **injection-site body map** that suggests the next site to rotate to. Next-dose status on the Dashboard (counting from your plan's start date until the first dose is logged), every logged dose (the newest six, the rest behind a drop-down) and weight change since starting on Progress. |
| Check-ins | Daily mood, energy, appetite and symptoms (with an urgent-care warning for red-flag symptoms), and water with one-tap glasses, poured into a sheet that fills up towards the day's goal. A 14-day wellbeing summary on Progress. |
| Mimi (coach) | **Mimi the Penguin**: streaming chat with Claude, one tap from the Mimi tab. Each message carries a compact snapshot: targets, the last 14 days, today's log, workouts, trend, adaptive TDEE, GLP-1 plan and recent doses, check-ins and your coach notes. For anything older or fuller she **looks it up** in your whole log (`look_up_history`: food, weigh-ins, workouts, GLP-1 doses, check-ins, any dates, two periods compared), and does so before a recommendation that should fit you. The app works out the totals, averages and trends, names periods with no logs, and sends only that answer to Claude. She reads as you, so the database's row rules apply, and she can't change your log. The system prompt has GLP-1 guidance: protein first, eating enough, hydration, side-effect self-care, strength training, red flags; it never advises on dosing. |
| Mimi's check-ins | Every 2 or 3 hours while the app is open, Mimi reads a small snapshot of today's log (food, protein, water, workouts, weigh-in, mood, GLP-1 dose) and leaves 1–3 next steps at the top of the Mimi section; a dot on the Mimi tab shows a new one, and its headline pops up above the tab for a few seconds. Tap a step to log it. Only runs when something changed (or it's been twice the interval), at most 6 a day. Change or turn off in Settings → Mimi. |
| Profile photo | Tap your initial at the top right of any page to open Settings, then tap it there to add a photo. It's cropped to a 256 px square (about 20–40 KB) and stored on your profile; it shows in Settings, at the top of every page and beside your messages to Mimi. |
| Late nights | "My day starts at" setting (default midnight), so a 2 am snack can count toward the previous day |
| Patterns for Mimi | The app works out patterns in the log itself (`src/lib/findings.js`), each with a minimum number of days and a minimum size of difference, so noise stays quiet: a jump on the scale explained (the weigh-in's note, salty food, carbs, water and sleep the day before), days that look under-logged, measured maintenance far below the formula, symptoms and low intake 1–2 days after a weekly GLP-1 dose, sleep and the next day's food, skipped breakfasts and late eating, the foods behind most calories, and low steps. The top two go with each check-in and the top five with each chat message; Mimi phrases them but never makes up her own. |
| Sleep and steps | From the same Apple Health export as workouts: one sleep figure (minutes asleep, the fuller of iPhone and Watch) and one step count per day for the last year. Shown on Progress → Health and used for the patterns above. |
| Foods the app is missing | Searches the app's own lists can't answer, and AI estimates changed before they're added, are noted (Settings → Food databases → Foods the app is missing, with a Copy button, or the `food_feedback` table in Supabase). Corrected estimates go back to the AI as the user's own foods, so the next estimate starts from them. |
| Data | Export to JSON (backup) or CSV (Sheets/Excel), import JSON. Local-only mode with no account. |
| Design | Two looks, in Settings → Appearance. **Blossom** (default): cream, pink, butter, periwinkle and sage cards; a calorie ring with an arc for each meal; goal tiles that fill up; a week of flowers for the days you logged; tiles in two widths; a soft glow behind the key figures; round, thick bars; a floating tab bar with the + beside it; Urbanist (self-hosted, SIL Open Font License); Mimi wears a bow. Rules at the top of `src/blossom.css`. **Classic**: flat and typographic, one design system (rules at the top of `src/styles.css`). Sections are separated by hairlines and space, not floating cards; a tinted panel only marks something to act on or a notice. Two inks and one accent: navy for actions, calories and weight, beak orange for "now" and streaks; green and rust for on target and over; protein, carbs, fat and water keep one colour each. No gradients (the drawn water in the water sheet is the one exception), no emoji. Archivo Semi Condensed (self-hosted, 27 KB, works offline, SIL Open Font License) for titles and numbers, the system font for reading. One line-icon set. The tab bar holds the Dashboard, Progress and Mimi, and only the open one shows its name; Settings opens from the profile picture on every page and goes back to where you were. White in light mode, deep navy in dark. Text colours meet WCAG AA (4.5:1). A small title bar fades in once a tab's large title scrolls away (tap it to go back to the top). Motion: one press response, spring physics for sheets, tabs and toggles, charts that draw in, digits that swap when a total changes, rows that open and fold; Reduce Motion turns it all off. Appearance: Automatic, Light or Dark. Mimi the Penguin works out while the app loads and thinks while the AI works. Sheets stay above the iPhone keyboard while you type. |
| Offline and sync | Everything you log is saved on the phone first and sent to your account in the background, so screens open instantly and logging works with no signal (in a dead spot, abroad). Changes wait in an outbox and sync when the connection returns; a small pill says when you're offline or changes are waiting, and Settings → Sync shows the status. Mimi, AI estimates and the online food databases still need a connection. |
| PWA | Installable on iPhone. The whole app is stored on install, so it opens with no signal. The Home Screen icon and name are fixed when you add the app: to pick up a new icon or name, remove it and add it again (check Settings → Sync shows nothing waiting first, or export a backup, because removing it can delete what's stored only on the phone). |

## One-time setup (all from an iPhone browser)

The Supabase project `loseitandloveit` already exists, and its URL and publishable key are in `src/config.js`. The publishable key is designed to be public: Row Level Security protects the data.

### 1. Database (2 min)
Supabase Dashboard → **SQL Editor** → New query → paste each file in order and **Run** it. Each one is safe to re-run.
1. [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql): core tables
2. [`supabase/migrations/0002_workouts.sql`](supabase/migrations/0002_workouts.sql): workouts and the exercise eat-back setting
3. [`supabase/migrations/0003_glp1_checkins.sql`](supabase/migrations/0003_glp1_checkins.sql): GLP-1 doses, daily check-ins (mood, water, symptoms) and the GLP-1 plan and water goal on the profile
4. [`supabase/migrations/0004_avatar_mimi_checkins.sql`](supabase/migrations/0004_avatar_mimi_checkins.sql): profile photo and Mimi's check-ins. Until it's run, the photo won't save (the app says so) and check-ins stay hidden.
5. [`supabase/migrations/0005_health_conditions.sql`](supabase/migrations/0005_health_conditions.sql): health conditions (PCOS and others) and weigh-in notes. Until it's run, conditions won't save (the app says so).
6. [`supabase/migrations/0006_apple_workouts.sql`](supabase/migrations/0006_apple_workouts.sql): workouts imported from Apple Fitness. Until it's run, imports still sync, but types the app has no form for (cycling, swimming, dance…) are saved as at-home workouts and Apple's calories are marked as your own number.
7. [`supabase/migrations/0007_multiple_checkins.sql`](supabase/migrations/0007_multiple_checkins.sql): several weigh-ins and mood check-ins a day.
8. [`supabase/migrations/0008_midnight_day_start.sql`](supabase/migrations/0008_midnight_day_start.sql): days start at midnight by default. Run it once only.
9. [`supabase/migrations/0009_sleep_steps_food_feedback.sql`](supabase/migrations/0009_sleep_steps_food_feedback.sql): sleep and steps on each day, and the `food_feedback` table. Until it's run, both stay on the phone only (nothing is lost, and no errors show).
10. [`supabase/migrations/0010_workout_buddy.sql`](supabase/migrations/0010_workout_buddy.sql): the workout buddy: guided-session columns on `workouts` (start and end time, minutes working, effort, plan), the buddy's setup answers on the profile, and the `training_plans` table. Until it's run, guided workouts still sync (their extra details stay on the phone), the setup answers stay on the phone, and saving a plan shows a message naming this file.
11. [`supabase/migrations/0011_award_notes.sql`](supabase/migrations/0011_award_notes.sql): private notes shown with someone's awards. The app can only read them, and only the ones for the account that's signed in. Until it's run, no notes show and nothing else changes. Notes are added in the Supabase dashboard; keep their words out of this repo, which is public.

### 2. Auth (2 min)
Dashboard → **Authentication → URL Configuration**:
- **Site URL:** `https://ripponmarshall-netizen.github.io/loseitandloveit/`
- **Redirect URLs:** add the same URL.

Create your account in the app. Then, under **Authentication → Sign In / Providers**, turn off **Allow new users to sign up** so strangers can't make accounts.

### 3. AI Edge Function (5 min)
**Updating:** the function is two files, `index.ts` and `history.ts`. Whenever either changes, open the `ai` function → **Code** → paste the new version of each (add `history.ts` beside `index.ts` if it isn't there) → **Deploy**. (The newest change: Mimi's look-ups in your whole log; until you redeploy, she only sees the recent snapshot. v0.2.0 changed it: food databases and the lookup tool. v0.9.0 changed it: how Mimi uses the app's patterns, sleep and steps. v0.10.0 changed it: the app's new name in Mimi's prompts; optional, nothing else changes. v0.12.0 changed it: the `workout_plan` action for the workout buddy; until you redeploy, "Plan it with Mimi" fails and the app's own plan still works.)

Dashboard → **Edge Functions** → Deploy a new function → **Via Editor** → name it `ai` → paste [`supabase/functions/ai/index.ts`](supabase/functions/ai/index.ts), add a second file `history.ts` with [`supabase/functions/ai/history.ts`](supabase/functions/ai/history.ts) → Deploy.
Then, in the function's **Details**, turn **JWT verification OFF** (the toggle name varies a little between dashboard versions). The function checks the user itself, and this avoids issues with the newer JWT signing keys.

Dashboard → **Edge Functions → Secrets**, add:

| Secret | Value |
|---|---|
| `ANTHROPIC_API_KEY` | your key from console.anthropic.com |
| `ALLOWED_EMAILS` | the email you signed up with (comma-separate more) |
| `COACH_MODEL` *(optional)* | default `claude-haiku-5-5` |
| `ESTIMATE_MODEL` *(optional)* | default `claude-haiku-5-5` |
| `CHECKIN_MODEL` *(optional)* | default `claude-haiku-5-5` (Mimi's check-ins, always at `low` effort) |
| `WORKOUT_MODEL` / `WORKOUT_EFFORT` *(optional)* | default `claude-haiku-5-5` at `medium` (the workout buddy's plans and weekly check-ins) |
| `AI_DAILY_LIMIT` *(optional)* | default `60` requests/user/day |
| `USDA_API_KEY` *(recommended)* | free from [fdc.nal.usda.gov/api-key-signup](https://fdc.nal.usda.gov/api-key-signup). Without it USDA search uses the shared `DEMO_KEY`, which allows only about 10 searches an hour. |

The AI stays **locked** until `ALLOWED_EMAILS` is set. This is deliberate: anyone who finds the URL could otherwise spend your API credit.

### 4. GitHub Pages (2 min)
Repo → **Settings → Pages → Source: GitHub Actions**. Every push to `main` runs the tests, builds and deploys `.github/workflows/deploy.yml`. You can also run it by hand from the **Actions** tab.

### 5. Install
Open the Pages URL in Safari → Share → **Add to Home Screen**.

## If the coach doesn't answer

The app shows the function's error message. Check Supabase → Edge Functions → `ai` → Logs; each cold start logs a line like `[ai] key: found in "ANTHROPIC_API_KEY"; allowlist: 1 email(s); custom secrets: …` (names only, never values).

| Message | Fix |
|---|---|
| *AI not set up: no ANTHROPIC_API_KEY found* | Add the secret under **Edge Functions → Secrets** (not GitHub secrets, not Vault), named `ANTHROPIC_API_KEY`. The message lists the names it can see. |
| *AI is locked* / *email isn't in the ALLOWED_EMAILS secret* | Set `ALLOWED_EMAILS` to exactly the email you sign in with. |
| *Anthropic rejected the API key* | The key was revoked or mistyped. Make a new one at console.anthropic.com. |
| *Your Anthropic account has no credit* | Add credit at console.anthropic.com → Billing. |

## Cost and model notes

- Both AI features use **Claude Haiku 5.5**: $0.10 in / $0.50 out per million tokens for prompts up to 100K tokens (every request here is far below that). A coach reply is roughly 3–6k input and 0.5–2k output tokens, about **US$0.001 per message**. When Mimi looks things up, each look-up adds up to about 3k input tokens and another round, so such a message is nearer US$0.002–0.004. A photo estimate is a fraction of a cent. Check current pricing before budgeting on it.
- **Mimi's check-ins** send about 0.5–1k input tokens and get a short reply at `low` effort: roughly US$0.0002–0.0005 each, so 6 a day is about US$0.05–0.09 a month (roughly JMD 7–15; check pricing and the exchange rate yourself). Each counts as one request toward `AI_DAILY_LIMIT`. Redeploy the `ai` function after pulling this change, or check-ins fail quietly.
- **Workout plans** send the exercise list the person can do (about 1–2k tokens), their setup and recent sessions, and get a whole plan back: roughly 4–8k tokens in total, about US$0.002 per plan or weekly check-in. Calories are never asked of the model: the app works them out from the timed sets.
- The coach and estimates run at `medium` effort. If coaching feels shallow, try `COACH_EFFORT=high` first, then a bigger model (`claude-sonnet-5-5` or `claude-opus-5-5`, set via `COACH_MODEL`).
- Haiku 5.5 has no server-side refusal fallback. If a safety classifier declines, the app shows "try asking another way". Fallback (`fallbacks: "default"`) switches on automatically if you move to an Opus or Sonnet model.
- The system prompt and conversation history use prompt caching. **Settings → AI usage today** shows the tokens you've used.

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # node:test unit tests: maths, dates, food search, profile form
npm run build
```

Without a terminal, edit files on github.com (or ask Claude Code). Pushing to `main` redeploys.

## Project map

```
src/
  App.jsx               auth gate, onboarding, tabs, shared state
  appContext.js         useApp() hook
  config.js             Supabase URL + publishable key
  lib/calc.js           BMR/TDEE/targets, trend, weekly rate, adaptive TDEE, units
  lib/dates.js          local dates + "logical today" (the day-start hour)
  lib/db.js             data layer: wires the engine to localStorage, Supabase and online/foreground events
  lib/engine.js         every store method, on a copy of the data kept on the device (pure, tested)
  lib/sync.js           cloud mode: outbox of unsent writes, pull and merge from Supabase (pure, tested)
  sw.js                 service worker source; the build writes the file list into it
  lib/ai.js             calls the Edge Function (streaming coach, meal estimate, photo resize)
  lib/coachContext.js   the data snapshot sent to the coach
  lib/checkins.js       when Mimi's check-ins are due, and their small data snapshot (pure, tested)
  lib/findings.js       patterns in the log, worked out with minimum sample sizes for Mimi (pure, tested)
  lib/appleHealth.js    reads workouts, sleep and steps from the Health export, streaming (pure, tested)
  lib/viewport.js       keeps sheets above the iPhone keyboard (visualViewport)
  lib/image.js          profile photo crop and resize
  lib/foodSearch.js     food ranking, database result → loggable food, AI reference list
  lib/glp1.js           dose schedule, site rotation, water goal, daily nudges (pure, tested)
  lib/pose.js           the exercise stick figure: angles to joints, planted hands and feet, SVG paths (pure, tested)
  lib/session.js        the live workout: timestamp-based sets, rests, pause, skip, swap, the saved row (pure, tested)
  lib/programme.js      what's safe for you, the 4-week block, progression, vetting Mimi's plans (pure, tested)
  lib/block.js          which week of the block, which session is next (pure, tested)
  lib/sessionDraft.js   the workout in progress, saved on the phone after every tap
  lib/workoutDevice.js  keep the screen awake, beeps, vibration
  data/exercises.js     the exercise library: kit, cues, mistakes, swaps, METs and each animation's key frames
  lib/motion.js         which digits swap and which rows open or fold when something changes (pure, tested)
  lib/water.js          the drawn water in the water sheet (WebGL, no imports; the same file is in SoftHabitTracker)
  lib/quicklog.js       "log anything" parser and Log sheet suggestions (pure, tested)
  lib/useDay.js         one shared fetch per day for Today and the Log sheet
  data/glp1.js          GLP-1 medicine catalogue, injection sites, mood and symptom scales
  lib/profileForm.js    profile ↔ form conversion and friendly validation
  lib/prefs.js          per-device settings: appearance, food database toggles, check-in interval
  assets/penguins.js    the penguin SVGs (splash, loaders, thinking)
  data/foods.js         built-in Jamaican foods (estimates, edit freely)
  components/           Today, LogSheet, AddFood, MealBreakdown, MimiCheckin, Glp1, Checkin, Progress, Coach, Settings, ProfileForm, Onboarding, Charts, ui,
                        Workouts, Buddy (the workout buddy), Session (the live workout), ExerciseSheet (how-to, library, swaps), ExerciseFigure
supabase/
  migrations/0001_init.sql   tables + RLS + AI usage functions
  functions/ai/index.ts      Claude API proxy (coach + estimate + check-in + food search), allowlist, daily cap
  functions/ai/history.ts    Mimi's look-ups in the user's log: periods, totals, trends, comparisons (pure, tested)
tests/calc.test.js, sync, food, glp1, quicklog, checkins, exercises (library and rig), session, programme
```

## Known limits / next steps

1. **Sync is last-write-wins.** Fine for one person. If you edit the same entry on two devices while one is offline, the later sync wins. The phone keeps the full history; if its storage ever fills up, it keeps the last 400 days and fetches older days on demand. A different browser or a reinstalled home-screen app starts with an empty copy and needs one online launch.
2. **Food database.** Built-ins are approximate. USDA and Open Food Facts are now searchable (barcodes by typing the number). Next: verify the top 20 built-ins against recipes, and camera barcode scanning (iOS Safari has no BarcodeDetector, so it needs a library).
3. **Reminders when the app is closed.** Mimi's check-ins only run while the app is open. Real phone notifications need Web Push (iOS 16.4+, home-screen app only), a push-subscription table and a Supabase cron job that builds the snapshot server-side. A scheduled weekly summary would use the same plumbing.
4. **Steps.** Exercise and water are logged; steps aren't yet (no HealthKit access from a web app).
5. **Tests.** Add Playwright smoke tests to CI.
6. **Workout burn accuracy.** The buddy's burn comes from MET values and your timed sets, so it's roughly a quarter out either way for any one person (a wrist tracker is no better than about a fifth). Next: match heart rate from the Apple Health export to each session's start and end times, and compare a month of logged burn against the adaptive maintenance figure.

Built-in nutrition values and AI estimates are estimates, not medical advice.
