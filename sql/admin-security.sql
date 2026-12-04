-- Bloombot website: admin panel security. Run in the Supabase SQL editor. Safe to run again.
--
-- * Two-step verification for site owners (Supabase MFA, an authenticator app).
--   Once an owner has set it up, public.is_site_owner() is only true for them
--   with a session that entered a code in the last 12 hours. Every owner-only
--   function and RLS policy goes through is_site_owner(), so all of them follow.
--   With "require" on (admin panel > Security), owners without it are refused too.
-- * The original is_site_owner() is kept as is_site_owner_base(): "is this login
--   an owner at all", used only to show the owner menu link and rank.
-- * Admin panel sign-ins are logged (time, two-step or not, IP, browser) so an
--   owner can spot one that wasn't them. Kept 90 days.
--
-- Locked out (lost phone)? Supabase dashboard > Authentication > Users > your
-- user > remove the MFA factor, or: delete from auth.mfa_factors where user_id = '<id>';

create table if not exists public.admin_security (
  id          boolean primary key default true check (id),
  require_mfa boolean not null default false,
  fresh_hours integer not null default 12 check (fresh_hours between 1 and 168),
  updated_at  timestamptz not null default now()
);
insert into public.admin_security (id) values (true) on conflict do nothing;
alter table public.admin_security enable row level security;
revoke all on public.admin_security from anon, authenticated, public;

-- Keep the original owner check under a new name, once. Copied (not renamed) so
-- is_site_owner() keeps its identity and every policy using it gets the new rule.
do $$
declare def text;
begin
  if to_regprocedure('public.is_site_owner_base()') is null then
    if to_regprocedure('public.is_site_owner()') is null then
      raise exception 'public.is_site_owner() is missing: run the site''s base SQL first';
    end if;
    def := pg_get_functiondef('public.is_site_owner()'::regprocedure);
    def := regexp_replace(def, 'FUNCTION public\.is_site_owner\(\)', 'FUNCTION public.is_site_owner_base()');
    execute def;
  end if;
end $$;

-- Does this login have a verified authenticator?
create or replace function public.owner_has_mfa()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;

-- Did this session enter an authenticator code recently enough?
create or replace function public.owner_mfa_fresh()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
        where a ->> 'method' in ('totp', 'mfa/totp')
          and (a ->> 'timestamp') ~ '^[0-9]+$'
          and to_timestamp((a ->> 'timestamp')::bigint)
              > now() - make_interval(hours => (select s.fresh_hours from public.admin_security s))
     )
$$;

create or replace function public.owner_mfa_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select case when public.owner_has_mfa() then public.owner_mfa_fresh()
              else not coalesce((select s.require_mfa from public.admin_security s), false) end
$$;

-- The owner check every owner-only function and policy uses.
create or replace function public.is_site_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_site_owner_base(), false) and public.owner_mfa_ok()
$$;

-- The admin panel's functions (admin_*, site-admin.sql) all start with
-- public.admin_check(...), which answers null or a reason. Wrap it the same way:
-- the original is kept as admin_check_base(), and an owner whose two-step isn't
-- done gets 'two-step needed'. Arguments and defaults are copied as they are.
do $wrap$
declare fn oid; n integer; def text;
begin
  select count(*), min(p.oid) into n, fn from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'admin_check';
  if n = 0 then raise notice 'public.admin_check() not found: admin panel functions not wrapped'; return; end if;
  if n > 1 then raise exception 'more than one public.admin_check(): wrap them by hand'; end if;
  if pg_get_function_result(fn) <> 'text' then raise exception 'public.admin_check() does not return text'; end if;
  if to_regproc('public.admin_check_base') is null then
    def := regexp_replace(pg_get_functiondef(fn), 'FUNCTION public\.admin_check\(', 'FUNCTION public.admin_check_base(');
    execute def;
  end if;
  execute format($f$
    create or replace function public.admin_check(%s)
    returns text language plpgsql volatile security definer set search_path = '' as $b$
    declare why text;
    begin
      why := public.admin_check_base(%s);
      -- (the original may call is_site_owner() itself and say 'not an owner')
      if not public.owner_mfa_ok()
         and (why is null or (why = 'not an owner' and coalesce(public.is_site_owner_base(), false))) then
        why := 'two-step needed';
      end if;
      return why;
    end $b$
    $f$,
    pg_get_function_arguments(fn),
    (select string_agg('$' || i, ', ') from generate_series(1, (select pronargs from pg_proc where oid = fn)) i));
  execute format('revoke all on function public.admin_check_base(%s) from public, anon, authenticated',
                 pg_get_function_identity_arguments(fn));
