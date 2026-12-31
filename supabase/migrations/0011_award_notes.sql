-- Mimi: short notes written for someone's big awards (a 100-day streak, the goal…).
-- Paste into Supabase Dashboard -> SQL Editor -> Run (safe to re-run).
--
-- Adds one new table and changes nothing that exists. Until it runs, the app
-- works the same and no notes show.
--
-- user_id is the person who READS the note. They can only read their own; nobody
-- can write or change one from the app, only from this dashboard. The words are
-- private: never put them in this file or anywhere else in the repo.

create table if not exists public.award_notes (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The badge it goes with (src/lib/milestones.js): streak-30, streak-100, streak-365, workout-50, halfway, goal…
  badge_id text not null check (badge_id ~ '^[a-z0-9-]{1,40}$'),
  body text not null check (char_length(body) between 1 and 400),
  signed text check (char_length(signed) <= 60),
  created_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

alter table public.award_notes enable row level security;
revoke all on public.award_notes from anon, authenticated;
grant select on public.award_notes to authenticated;
drop policy if exists "read own award notes" on public.award_notes;
create policy "read own award notes" on public.award_notes for select to authenticated
  using (user_id = (select auth.uid()));
