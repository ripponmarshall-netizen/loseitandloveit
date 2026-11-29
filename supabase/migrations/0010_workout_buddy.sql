-- Mimi: the workout buddy (guided sessions and training plans).
-- Paste into Supabase Dashboard -> SQL Editor -> Run (safe to re-run).
--
-- Until this runs, the app keeps working: guided workouts still sync (their
-- start and end times, active minutes and effort stay on the phone), and the
-- buddy's setup answers and plans stay on the phone only.

-- ---------- workouts: guided sessions ----------
-- When the session ran, the minutes actually spent working (the rest is rest),
-- how hard it felt (1-10), and the plan and session it came from. Each
-- exercise's timed sets go in the existing exercises jsonb:
--   [{ ex, name, sets, reps, log: [{ reps, kg, sec, rest } | { skip: true }] }]
alter table public.workouts add column if not exists started_at timestamptz;
alter table public.workouts add column if not exists ended_at timestamptz;
alter table public.workouts add column if not exists active_min numeric(5, 1);
alter table public.workouts add column if not exists rpe smallint;
alter table public.workouts add column if not exists plan_id uuid;
alter table public.workouts add column if not exists session_key text;

alter table public.workouts drop constraint if exists workouts_active_min_check;
alter table public.workouts add constraint workouts_active_min_check
  check (active_min is null or (active_min >= 0 and active_min <= 600));
alter table public.workouts drop constraint if exists workouts_rpe_check;
alter table public.workouts add constraint workouts_rpe_check
  check (rpe is null or rpe between 1 and 10);
alter table public.workouts drop constraint if exists workouts_session_key_check;
alter table public.workouts add constraint workouts_session_key_check
  check (session_key is null or char_length(session_key) <= 8);

-- ---------- profiles: the buddy's setup answers ----------
-- Kit and machine stations, days a week, minutes, goal, level, no-jumping,
-- body limits and the health check (see cleanTrainingPrefs in src/lib/engine.js).
alter table public.profiles add column if not exists training_prefs jsonb;

-- ---------- training_plans: a block of sessions, usually 4 weeks ----------
-- sessions: [{ key: 'A', name, focus, items: [{ ex, phase, sets, reps, secs, rest, note }] }]
-- source: 'ai' (planned by Mimi) or 'rules' (the app's own plan).
create table if not exists public.training_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  starts_on date not null,
  weeks smallint not null default 4 check (weeks between 1 and 8),
  days_per_week smallint not null default 3 check (days_per_week between 1 and 6),
  title text not null check (char_length(title) between 1 and 120),
  summary text check (char_length(summary) <= 800),
  source text not null default 'rules' check (source in ('ai', 'rules')),
  status text not null default 'active' check (status in ('active', 'ended')),
  sessions jsonb not null default '[]'::jsonb,
  review text check (char_length(review) <= 800),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists training_plans_user_created_idx on public.training_plans (user_id, created_at desc);

alter table public.training_plans enable row level security;
drop policy if exists "own training plans" on public.training_plans;
create policy "own training plans" on public.training_plans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
