-- ── WMP setup assistant (voice / text), Phases 1–2 ─────────────────────────
-- 2026-12-11. PWC staff only — the gate is here (RLS + the RPCs) and in the
-- voice-agent edge function, not just hidden in the UI.
--
--   wmp_setup_sessions  one guided setup per project and staff member
--   app_flags           feature flags; wmp_voice_setup switches the feature
--                       off without a deploy (and carries its limits)
--   wmp_voice_usage     per-user daily usage, for the caps and analytics
--   wp_voice_allow()    the daily cap check, run before every agent turn
--   wp_voice_record()   adds a turn's usage, run after it
--   wp_voice_purge()    transcript retention (default 12 months)
--
-- The edge function runs every query with the caller's own token, so none of
-- this needs the service role. Idempotent: safe to run again.

-- staff check used by every policy below (same rule as the other staff
-- policies: profiles.is_staff)
create or replace function public.wp_voice_is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_staff from public.profiles p where p.uuid = auth.uid()), false);
$$;
grant execute on function public.wp_voice_is_staff() to authenticated;

-- ── feature flags ──────────────────────────────────────────────────────────
create table if not exists public.app_flags (
  key        text primary key,
  enabled    boolean not null default false,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_flags enable row level security;
grant select on public.app_flags to anon, authenticated;
grant insert, update, delete on public.app_flags to authenticated;
drop policy if exists app_flags_read on public.app_flags;
create policy app_flags_read on public.app_flags for select using (true);
drop policy if exists app_flags_staff_write on public.app_flags;
create policy app_flags_staff_write on public.app_flags for all
  using (public.wp_voice_is_staff()) with check (public.wp_voice_is_staff());

insert into public.app_flags (key, enabled, value) values
  ('wmp_voice_setup', true,
   '{"max_turns_per_day": 200, "max_audio_minutes_per_day": 60, "retention_months": 12}'::jsonb)
on conflict (key) do nothing;

-- ── sessions ───────────────────────────────────────────────────────────────
create table if not exists public.wmp_setup_sessions (
  id             uuid primary key default gen_random_uuid(),
  project_id     text not null,              -- projects.id as text; no FK, so a project's deletion leaves the audit trail (purged by retention)
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  schema_version text not null,
  values         jsonb not null default '{}'::jsonb,
  field_status   jsonb not null default '{}'::jsonb,
  transcript     jsonb not null default '[]'::jsonb,
  context        jsonb not null default '{}'::jsonb,  -- council list + commercial uses the browser sent
  status         text not null default 'active' check (status in ('active','paused','complete','handed_off')),
  usage          jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists wmp_setup_sessions_project on public.wmp_setup_sessions (project_id, user_id, updated_at desc);

alter table public.wmp_setup_sessions enable row level security;
grant select, insert, update on public.wmp_setup_sessions to authenticated;
-- staff read every session (audit and debugging); each writes only their own
drop policy if exists wss_staff_read on public.wmp_setup_sessions;
create policy wss_staff_read on public.wmp_setup_sessions for select
  using (public.wp_voice_is_staff());
drop policy if exists wss_own_insert on public.wmp_setup_sessions;
create policy wss_own_insert on public.wmp_setup_sessions for insert
  with check (public.wp_voice_is_staff() and user_id = auth.uid());
drop policy if exists wss_own_update on public.wmp_setup_sessions;
create policy wss_own_update on public.wmp_setup_sessions for update
  using (public.wp_voice_is_staff() and user_id = auth.uid())
  with check (public.wp_voice_is_staff() and user_id = auth.uid());

create or replace function public.wmp_setup_sessions_touch()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_wmp_setup_sessions_touch on public.wmp_setup_sessions;
create trigger trg_wmp_setup_sessions_touch before update on public.wmp_setup_sessions
  for each row execute function public.wmp_setup_sessions_touch();

-- ── usage + daily caps ─────────────────────────────────────────────────────
create table if not exists public.wmp_voice_usage (
  user_id       uuid not null references auth.users(id) on delete cascade,
  day           date not null,
  turns         integer not null default 0,
  audio_seconds numeric not null default 0,
  tts_chars     integer not null default 0,
  tokens_in     integer not null default 0,
  tokens_out    integer not null default 0,
  primary key (user_id, day)
);
alter table public.wmp_voice_usage enable row level security;
grant select on public.wmp_voice_usage to authenticated;
drop policy if exists wvu_staff_read on public.wmp_voice_usage;
create policy wvu_staff_read on public.wmp_voice_usage for select using (public.wp_voice_is_staff());
-- writes only through the two functions below

-- The day is a Melbourne day, like the legal re-acceptance rule.
create or replace function public.wp_voice_allow(p_audio_seconds numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  f   public.app_flags;
  u   public.wmp_voice_usage;
  d   date := (now() at time zone 'Australia/Melbourne')::date;
  mt  integer;
  ma  numeric;
begin
  if auth.uid() is null or not public.wp_voice_is_staff() then
    return jsonb_build_object('ok', false, 'reason', 'staff_only');
  end if;
  select * into f from public.app_flags where key = 'wmp_voice_setup';
  if f.key is null or not f.enabled then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;
  mt := coalesce((f.value->>'max_turns_per_day')::integer, 200);
  ma := coalesce((f.value->>'max_audio_minutes_per_day')::numeric, 60) * 60;
  select * into u from public.wmp_voice_usage where user_id = auth.uid() and day = d;
  if coalesce(u.turns, 0) >= mt then
    return jsonb_build_object('ok', false, 'reason', 'turn_cap', 'turns', u.turns, 'max_turns', mt);
  end if;
  if coalesce(u.audio_seconds, 0) + coalesce(p_audio_seconds, 0) > ma then
    return jsonb_build_object('ok', false, 'reason', 'audio_cap', 'audio_seconds', u.audio_seconds, 'max_audio_seconds', ma);
  end if;
  return jsonb_build_object('ok', true, 'turns', coalesce(u.turns, 0), 'max_turns', mt,
    'audio_seconds', coalesce(u.audio_seconds, 0), 'max_audio_seconds', ma);
end $$;
grant execute on function public.wp_voice_allow(numeric) to authenticated;

create or replace function public.wp_voice_record(p_turns integer, p_audio_seconds numeric,
  p_tts_chars integer, p_tokens_in integer, p_tokens_out integer)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Australia/Melbourne')::date;
begin
  if auth.uid() is null or not public.wp_voice_is_staff() then return; end if;
  insert into public.wmp_voice_usage as w (user_id, day, turns, audio_seconds, tts_chars, tokens_in, tokens_out)
  values (auth.uid(), d, greatest(0, coalesce(p_turns, 0)), greatest(0, coalesce(p_audio_seconds, 0)),
          greatest(0, coalesce(p_tts_chars, 0)), greatest(0, coalesce(p_tokens_in, 0)), greatest(0, coalesce(p_tokens_out, 0)))
  on conflict (user_id, day) do update set
    turns = w.turns + excluded.turns, audio_seconds = w.audio_seconds + excluded.audio_seconds,
    tts_chars = w.tts_chars + excluded.tts_chars, tokens_in = w.tokens_in + excluded.tokens_in,
    tokens_out = w.tokens_out + excluded.tokens_out;
end $$;
grant execute on function public.wp_voice_record(integer, numeric, integer, integer, integer) to authenticated;

-- ── retention ──────────────────────────────────────────────────────────────
-- Deletes sessions (and their transcripts) untouched for longer than
-- app_flags.wmp_voice_setup.value.retention_months (default 12). Not
-- scheduled by this file: run it from pg_cron (or by hand) monthly, e.g.
--   select cron.schedule('wmp-voice-purge', '17 3 1 * *', 'select public.wp_voice_purge()');
create or replace function public.wp_voice_purge()
returns integer language plpgsql security definer set search_path = public as $$
declare m integer; n integer;
begin
  select coalesce((value->>'retention_months')::integer, 12) into m from public.app_flags where key = 'wmp_voice_setup';
  delete from public.wmp_setup_sessions where updated_at < now() - make_interval(months => coalesce(m, 12));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.wp_voice_purge() from public, anon, authenticated;
