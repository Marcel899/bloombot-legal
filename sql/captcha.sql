-- Bloombot website: a captcha (Cloudflare Turnstile) for suspect users and actions.
-- Run in the Supabase SQL editor. Safe to run again. Off until an owner switches it
-- on in the admin panel (Security), which needs a working test first.
--
-- Who has to solve one, before the action goes through:
--   * a trader an owner flagged (admin panel > Security),
--   * a login made less than a day ago,
--   * someone whose messages 2 or more people reported in the last week,
--   * anyone doing one thing very fast: more than the limit below in 10 minutes.
-- A solved captcha counts for pass_minutes (default 60) and resets the speed count.
--
-- Checked by a trigger on each table (messages and offers, trade ads, strategies,
-- advent doors, message reports), so it holds however the row is written. The bot
-- writes with the service key (no logged-in user) and is never asked.
-- The site sees error "captcha:required", shows the captcha, sends the answer to
-- the captcha-verify edge function (which checks it with Cloudflare and calls
-- captcha_passed), then tries again.

create table if not exists public.captcha_config (
  id           boolean primary key default true check (id),
  enabled      boolean not null default false,
  site_key     text check (site_key is null or site_key ~ '^[0-9A-Za-z_-]{10,80}$'),
  pass_minutes integer not null default 60 check (pass_minutes between 5 and 1440),
  updated_at   timestamptz not null default now()
);
insert into public.captcha_config (id) values (true) on conflict do nothing;
-- Bloombot's Turnstile widget (public site key). Still off until an owner tests it.
update public.captcha_config set site_key = '0x4AAAAAAGgCa1KnyEf75q_d' where id and site_key is null;

-- Most of one action in 10 minutes before a captcha.
create table if not exists public.captcha_limits (
  action     text primary key,
  per_10_min integer not null check (per_10_min between 1 and 1000)
);
insert into public.captcha_limits (action, per_10_min) values
  ('message', 25), ('trade_ad', 4), ('strategy', 3), ('advent', 30), ('report', 6)
on conflict (action) do nothing;

create table if not exists public.captcha_passes (
  user_id      uuid primary key,
  passed_at    timestamptz not null default now(),
  passed_until timestamptz not null
);

create table if not exists public.captcha_events (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  action  text not null,
  at      timestamptz not null default now()
);
create index if not exists captcha_events_user_idx on public.captcha_events (user_id, action, at desc);

create table if not exists public.captcha_flags (
  discord_id text primary key check (discord_id ~ '^[0-9]{15,22}$'),
  reason     text,
  until      timestamptz,             -- null: until an owner removes it
  by_id      text,
  at         timestamptz not null default now()
);

-- Every answer the edge function checked (and each refusal), for the admin panel.
create table if not exists public.captcha_log (
  id         bigint generated always as identity primary key,
  user_id    uuid,
  discord_id text,
  outcome    text not null check (outcome in ('passed', 'failed', 'throttled')),
  reason     text,
  at         timestamptz not null default now()
);
create index if not exists captcha_log_at_idx on public.captcha_log (at desc);
create index if not exists captcha_log_user_idx on public.captcha_log (user_id, at desc);

-- Only the functions below touch these tables.
alter table public.captcha_config enable row level security;
revoke all on public.captcha_config from anon, authenticated, public;
alter table public.captcha_limits enable row level security;
revoke all on public.captcha_limits from anon, authenticated, public;
alter table public.captcha_passes enable row level security;
revoke all on public.captcha_passes from anon, authenticated, public;
alter table public.captcha_events enable row level security;
revoke all on public.captcha_events from anon, authenticated, public;
alter table public.captcha_flags enable row level security;
revoke all on public.captcha_flags from anon, authenticated, public;
alter table public.captcha_log enable row level security;
revoke all on public.captcha_log from anon, authenticated, public;