end $wrap$;

-- Owner at all (menu link, Owner rank on your own profile). Grants nothing.
create or replace function public.am_site_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_site_owner_base(), false)
$$;

-- What the admin panel needs before it asks for anything else.
create or replace function public.owner_security()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'owner', coalesce(public.is_site_owner_base(), false),
    'mfa', public.owner_has_mfa(),
    'fresh', public.owner_mfa_fresh(),
    'ok', coalesce(public.is_site_owner_base(), false) and public.owner_mfa_ok(),
    'required', s.require_mfa,
    'fresh_hours', s.fresh_hours)
  from public.admin_security s
$$;

-- Turn "two-step required for every owner" on or off. Only with two-step set
-- up on your own account, so nobody switches it on and locks themselves out.
create or replace function public.owner_require_mfa(p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  if coalesce(p_on, false) and not public.owner_has_mfa() then raise exception 'admin:mfa_first'; end if;
  update public.admin_security set require_mfa = coalesce(p_on, false), updated_at = now() where id;
  return coalesce(p_on, false);
end $$;

-- ── Sign-in log ───────────────────────────────────────────────────────────
create table if not exists public.admin_access_log (
  id         bigint generated always as identity primary key,
  discord_id text,
  user_id    uuid,
  at         timestamptz not null default now(),
  aal        text,
  ip         text,
  agent      text
);
create index if not exists admin_access_log_at_idx on public.admin_access_log (at desc);
alter table public.admin_access_log enable row level security;
revoke all on public.admin_access_log from anon, authenticated, public;

-- The admin panel calls this once it has let an owner in.
create or replace function public.admin_seen()
returns void language plpgsql volatile security definer set search_path = '' as $$
declare h json; fwd text;
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  fwd := coalesce(h ->> 'x-forwarded-for', h ->> 'x-real-ip', '');
  insert into public.admin_access_log (discord_id, user_id, aal, ip, agent)
  values ((select i.provider_id from auth.identities i where i.user_id = auth.uid() and i.provider = 'discord' limit 1),
          auth.uid(), auth.jwt() ->> 'aal', left(trim(split_part(fwd, ',', 1)), 64), left(h ->> 'user-agent', 200));
  delete from public.admin_access_log where at < now() - interval '90 days';
end $$;

create or replace function public.admin_access_list()
returns json language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_site_owner() then raise exception 'admin:forbidden'; end if;
  return coalesce((select json_agg(json_build_object('at', l.at, 'discord_id', l.discord_id, 'aal', l.aal,
                                                     'ip', l.ip, 'agent', l.agent) order by l.at desc)
                   from (select * from public.admin_access_log order by at desc limit 30) l), '[]'::json);
end $$;

do $$
declare f text;
begin
  -- RLS policies may call is_site_owner() for logged-out visitors too: keep it open to anon.
  foreach f in array array['is_site_owner()', 'am_site_owner()']
  loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['owner_security()', 'owner_require_mfa(boolean)', 'admin_seen()', 'admin_access_list()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['is_site_owner_base()', 'owner_has_mfa()', 'owner_mfa_fresh()', 'owner_mfa_ok()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
