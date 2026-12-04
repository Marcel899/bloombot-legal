-- Bloombot website: risk-based checks for suspicious activity. Run in the Supabase SQL
-- editor AFTER captcha.sql. Safe to run again.
--
-- Most traders never see a check. Each protected action has a tier (low, medium,
-- high, critical) and every attempt gets a risk score from server-side signals:
--   * the login session: is it still signed in, did the browser change mid-session
--     (a stolen login), was the login itself unusual (a burst of logins, a new
--     device, a brand-new Discord account), and is it an automated client;
--   * the trader: flagged by an owner, reported by others, account age, recent
--     security changes, failed captchas;
--   * speed: too many of one action in 10 minutes, or of everything in 2 minutes;
--   * the network: VPN / proxy / hosting / Tor and a busy shared IP. These come
--     from the risk-check edge function and are capped together at 25 points, so an
--     IP address alone is never enough for a check on the default setting.
-- The score decides: let it through, ask for a captcha (captcha.sql), ask to log
-- in again, or refuse for a while (hard hourly limits). Everything runs in the
-- database (triggers and wrappers around the site's functions), so changing what
-- the browser sends can't skip it. The bot (service key, no login) is never asked.
--
-- Deleting the account right after a security change (linked or unlinked login,
-- email change, message key reset, Roblox relink, notification change) or from a
-- session that looks taken over needs a fresh login AND a captcha.
--
-- Owners see flagged activity in the admin panel (Security), can end a trader's
-- sessions, and pick how strict it is. Traders get a DM (and email when they allow
-- emails) about security changes on their account: the bot sends risk_notices.
-- IP addresses are only kept hashed (with a per-site salt) plus a short prefix
-- (a.b.c.x) for owners; events are kept 90 days.

-- ── Settings ─────────────────────────────────────────────────────────────
create table if not exists public.risk_config (
  id             boolean primary key default true check (id),
  sensitivity    text not null default 'normal' check (sensitivity in ('relaxed', 'normal', 'strict')),
  reauth_minutes integer not null default 15 check (reauth_minutes between 5 and 1440),
  ip_lookup      boolean not null default true,
  salt           text not null default md5(random()::text || clock_timestamp()::text) || md5(random()::text),
  updated_at     timestamptz not null default now()
);
insert into public.risk_config (id) values (true) on conflict do nothing;
alter table public.risk_config enable row level security;
revoke all on public.risk_config from anon, authenticated, public;

-- Each protected action: tier, a hard hourly cap, and whether it changes security details.
create table if not exists public.risk_actions (
  action    text primary key,
  label     text not null,
  tier      text not null check (tier in ('low', 'medium', 'high', 'critical')),
  per_hour  integer check (per_hour is null or per_hour between 1 and 100000),
  is_change boolean not null default false
);
insert into public.risk_actions (action, label, tier, per_hour, is_change) values
  ('message',         'Messages',                'low',      300,  false),
  ('offer',           'Trade offers',            'low',      120,  false),
  ('vote',            'Strategy votes',          'low',      300,  false),
  ('alert',           'Price alerts',            'low',      120,  false),
  ('trade_ad_bump',   'Trade ad bumps',          'low',       30,  false),
  ('report',          'Message reports',         'medium',    30,  false),
  ('trade_ad',        'Trade ads',               'medium',    20,  false),
  ('strategy',        'Strategies',              'medium',    10,  false),
  ('advent',          'Advent doors',            'medium',    60,  false),
  ('reward',          'Reward claims',           'medium',    60,  false),
  ('profile',         'Profile and sign-up',     'medium',    30,  false),
  ('server_settings', 'Server dashboard',        'medium',    60,  false),
  ('sec_vault',       'Opening the message key', 'high',      60,  false),
  ('sec_alerts',      'Notification settings',   'high',      30,  true),
  ('sec_roblox',      'Roblox link',             'high',      10,  true),
  ('sec_key',         'Message key reset',       'high',       6,  true),
  ('delete_account',  'Account deletion',        'critical',   3,  false)
on conflict (action) do nothing;
alter table public.risk_actions enable row level security;
revoke all on public.risk_actions from anon, authenticated, public;

-- 10-minute limits for the new actions (captcha.sql holds the first five).
insert into public.captcha_limits (action, per_10_min) values
  ('offer', 15), ('vote', 40), ('alert', 20), ('trade_ad_bump', 5), ('reward', 15), ('profile', 6),
  ('server_settings', 15), ('sec_vault', 20), ('sec_alerts', 6), ('sec_roblox', 3), ('sec_key', 2),
  ('delete_account', 2)
on conflict (action) do nothing;

-- ── What we remember ─────────────────────────────────────────────────────
-- One row per login session (auth.sessions), filled at login and by risk-check.
create table if not exists public.risk_sessions (
  session_id   uuid primary key,
  user_id      uuid not null,
  created_at   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  device       text,             -- browser|os from the login request
  ua           text,
  ip_hash      text,
  ip_prefix    text,
  ip_kind      text check (ip_kind is null or ip_kind in ('residential', 'business', 'mobile', 'vpn', 'proxy', 'hosting', 'tor', 'unknown')),
  country      text,
  asn          text,
  fp           text,             -- browser fingerprint hash (risk-check); only ever adds risk
  fp_changed   boolean not null default false,
  device_changed boolean not null default false,
  checked_at   timestamptz,      -- risk-check ran for this session
  challenge    boolean not null default false,  -- unusual login: a captcha before anything else
  login_score  integer not null default 0,
  login_reasons text[] not null default '{}'
);
create index if not exists risk_sessions_user_idx on public.risk_sessions (user_id, created_at desc);
create index if not exists risk_sessions_ip_idx on public.risk_sessions (ip_hash, created_at desc);
create index if not exists risk_sessions_fp_idx on public.risk_sessions (fp) where fp is not null;

-- Devices, fingerprints and countries a trader used before ("is this new for them?").
create table if not exists public.risk_seen (
  user_id    uuid not null,
  kind       text not null check (kind in ('device', 'fp', 'country')),
  value      text not null,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  primary key (user_id, kind, value)
);

-- IP reputation from the lookup service, by hashed IP, for a day.
create table if not exists public.risk_ip_cache (
  ip_hash    text primary key,
  kind       text,
  country    text,
  asn        text,
  fetched_at timestamptz not null default now()
);

-- Everything flagged, plus security events (logins, linked logins, key resets...).
create table if not exists public.risk_events (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  discord_id text,
  session_id uuid,
  action     text not null,
  outcome    text not null check (outcome in ('allowed', 'captcha', 'reauth', 'blocked', 'event', 'challenged')),
  score      integer not null default 0,
  reasons    text[] not null default '{}',
  ip_prefix  text,
  device     text,
  detail     jsonb
);
create index if not exists risk_events_at_idx on public.risk_events (at desc);
create index if not exists risk_events_user_idx on public.risk_events (user_id, at desc);

-- Security notices the bot sends by DM (and email when allowed).
create table if not exists public.risk_notices (
  id         bigint generated always as identity primary key,
  discord_id text not null,
  kind       text not null,
  detail     jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists risk_notices_unsent_idx on public.risk_notices (id) where sent_at is null;

alter table public.risk_sessions enable row level security;
revoke all on public.risk_sessions from anon, authenticated, public;
alter table public.risk_seen enable row level security;
revoke all on public.risk_seen from anon, authenticated, public;
alter table public.risk_ip_cache enable row level security;
revoke all on public.risk_ip_cache from anon, authenticated, public;
alter table public.risk_events enable row level security;
revoke all on public.risk_events from anon, authenticated, public;
alter table public.risk_notices enable row level security;
revoke all on public.risk_notices from anon, authenticated, public;

-- ── Small helpers ────────────────────────────────────────────────────────
create or replace function public.risk_ip_hash(p_ip text)
returns text language sql stable security definer set search_path = '' as $$
  select case when coalesce(p_ip, '') = '' then null
              else md5((select c.salt from public.risk_config c) || '|' || p_ip) end
$$;

-- a.b.c.x for IPv4, the first three groups for IPv6: enough for an owner to compare, not to find someone.
create or replace function public.risk_ip_prefix(p_ip text)
returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_ip, '') = '' then null
              when p_ip ~ '^\d+\.\d+\.\d+\.\d+$' then regexp_replace(p_ip, '\.\d+$', '.x')
              when position(':' in p_ip) > 0 then array_to_string((string_to_array(p_ip, ':'))[1:3], ':') || ':x'
              else null end
$$;

-- browser|os from a User-Agent. Not the version: browsers update all the time.
create or replace function public.risk_device(p_ua text)
returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_ua, '') = '' then null else
    (case when p_ua ~* 'edg(e|a|ios)?/' then 'edge' when p_ua ~* 'opr/|opera' then 'opera'
          when p_ua ~* 'samsungbrowser' then 'samsung' when p_ua ~* 'firefox|fxios' then 'firefox'
          when p_ua ~* 'discord' then 'discord' when p_ua ~* 'crios|chrome|chromium' then 'chrome'
          when p_ua ~* 'safari' then 'safari' else 'other' end)
    || '|' ||
    (case when p_ua ~* 'android' then 'android' when p_ua ~* 'iphone|ipad|ipod' then 'ios'
          when p_ua ~* 'windows' then 'windows' when p_ua ~* 'cros' then 'chromeos'
          when p_ua ~* 'mac os|macintosh' then 'mac' when p_ua ~* 'linux' then 'linux' else 'other' end)
  end