create or replace function public.captcha_discord_id(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select i.provider_id from auth.identities i where i.user_id = p_user and i.provider = 'discord' limit 1
$$;

-- Why this login has to solve a captcha before p_action, or null.
create or replace function public.captcha_reason(p_user uuid, p_action text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare cfg record; pass record; did text; lim integer; n integer;
begin
  select * into cfg from public.captcha_config;
  if p_user is null or not coalesce(cfg.enabled, false) or cfg.site_key is null then return null; end if;
  select * into pass from public.captcha_passes where user_id = p_user;
  did := public.captcha_discord_id(p_user);
  if pass.passed_until is null or pass.passed_until < now() then
    if did is not null and exists (select 1 from public.captcha_flags f where f.discord_id = did and (f.until is null or f.until > now())) then
      return 'flagged';
    end if;
    if exists (select 1 from auth.users u where u.id = p_user and u.created_at > now() - interval '1 day') then
      return 'new_account';
    end if;
    if did is not null and to_regclass('public.dm_reports') is not null then
      execute 'select count(distinct reporter) from public.dm_reports where sender = $1 and created_at > now() - interval ''7 days'''
        into n using did;
      if n >= 2 then return 'reported'; end if;
    end if;
  end if;
  select per_10_min into lim from public.captcha_limits where action = p_action;
  if lim is not null then
    select count(*) into n from public.captcha_events e
     where e.user_id = p_user and e.action = p_action
       and e.at > greatest(now() - interval '10 minutes', coalesce(pass.passed_at, '-infinity'::timestamptz));
    if n >= lim then return 'too_fast'; end if;
  end if;
  return null;
end $$;

-- Stop the action with "captcha:required" when needed, else count it.
create or replace function public.captcha_gate(p_action text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); why text;
begin
  if me is null then return; end if;  -- the bot (service key)
  why := public.captcha_reason(me, p_action);
  if why is not null then
    raise exception 'captcha:required' using detail = why, hint = p_action;
  end if;
  insert into public.captcha_events (user_id, action) values (me, p_action);
  if random() < 0.01 then delete from public.captcha_events where at < now() - interval '2 days'; end if;
end $$;

create or replace function public.captcha_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.captcha_gate(tg_argv[0]);
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values ('dm_messages', 'message'), ('ad_submissions', 'trade_ad'),
                                 ('strategy_submissions', 'strategy'), ('advent_opens', 'advent'),
                                 ('dm_reports', 'report')) v(tbl, act)
  loop
    if to_regclass('public.' || r.tbl) is not null then
      execute format('drop trigger if exists captcha_gate on public.%I', r.tbl);
      execute format('create trigger captcha_gate before insert on public.%I for each row '
                     'execute function public.captcha_trigger(%L)', r.tbl, r.act);
    end if;
  end loop;
end $$;

-- For the site: is it on, and the (public) site key.
create or replace function public.captcha_site_key()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('enabled', c.enabled and c.site_key is not null, 'site_key', c.site_key) from public.captcha_config c
$$;

-- Called by the captcha-verify edge function (service key) after Cloudflare answered.
-- Returns 'passed', 'failed' or 'throttled' (more than 15 wrong answers in an hour).
create or replace function public.captcha_passed(p_user uuid, p_ok boolean)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare cfg record; fails integer; why text; out text;
begin
  if p_user is null then return 'failed'; end if;
  select count(*) into fails from public.captcha_log
   where user_id = p_user and outcome in ('failed', 'throttled') and at > now() - interval '1 hour';
  select * into cfg from public.captcha_config;
  why := public.captcha_reason(p_user, '');
  if fails >= 15 then out := 'throttled';
  elsif coalesce(p_ok, false) then
    out := 'passed';
    insert into public.captcha_passes (user_id, passed_at, passed_until)
    values (p_user, now(), now() + make_interval(mins => cfg.pass_minutes))
    on conflict (user_id) do update set passed_at = excluded.passed_at, passed_until = excluded.passed_until;
  else out := 'failed';
  end if;
  insert into public.captcha_log (user_id, discord_id, outcome, reason)
  values (p_user, public.captcha_discord_id(p_user), out, why);
  delete from public.captcha_log where at < now() - interval '30 days';
  return out;
end $$;

-- ── Owner tools (admin panel > Security) ─────────────────────────────────
create or replace function public.captcha_admin()
returns json language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  return json_build_object(
    'config', (select row_to_json(c) from public.captcha_config c),
    'limits', coalesce((select json_object_agg(action, per_10_min) from public.captcha_limits), '{}'::json),
    'tested', exists (select 1 from public.captcha_log l where l.user_id = auth.uid() and l.outcome = 'passed'
                      and l.at > now() - interval '30 minutes'),
    'week', coalesce((select json_object_agg(outcome, n) from (select outcome, count(*) as n from public.captcha_log
                      where at > now() - interval '7 days' group by outcome) x), '{}'::json),
    'log', coalesce((select json_agg(json_build_object('at', l.at, 'discord_id', l.discord_id, 'outcome', l.outcome, 'reason', l.reason)
                     order by l.at desc) from (select * from public.captcha_log order by at desc limit 40) l), '[]'::json),
    'flags', coalesce((select json_agg(json_build_object('discord_id', f.discord_id, 'reason', f.reason, 'until', f.until, 'at', f.at)
                       order by f.at desc) from public.captcha_flags f where f.until is null or f.until > now()), '[]'::json));
end $$;

-- Change the settings. Switching it on needs a captcha you solved yourself in
-- the last 30 minutes (the Test button), so a wrong key can't lock everyone out.
create or replace function public.captcha_admin_set(p_enabled boolean, p_site_key text, p_pass_minutes integer)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare key text := nullif(trim(coalesce(p_site_key, '')), '');
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  if key is not null and key !~ '^[0-9A-Za-z_-]{10,80}$' then raise exception 'captcha:bad_key'; end if;
  if coalesce(p_enabled, false) and not exists (
       select 1 from public.captcha_log l where l.user_id = auth.uid() and l.outcome = 'passed' and l.at > now() - interval '30 minutes') then
    raise exception 'captcha:test_first';
  end if;
  update public.captcha_config
     set enabled = coalesce(p_enabled, false) and key is not null, site_key = key,
         pass_minutes = least(greatest(coalesce(p_pass_minutes, pass_minutes), 5), 1440), updated_at = now()
   where id;
  return (select row_to_json(c) from public.captcha_config c);
end $$;

-- The Test button works before the captcha is switched on: the site key alone.
create or replace function public.captcha_admin_key()
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  return (select site_key from public.captcha_config);
end $$;

-- Flag (or unflag) a trader: they solve a captcha before each of these actions
-- (one solve counts for pass_minutes). p_hours null = until removed.
create or replace function public.captcha_flag(p_discord_id text, p_on boolean, p_reason text default null, p_hours integer default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  if p_discord_id is null or p_discord_id !~ '^[0-9]{15,22}$' then raise exception 'captcha:bad_id'; end if;
  if coalesce(p_on, true) then
    insert into public.captcha_flags (discord_id, reason, until, by_id)
    values (p_discord_id, left(p_reason, 200), case when p_hours is null then null else now() + make_interval(hours => least(greatest(p_hours, 1), 8760)) end,
            public.captcha_discord_id(auth.uid()))
    on conflict (discord_id) do update set reason = excluded.reason, until = excluded.until, by_id = excluded.by_id, at = now();
    -- a pass they already have doesn't skip it
    delete from public.captcha_passes p using auth.identities i
     where i.provider = 'discord' and i.provider_id = p_discord_id and p.user_id = i.user_id;
  else
    delete from public.captcha_flags where discord_id = p_discord_id;
  end if;
  return coalesce(p_on, true);
end $$;

do $$
declare f text;
begin
  revoke all on function public.captcha_site_key() from public;
  grant execute on function public.captcha_site_key() to anon, authenticated;
  foreach f in array array['captcha_admin()', 'captcha_admin_set(boolean,text,integer)', 'captcha_admin_key()',
                           'captcha_flag(text,boolean,text,integer)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['captcha_discord_id(uuid)', 'captcha_reason(uuid,text)', 'captcha_gate(text)', 'captcha_trigger()',
                           'captcha_passed(uuid,boolean)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