$$;

-- Scripts and headless browsers announce themselves more often than not.
create or replace function public.risk_automated(p_ua text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_ua, '') = ''
      or p_ua ~* '(curl|wget|python|httpx|aiohttp|okhttp|go-http|java/|node-fetch|axios|undici|postman|insomnia|headlesschrome|phantomjs|selenium|puppeteer|playwright|scrapy|libwww)'
$$;

-- The request as PostgREST saw it.
create or replace function public.risk_request()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h json; ip text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  ip := trim(split_part(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-forwarded-for', h ->> 'x-real-ip', ''), ',', 1));
  return jsonb_build_object('ip', nullif(ip, ''), 'ua', left(h ->> 'user-agent', 300));
end $$;

-- When a Discord account was made, from its id.
create or replace function public.risk_discord_created(p_id text)
returns timestamptz language sql immutable set search_path = '' as $$
  select case when p_id ~ '^[0-9]{15,22}$'
              then to_timestamp(((p_id::numeric / 4194304)::bigint + 1420070400000) / 1000.0) end
$$;

create or replace function public.risk_discord_of(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select i.provider_id from auth.identities i where i.user_id = p_user and i.provider = 'discord' limit 1
$$;

create or replace function public.risk_log(p_user uuid, p_session uuid, p_action text, p_outcome text,
                                           p_score integer, p_reasons text[], p_ip_prefix text, p_device text,
                                           p_detail jsonb default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.risk_events (user_id, discord_id, session_id, action, outcome, score, reasons, ip_prefix, device, detail)
  values (p_user, public.risk_discord_of(p_user), p_session, p_action, p_outcome, coalesce(p_score, 0),
          coalesce(p_reasons, '{}'), p_ip_prefix, p_device, p_detail);
  if random() < 0.01 then
    delete from public.risk_events where at < now() - interval '90 days';
    delete from public.risk_sessions where last_seen < now() - interval '90 days';
    delete from public.risk_seen where last_seen < now() - interval '180 days';
    delete from public.risk_ip_cache where fetched_at < now() - interval '2 days';
    delete from public.risk_notices where created_at < now() - interval '30 days';
  end if;
end $$;

create or replace function public.risk_notice(p_user uuid, p_kind text, p_detail jsonb default '{}')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare did text := public.risk_discord_of(p_user);
begin
  if did is null then return; end if;
  -- one of a kind per trader per 10 minutes is plenty
  if exists (select 1 from public.risk_notices n where n.discord_id = did and n.kind = p_kind
             and n.created_at > now() - interval '10 minutes') then return; end if;
  insert into public.risk_notices (discord_id, kind, detail) values (did, p_kind, coalesce(p_detail, '{}'));
end $$;

create or replace function public.risk_mark_seen(p_user uuid, p_kind text, p_value text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare was_new boolean;
begin
  if p_user is null or coalesce(p_value, '') = '' then return false; end if;
  insert into public.risk_seen (user_id, kind, value) values (p_user, p_kind, p_value)
  on conflict (user_id, kind, value) do update set last_seen = now()
  returning (xmax = 0) into was_new;
  return was_new;
end $$;

-- ── The score ────────────────────────────────────────────────────────────
-- Score and reasons for p_user doing p_action from session p_session with this
-- User-Agent. need: null (go ahead), 'captcha', 'reauth' or 'blocked'.
create or replace function public.risk_assess(p_user uuid, p_action text, p_session uuid, p_ua text,
                                              p_auth_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cfg record; act record; ses record; pass record;
  did text := public.risk_discord_of(p_user);
  tier text; threshold integer; score integer := 0; vel integer := 0; ipscore integer := 0;
  reasons text[] := '{}'; need text := null; n integer; lim integer;
  dev text := public.risk_device(p_ua);
  pass_ok boolean; since timestamptz; hijack boolean := false; ended boolean := false;
  security_change boolean; created timestamptz;
begin
  select * into cfg from public.risk_config;
  select * into act from public.risk_actions where action = p_action;
  tier := coalesce(act.tier, 'low');
  threshold := (case tier when 'low' then 60 when 'medium' then 45 when 'high' then 30 else 20 end)
             + (case cfg.sensitivity when 'relaxed' then 15 when 'strict' then -15 else 0 end);

  select * into pass from public.captcha_passes where user_id = p_user;
  pass_ok := pass.passed_until is not null and pass.passed_until > now()
             and (tier <> 'critical' or pass.passed_at > now() - interval '10 minutes');
  since := greatest(now() - interval '10 minutes', coalesce(pass.passed_at, '-infinity'::timestamptz));

  -- hard hourly cap: no captcha gets past this
  if act.per_hour is not null then
    select count(*) into n from public.captcha_events e
     where e.user_id = p_user and e.action = p_action and e.at > now() - interval '1 hour';
    if n >= act.per_hour then
      return jsonb_build_object('need', 'blocked', 'score', 100, 'reasons', array['hourly_limit'], 'tier', tier,
                                'threshold', threshold, 'wait', 60);
    end if;
  end if;

  -- speed (counted since the last solved captcha)
  select per_10_min into lim from public.captcha_limits where action = p_action;
  if lim is not null then
    select count(*) into n from public.captcha_events e where e.user_id = p_user and e.action = p_action and e.at > since;
    if n >= lim then vel := vel + 100; reasons := reasons || 'too_fast'::text; end if;
  end if;
  select count(*) into n from public.captcha_events e
   where e.user_id = p_user and e.at > greatest(now() - interval '2 minutes', since);
  if n >= 60 then vel := vel + 60; reasons := reasons || 'burst'::text; end if;

  -- the trader
  if did is not null and exists (select 1 from public.captcha_flags f where f.discord_id = did and (f.until is null or f.until > now())) then
    score := score + 100; reasons := reasons || 'flagged'::text;
  end if;
  if did is not null and to_regclass('public.dm_reports') is not null then
    execute 'select count(distinct reporter) from public.dm_reports where sender = $1 and created_at > now() - interval ''7 days'''
      into n using did;
    if n >= 2 then score := score + 45; reasons := reasons || 'reported'::text; end if;
  end if;
  select u.created_at into created from auth.users u where u.id = p_user;
  if created > now() - interval '1 day' then score := score + 15; reasons := reasons || 'new_login'::text; end if;
  if did is not null then
    if public.risk_discord_created(did) > now() - interval '2 days' then score := score + 40; reasons := reasons || 'new_discord'::text;
    elsif public.risk_discord_created(did) > now() - interval '14 days' then score := score + 20; reasons := reasons || 'young_discord'::text;
    end if;
  end if;
  select count(*) into n from public.captcha_log l where l.user_id = p_user and l.outcome <> 'passed' and l.at > now() - interval '1 hour';
  if n >= 3 then score := score + 20; reasons := reasons || 'captcha_fails'::text; end if;
  security_change := exists (select 1 from public.risk_events e where e.user_id = p_user and e.outcome = 'event'
                              and e.action like 'sec:%' and e.at > now() - interval '24 hours');
  if security_change and tier in ('high', 'critical') then
    score := score + (case tier when 'critical' then 25 else 10 end); reasons := reasons || 'recent_security_change'::text;
  end if;
  select count(*) into n from auth.sessions s where s.user_id = p_user and s.created_at > now() - interval '1 hour';
  if n >= 5 then score := score + 25; reasons := reasons || 'login_burst'::text; end if;

  -- the client
  if p_ua is not null and public.risk_automated(p_ua) then score := score + 60; reasons := reasons || 'automated_client'::text; end if;

  -- the session
  if p_session is not null then
    if not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then
      ended := true; score := score + 40; reasons := reasons || 'session_ended'::text;
    end if;
    select * into ses from public.risk_sessions where session_id = p_session;
    if found then
      if ses.challenge then score := score + 50; reasons := reasons || 'unusual_login'::text; end if;
      if ses.device is not null and dev is not null and ses.device <> dev then
        hijack := true; score := score + 70; reasons := reasons || 'device_changed'::text;
        if not ses.device_changed then update public.risk_sessions set device_changed = true where session_id = p_session; end if;
      end if;
      if ses.fp_changed then hijack := true; score := score + 40; reasons := reasons || 'fingerprint_changed'::text; end if;
      if ses.checked_at is null and tier in ('high', 'critical') then score := score + 10; reasons := reasons || 'session_unchecked'::text; end if;
      if tier in ('high', 'critical') and ses.device is not null
         and exists (select 1 from public.risk_seen s where s.user_id = p_user and s.kind = 'device' and s.value <> ses.device
                     and s.first_seen < ses.created_at)
         and (select s.first_seen from public.risk_seen s where s.user_id = p_user and s.kind = 'device' and s.value = ses.device)
             > now() - interval '3 days' then
        score := score + 10; reasons := reasons || 'new_device'::text;
      end if;
      if ses.fp is not null then
        select count(distinct r.user_id) into n from public.risk_sessions r
         where r.fp = ses.fp and r.user_id <> p_user and r.created_at > now() - interval '7 days';
        if n >= 3 then score := score + 30; reasons := reasons || 'shared_device'::text; end if;
      end if;
      -- network: capped together, never enough alone
      ipscore := case ses.ip_kind when 'tor' then 25 when 'hosting' then 20 when 'vpn' then 15 when 'proxy' then 15 else 0 end;
      if ses.ip_kind in ('tor', 'hosting', 'vpn', 'proxy') then reasons := reasons || ('ip_' || ses.ip_kind); end if;
      if ses.ip_hash is not null then
        select count(distinct r.user_id) into n from public.risk_sessions r
         where r.ip_hash = ses.ip_hash and r.created_at > now() - interval '24 hours';
        if n >= 5 then ipscore := ipscore + 10; reasons := reasons || 'busy_ip'::text; end if;
      end if;
      score := score + least(ipscore, 25);
    else
      -- signed in before this was installed, or nothing recorded yet: start tracking from here
      insert into public.risk_sessions (session_id, user_id, device, ua)
      values (p_session, p_user, dev, left(p_ua, 300)) on conflict do nothing;
      if tier in ('high', 'critical') then score := score + 10; reasons := reasons || 'session_unchecked'::text; end if;
    end if;
  end if;

  -- decide
  if tier in ('high', 'critical') and (ended or hijack) then
    need := 'reauth';
  elsif tier = 'critical' and (security_change or score >= threshold)
        and (p_auth_at is null or p_auth_at < now() - make_interval(mins => cfg.reauth_minutes)) then
    need := 'reauth';
  elsif (case when pass_ok then vel else score + vel end) >= threshold
        and exists (select 1 from public.captcha_config c where c.enabled and c.site_key is not null) then
    need := 'captcha';  -- only while the captcha is switched on (Admin > Security); until then it's just logged
  end if;
  return jsonb_build_object('need', need, 'score', score + vel, 'reasons', reasons, 'tier', tier,
                            'threshold', threshold, 'passed', pass_ok);
end $$;

-- The latest sign-in (or two-step code) time in this login token.
create or replace function public.risk_auth_at()
returns timestamptz language sql stable set search_path = '' as $$
  select to_timestamp(max((a ->> 'timestamp')::bigint))
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
   where (a ->> 'timestamp') ~ '^[0-9]+$'
$$;

-- ── The gate every protected action goes through ─────────────────────────
create or replace function public.risk_gate(p_action text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); req jsonb; sid uuid; r jsonb; act record;
  outcome text; need text; ip_prefix text;
begin
  if me is null then return; end if;  -- the bot (service key)
  req := public.risk_request();
  begin sid := nullif(auth.jwt() ->> 'session_id', '')::uuid; exception when others then sid := null; end;
  r := public.risk_assess(me, p_action, sid, req ->> 'ua', public.risk_auth_at());
  need := r ->> 'need';
  ip_prefix := public.risk_ip_prefix(req ->> 'ip');
  outcome := coalesce(need, 'allowed');
  if need is not null or (r ->> 'score')::int >= 20 then
    perform public.risk_log(me, sid, p_action, outcome, (r ->> 'score')::int,
                            array(select jsonb_array_elements_text(r -> 'reasons')), ip_prefix, public.risk_device(req ->> 'ua'));
  end if;
  if need = 'blocked' then
    raise exception 'rate:limited' using detail = coalesce(r ->> 'wait', '60'), hint = p_action;
  elsif need = 'reauth' then
    raise exception 'reauth:required' using detail = array_to_string(array(select jsonb_array_elements_text(r -> 'reasons')), ','), hint = p_action;
  elsif need = 'captcha' then
    -- the site key rides along, so the site can open the check without asking for it first
    raise exception '%', trim('captcha:required ' || coalesce((select c.site_key from public.captcha_config c), ''))
      using detail = coalesce((select x from jsonb_array_elements_text(r -> 'reasons') x limit 1), 'check'), hint = p_action;
  end if;
  insert into public.captcha_events (user_id, action) values (me, p_action);
  if random() < 0.01 then delete from public.captcha_events where at < now() - interval '2 days'; end if;
  -- security details changed: remembered (it raises the bar for deleting the account) and the trader is told
  select * into act from public.risk_actions where action = p_action;
  if act.is_change then
    perform public.risk_log(me, sid, 'sec:' || p_action, 'event', 0, '{}', ip_prefix, public.risk_device(req ->> 'ua'));
    perform public.risk_notice(me, 'sec_' || p_action, jsonb_build_object('device', public.risk_device(req ->> 'ua')));
  elsif p_action = 'delete_account' then
    perform public.risk_log(me, sid, 'delete_account', 'event', (r ->> 'score')::int,
                            array(select jsonb_array_elements_text(r -> 'reasons')), ip_prefix, public.risk_device(req ->> 'ua'));
  end if;
  if sid is not null then
    update public.risk_sessions set last_seen = now() where session_id = sid and last_seen < now() - interval '5 minutes';
  end if;
end $$;

-- captcha.sql's gate (table triggers) and reason (captcha log) now use the score.
create or replace function public.captcha_gate(p_action text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.risk_gate(p_action);
end $$;

create or replace function public.captcha_reason(p_user uuid, p_action text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_user is null then return null; end if;
  r := public.risk_assess(p_user, coalesce(nullif(p_action, ''), 'message'), null, null, null);
  return (select x from jsonb_array_elements_text(r -> 'reasons') x limit 1);
end $$;

-- ── Logins and account changes (Supabase Auth tables) ────────────────────
-- Never stops a login: anything going wrong here is skipped.
create or replace function public.risk_on_login()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  j jsonb := to_jsonb(new); ua text := left(j ->> 'user_agent', 300); ip text := host((j ->> 'ip')::inet);
  dev text; did text; score integer := 0; reasons text[] := '{}'; n integer; first_login boolean; new_dev boolean;
begin
  begin
    dev := public.risk_device(ua);
    did := public.risk_discord_of(new.user_id);
    first_login := not exists (select 1 from public.risk_seen s where s.user_id = new.user_id and s.kind = 'device');
    new_dev := public.risk_mark_seen(new.user_id, 'device', dev);
    if new_dev and not first_login then score := score + 15; reasons := reasons || 'new_device'::text; end if;
    select count(*) into n from auth.sessions s where s.user_id = new.user_id and s.created_at > now() - interval '1 hour';
    if n >= 5 then score := score + 25; reasons := reasons || 'login_burst'::text; end if;
    if ip is not null then
      select count(distinct r.user_id) into n from public.risk_sessions r
       where r.ip_hash = public.risk_ip_hash(ip) and r.user_id <> new.user_id and r.created_at > now() - interval '24 hours';
      if n >= 4 then score := score + 10; reasons := reasons || 'busy_ip'::text; end if;
    end if;
    if public.risk_automated(ua) then score := score + 60; reasons := reasons || 'automated_client'::text; end if;
    if did is not null and public.risk_discord_created(did) > now() - interval '2 days' then
      score := score + 25; reasons := reasons || 'new_discord'::text;
    end if;
    if did is not null and exists (select 1 from public.captcha_flags f where f.discord_id = did and (f.until is null or f.until > now())) then
      score := score + 40; reasons := reasons || 'flagged'::text;
    end if;
    insert into public.risk_sessions (session_id, user_id, device, ua, ip_hash, ip_prefix, challenge, login_score, login_reasons)
    values (new.id, new.user_id, dev, ua, public.risk_ip_hash(ip), public.risk_ip_prefix(ip), score >= 40, score, reasons)
    on conflict (session_id) do nothing;
    perform public.risk_log(new.user_id, new.id, 'login', case when score >= 40 then 'challenged' else 'event' end,
                            score, reasons, public.risk_ip_prefix(ip), dev);
    if new_dev and not first_login then
      perform public.risk_notice(new.user_id, 'new_device', jsonb_build_object('device', dev));
    end if;
  exception when others then
    raise warning 'risk_on_login: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.risk_on_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; kind text; created timestamptz;
begin
  begin
    if tg_op = 'INSERT' then r := new; kind := 'sec:login_linked'; else r := old; kind := 'sec:login_unlinked'; end if;
    select u.created_at into created from auth.users u where u.id = r.user_id;
    -- the first login of a new account isn't a change
    if created is not null and created > now() - interval '2 minutes' and tg_op = 'INSERT' then return null; end if;
    if created is null then return null; end if;  -- the account itself is being deleted
    perform public.risk_log(r.user_id, null, kind, 'event', 0, '{}', null, null, jsonb_build_object('provider', r.provider));
    perform public.risk_notice(r.user_id, replace(kind, 'sec:', 'sec_'), jsonb_build_object('provider', r.provider));
  exception when others then
    raise warning 'risk_on_identity: %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public.risk_on_user_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.email is distinct from old.email and old.email is not null then
      perform public.risk_log(new.id, null, 'sec:email_changed', 'event', 0, '{}', null, null);
      perform public.risk_notice(new.id, 'sec_email', '{}');
    end if;
  exception when others then
    raise warning 'risk_on_user_change: %', sqlerrm;
  end;
  return null;
end $$;

-- Before the account goes: its Discord id is still readable (the identities go with it).
create or replace function public.risk_on_user_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare did text;
begin
  begin
    did := public.risk_discord_of(old.id);
    if did is not null then
      insert into public.risk_notices (discord_id, kind) values (did, 'account_deleted');
      insert into public.risk_events (user_id, discord_id, action, outcome) values (old.id, did, 'account_deleted', 'event');
    end if;
  exception when others then
    raise warning 'risk_on_user_delete: %', sqlerrm;
  end;
  return old;
end $$;

do $$
begin
  begin
    drop trigger if exists risk_on_login on auth.sessions;
    create trigger risk_on_login after insert on auth.sessions for each row execute function public.risk_on_login();
    drop trigger if exists risk_on_identity on auth.identities;
    create trigger risk_on_identity after insert or delete on auth.identities for each row execute function public.risk_on_identity();
    drop trigger if exists risk_on_user_change on auth.users;
    create trigger risk_on_user_change after update of email on auth.users for each row execute function public.risk_on_user_change();
    drop trigger if exists risk_on_user_delete on auth.users;
    create trigger risk_on_user_delete before delete on auth.users for each row execute function public.risk_on_user_delete();
  exception when insufficient_privilege then
    raise warning 'Could not add triggers to the auth tables (%): logins and linked logins are not tracked.', sqlerrm;
  end;
end $$;

-- ── Gating the site's own functions ──────────────────────────────────────
-- Each function is kept as <name>__risk (private) and replaced by one that runs
-- risk_gate first. Run again after re-running a file that redefines one of them:
-- it notices and wraps the new version.
create or replace function public.risk_wrap(p_fn text, p_action text)
returns text language plpgsql volatile set search_path = '' as $w$
declare fn oid; n integer; base text := p_fn || '__risk'; def text; ret text; secdef boolean; src text; args text; callargs text;
begin
  select count(*), min(p.oid) into n, fn from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = p_fn;
  if n = 0 then return p_fn || ': not found, skipped'; end if;
  if n > 1 then return p_fn || ': more than one version, skipped'; end if;
  select p.prosecdef, p.prosrc into secdef, src from pg_proc p where p.oid = fn;
  ret := pg_get_function_result(fn);
  if not secdef then return p_fn || ': not security definer, skipped'; end if;
  if ret ~* '^(setof |table\()' or ret in ('trigger', 'void') then return p_fn || ': returns ' || ret || ', skipped'; end if;
  args := pg_get_function_identity_arguments(fn);
  if position('-- risk_wrap' in src) = 0 then
    def := pg_get_functiondef(fn);
    def := regexp_replace(def, '^CREATE OR REPLACE FUNCTION public\.' || p_fn || '\(', 'CREATE OR REPLACE FUNCTION public.' || base || '(');
    if position('FUNCTION public.' || base || '(' in def) = 0 then return p_fn || ': could not copy, skipped'; end if;
    execute format('drop function if exists public.%I(%s)', base, args);
    execute def;
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', base, args);
  end if;
  select string_agg('$' || i, ', ') into callargs from generate_series(1, (select pronargs from pg_proc where oid = fn)) i;
  execute format($f$
    create or replace function public.%I(%s) returns %s
    language plpgsql volatile security definer set search_path = '' as $b$
    begin -- risk_wrap
      perform public.risk_gate(%L);
      return public.%I(%s);
    end $b$
    $f$, p_fn, pg_get_function_arguments(fn), ret, p_action, base, coalesce(callargs, ''));
  return p_fn || ': gated as ' || p_action;
end $w$;
revoke all on function public.risk_wrap(text, text) from public, anon, authenticated;

do $$
declare r record; msg text;
begin
  for r in select * from (values
      ('delete_my_account', 'delete_account'), ('roblox_verify_start', 'sec_roblox'), ('dm_set_key', 'sec_key'),
      ('dm_vault_open', 'sec_vault'), ('dm_set_email', 'sec_alerts'), ('dm_set_discord', 'sec_alerts'),
      ('dm_offer_send', 'offer'), ('dm_offer_respond', 'offer'), ('claim_xp_task', 'reward'),
      ('claim_giveaway_task', 'reward'), ('claim_weekly_quest', 'reward'), ('col_claim', 'reward'),
      ('adv_draw', 'reward'), ('st_vote', 'vote'), ('alert_set', 'alert'), ('bump_my_trade_ad', 'trade_ad_bump')
    ) v(fn, act)
  loop
    msg := public.risk_wrap(r.fn, r.act);
    raise notice '%', msg;
  end loop;
end $$;

-- Sign-up / profile changes and the server dashboard are table writes: triggers, like captcha.sql.
do $$
declare r record;
begin
  for r in select * from (values ('profile_updates', 'profile'), ('dash_updates', 'server_settings')) v(tbl, act)
  loop
    if to_regclass('public.' || r.tbl) is not null then
      execute format('drop trigger if exists captcha_gate on public.%I', r.tbl);
      execute format('create trigger captcha_gate before insert on public.%I for each row '
                     'execute function public.captcha_trigger(%L)', r.tbl, r.act);
    end if;
  end loop;
end $$;

-- ── For the risk-check edge function (service key) ───────────────────────
-- Records what the edge function saw for this session. Returns whether it should
-- look the IP up, and whether the site should ask for a captcha right away.
create or replace function public.risk_session_seen(p_user uuid, p_session uuid, p_ip text, p_ua text, p_fp text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  ses record; cache record; h text := public.risk_ip_hash(p_ip); dev text := public.risk_device(p_ua);
  v_fp text := case when p_fp ~ '^[0-9a-f]{16,64}$' then p_fp end; changed boolean := false;
begin
  if p_user is null or p_session is null then return jsonb_build_object('ok', false); end if;
  insert into public.risk_sessions (session_id, user_id, device, ua, ip_hash, ip_prefix)
  values (p_session, p_user, dev, left(p_ua, 300), h, public.risk_ip_prefix(p_ip))
  on conflict (session_id) do nothing;
  select * into ses from public.risk_sessions where session_id = p_session and user_id = p_user;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_fp is not null then
    if ses.fp is not null and ses.fp <> v_fp and not ses.fp_changed then
      changed := true;
      perform public.risk_log(p_user, p_session, 'fingerprint_changed', 'event', 40, array['fingerprint_changed'],
                              public.risk_ip_prefix(p_ip), dev);
    end if;
    perform public.risk_mark_seen(p_user, 'fp', v_fp);
  end if;
  select * into cache from public.risk_ip_cache where ip_hash = h and fetched_at > now() - interval '1 day';
  update public.risk_sessions
     set fp = coalesce(risk_sessions.fp, v_fp), fp_changed = risk_sessions.fp_changed or changed,
         ip_hash = coalesce(h, risk_sessions.ip_hash), ip_prefix = coalesce(public.risk_ip_prefix(p_ip), risk_sessions.ip_prefix),
         ip_kind = coalesce(cache.kind, risk_sessions.ip_kind), country = coalesce(cache.country, risk_sessions.country),
         asn = coalesce(cache.asn, risk_sessions.asn), checked_at = now(), last_seen = now()
   where session_id = p_session;
  if cache.country is not null then perform public.risk_mark_seen(p_user, 'country', cache.country); end if;
  return jsonb_build_object('ok', true,
    'lookup', h is not null and cache.ip_hash is null and (select c.ip_lookup from public.risk_config c),
    'challenge', ses.challenge and not exists (select 1 from public.captcha_passes p where p.user_id = p_user and p.passed_until > now()));
end $$;

-- Saves an IP lookup (the IP itself is only kept hashed) and applies it to the session.
create or replace function public.risk_ip_store(p_user uuid, p_session uuid, p_ip text, p_kind text, p_country text, p_asn text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h text := public.risk_ip_hash(p_ip); v_kind text := case when p_kind in ('residential', 'business', 'mobile', 'vpn', 'proxy', 'hosting', 'tor') then p_kind else 'unknown' end;
        v_cc text := upper(left(nullif(p_country, ''), 2)); new_country boolean := false; ses record; v_score integer; v_reasons text[];
begin
  if h is null then return jsonb_build_object('ok', false); end if;
  insert into public.risk_ip_cache (ip_hash, kind, country, asn) values (h, v_kind, v_cc, left(p_asn, 80))
  on conflict (ip_hash) do update set kind = excluded.kind, country = excluded.country, asn = excluded.asn, fetched_at = now();
  update public.risk_sessions set ip_kind = v_kind, country = v_cc, asn = left(p_asn, 80)
   where session_id = p_session and user_id = p_user and ip_hash = h
  returning * into ses;
  if not found then return jsonb_build_object('ok', true, 'challenge', false); end if;
  if v_cc is not null then
    if exists (select 1 from public.risk_seen s where s.user_id = p_user and s.kind = 'country') then
      new_country := public.risk_mark_seen(p_user, 'country', v_cc);
    else
      perform public.risk_mark_seen(p_user, 'country', v_cc);  -- the first one isn't "new"
    end if;
  end if;
  -- an unusual login from an anonymising network, or from a new country: check first
  v_score := ses.login_score; v_reasons := ses.login_reasons;
  if v_kind in ('tor', 'hosting', 'vpn', 'proxy') then
    v_score := v_score + (case v_kind when 'tor' then 25 when 'hosting' then 20 else 15 end); v_reasons := v_reasons || ('ip_' || v_kind);
  end if;
  if new_country then v_score := v_score + 15; v_reasons := v_reasons || 'new_country'::text; end if;
  if v_score >= 40 and not ses.challenge and ses.created_at > now() - interval '1 hour' then
    update public.risk_sessions set challenge = true, login_score = v_score, login_reasons = v_reasons where session_id = p_session;
    perform public.risk_log(p_user, p_session, 'login', 'challenged', v_score, v_reasons, ses.ip_prefix, ses.device);
  end if;
  return jsonb_build_object('ok', true, 'challenge', v_score >= 40 and ses.created_at > now() - interval '1 hour'
    and not exists (select 1 from public.captcha_passes p where p.user_id = p_user and p.passed_until > now()));
end $$;

-- A solved captcha also clears the "unusual login" check for that session.
create or replace function public.risk_captcha_cleared(p_user uuid, p_session uuid)
returns void language sql volatile security definer set search_path = '' as $$
  update public.risk_sessions set challenge = false where session_id = p_session and user_id = p_user and challenge
$$;

-- ── For the bot (service key) ────────────────────────────────────────────
create or replace function public.risk_notice_queue(p_limit integer default 50)
returns json language sql volatile security definer set search_path = '' as $$
  -- email only when the trader allows emails from Bloombot (message email setting), never for a deleted account
  select coalesce(json_agg(json_build_object('id', n.id, 'discord_id', n.discord_id, 'kind', n.kind, 'detail', n.detail,
                                             'created_at', n.created_at,
                                             'email', case when n.kind <> 'account_deleted'
                                                            and coalesce((select st.email_notify from public.dm_settings st where st.discord_id = n.discord_id), true)
                                                           then public.dm_email_of(n.discord_id) end) order by n.id), '[]'::json)
    from (select * from public.risk_notices where sent_at is null and created_at > now() - interval '2 days'
          order by id limit least(greatest(coalesce(p_limit, 50), 1), 200)) n
$$;

-- Marks one notice sent; true only the first time, so it's never sent twice.
create or replace function public.risk_notice_sent(p_id bigint)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.risk_notices set sent_at = now() where id = p_id and sent_at is null;
  return found;
end $$;

-- ── Owner tools (admin panel > Security) ─────────────────────────────────
create or replace function public.risk_admin(p_days integer default 7)
returns json language plpgsql stable security definer set search_path = '' as $$
declare d integer := least(greatest(coalesce(p_days, 7), 1), 90);
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  return json_build_object(
    'config', (select json_build_object('sensitivity', c.sensitivity, 'reauth_minutes', c.reauth_minutes, 'ip_lookup', c.ip_lookup) from public.risk_config c),
    'actions', (select json_agg(json_build_object('action', a.action, 'label', a.label, 'tier', a.tier, 'per_hour', a.per_hour,
                                                  'per_10_min', l.per_10_min) order by a.tier, a.label)
                from public.risk_actions a left join public.captcha_limits l on l.action = a.action),
    'counts', (select json_object_agg(outcome, n) from (select outcome, count(*) n from public.risk_events
               where at > now() - make_interval(days => d) group by outcome) x),
    'events', coalesce((select json_agg(json_build_object('at', e.at, 'discord_id', e.discord_id, 'action', e.action, 'outcome', e.outcome,
                                                          'score', e.score, 'reasons', e.reasons, 'ip', e.ip_prefix, 'device', e.device,
                                                          'detail', e.detail) order by e.at desc)
                        from (select * from public.risk_events where at > now() - make_interval(days => d)
                              and (outcome <> 'event' or action not in ('login')) order by at desc limit 300) e), '[]'::json),
    'users', coalesce((select json_agg(x order by x.top desc, x.flagged desc) from (
                select e.discord_id, max(e.score) top, count(*) filter (where e.outcome in ('captcha', 'reauth', 'blocked', 'challenged')) flagged,
                       (select array_agg(distinct rr) from public.risk_events e2, unnest(e2.reasons) rr
                         where e2.discord_id = e.discord_id and e2.at > now() - make_interval(days => d)) reasons,
                       max(e.at) last
                  from public.risk_events e
                 where e.at > now() - make_interval(days => d) and e.discord_id is not null and e.score >= 20
                 group by e.discord_id order by max(e.score) desc limit 30) x), '[]'::json),
    'logins', (select json_build_object('total', count(*), 'challenged', count(*) filter (where outcome = 'challenged'))
                 from public.risk_events where action = 'login' and at > now() - make_interval(days => d)));
end $$;

create or replace function public.risk_admin_set(p_sensitivity text, p_reauth_minutes integer, p_ip_lookup boolean)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  if p_sensitivity is not null and p_sensitivity not in ('relaxed', 'normal', 'strict') then raise exception 'risk:bad_setting'; end if;
  update public.risk_config
     set sensitivity = coalesce(p_sensitivity, sensitivity),
         reauth_minutes = least(greatest(coalesce(p_reauth_minutes, reauth_minutes), 5), 1440),
         ip_lookup = coalesce(p_ip_lookup, ip_lookup), updated_at = now()
   where id;
  return (select json_build_object('sensitivity', c.sensitivity, 'reauth_minutes', c.reauth_minutes, 'ip_lookup', c.ip_lookup) from public.risk_config c);
end $$;

-- Sign a trader out everywhere (a stolen login stops at its next refresh, within the hour).
create or replace function public.risk_end_sessions(p_discord_id text)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid; n integer;
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  if p_discord_id is null or p_discord_id !~ '^[0-9]{15,22}$' then raise exception 'captcha:bad_id'; end if;
  select i.user_id into uid from auth.identities i where i.provider = 'discord' and i.provider_id = p_discord_id limit 1;
  if uid is null then return 0; end if;
  delete from auth.sessions where user_id = uid;
  get diagnostics n = row_count;
  perform public.risk_log(uid, null, 'sessions_ended', 'event', 0, '{}', null, null,
                          jsonb_build_object('by', public.risk_discord_of(auth.uid()), 'sessions', n));
  perform public.risk_notice(uid, 'sessions_ended', '{}');
  return n;
end $$;

-- ── Keeping a record of stopped requests ─────────────────────────────────
-- A stopped request is rolled back, log row included. The site calls this right after
-- (js/captcha.js). It works the risk out again here, so it can't be used to fake a
-- flag, and logs at most once a minute per action. A script that skips it is still stopped.
create or replace function public.risk_report(p_action text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); req jsonb; sid uuid; r jsonb; need text;
begin
  if me is null or not exists (select 1 from public.risk_actions where action = p_action) then return null; end if;
  req := public.risk_request();
  begin sid := nullif(auth.jwt() ->> 'session_id', '')::uuid; exception when others then sid := null; end;
  r := public.risk_assess(me, p_action, sid, req ->> 'ua', public.risk_auth_at());
  need := r ->> 'need';
  if need is not null and not exists (select 1 from public.risk_events where user_id = me and action = p_action
                                      and outcome = need and at > now() - interval '1 minute') then
    perform public.risk_log(me, sid, p_action, need, (r ->> 'score')::int,
                            array(select jsonb_array_elements_text(r -> 'reasons')),
                            public.risk_ip_prefix(req ->> 'ip'), public.risk_device(req ->> 'ua'));
  end if;
  return need;
end $$;

-- ── Who may call what ────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['risk_admin(integer)', 'risk_admin_set(text,integer,boolean)', 'risk_end_sessions(text)', 'risk_report(text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['risk_ip_hash(text)', 'risk_request()', 'risk_discord_of(uuid)', 'risk_log(uuid,uuid,text,text,integer,text[],text,text,jsonb)',
                           'risk_notice(uuid,text,jsonb)', 'risk_mark_seen(uuid,text,text)', 'risk_assess(uuid,text,uuid,text,timestamptz)',
                           'risk_gate(text)', 'risk_on_login()', 'risk_on_identity()', 'risk_on_user_change()', 'risk_on_user_delete()',
                           'risk_session_seen(uuid,uuid,text,text,text)', 'risk_ip_store(uuid,uuid,text,text,text,text)',
                           'risk_captcha_cleared(uuid,uuid)', 'risk_notice_queue(integer)', 'risk_notice_sent(bigint)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['risk_session_seen(uuid,uuid,text,text,text)', 'risk_ip_store(uuid,uuid,text,text,text,text)',
                           'risk_captcha_cleared(uuid,uuid)', 'risk_notice_queue(integer)', 'risk_notice_sent(bigint)']
  loop
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
