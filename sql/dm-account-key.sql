-- Bloombot website: message key stored in your account, no PIN (js/dm-crypto.js).
-- Run in the Supabase SQL editor after dm-e2ee.sql. Safe to run again.
--
-- * Your message key (the private half of dm_keys.pub) is saved in dm_keys.backup, locked
--   with an account key from dm_vault. Any device you're logged in on can open it: no PIN.
-- * The account key changes every 12 hours. Your browser re-locks the message key with the
--   new one, so old messages stay readable.
-- * The account key is only handed out to a login that is less than 12 hours old. After
--   that, you log in again to read encrypted messages. Nothing is kept on the device.
-- * A device that can't open your key gets a fresh one right away. Old keys are kept (your
--   locked key ring, and dm_pub_history for the public halves), so messages they locked
--   unlock again once the device that had them opens Messages. Nothing is deleted.
-- * Honest note: Bloombot's database now holds both the locked key and the account key, so
--   someone with full database access could read messages. Other users and anyone with a
--   stolen old login can't.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.dm_vault (
  discord_id text not null check (discord_id ~ '^[0-9]{15,22}$'),
  ver        int  not null,
  k          text not null check (char_length(k) < 100),
  created_at timestamptz not null default now(),
  primary key (discord_id, ver)
);
alter table public.dm_vault enable row level security;
revoke all on public.dm_vault from anon, authenticated, public;

create table if not exists public.dm_pub_history (
  discord_id text not null check (discord_id ~ '^[0-9]{15,22}$'),
  pub        text not null check (char_length(pub) < 1000),
  replaced_at timestamptz not null default now(),
  primary key (discord_id, pub)
);
alter table public.dm_pub_history enable row level security;
revoke all on public.dm_pub_history from anon, authenticated, public;

-- When the caller logged in (this login, not the last token refresh).
create or replace function public.dm_login_at()
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  sid text := auth.jwt() ->> 'session_id';
  t timestamptz;
begin
  if sid ~ '^[0-9a-f-]{36}$' then
    select s.created_at into t from auth.sessions s where s.id = sid::uuid and s.user_id = auth.uid();
  end if;
  if t is null then
    select to_timestamp(max((a ->> 'timestamp')::double precision)) into t
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where (a ->> 'timestamp') ~ '^[0-9.]+$';
  end if;
  return t;
end $$;

-- Everything a device needs to open the message key: the locked key, the account key
-- (a new one if the current one is 12 hours old), and older account keys still in use.
create or replace function public.dm_vault_open()
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := public.dm_require();
  login timestamptz := public.dm_login_at();
  cur public.dm_vault;
  k public.dm_keys;
begin
  if login is null or login < now() - interval '12 hours' then raise exception 'dm:relogin'; end if;
  perform pg_advisory_xact_lock(hashtext('dmv:' || me));
  select * into cur from public.dm_vault where discord_id = me order by ver desc limit 1;
  if not found or cur.created_at < now() - interval '12 hours' then
    insert into public.dm_vault (discord_id, ver, k)
    values (me, coalesce(cur.ver, 0) + 1, encode(extensions.gen_random_bytes(32), 'base64'))
    returning * into cur;
  end if;
  select * into k from public.dm_keys where discord_id = me;
  return json_build_object(
    'ver', cur.ver,
    'keys', (select json_object_agg(v.ver::text, v.k) from public.dm_vault v where v.discord_id = me),
    'until', login + interval '12 hours',
    'pub', k.pub,
    'backup', k.backup);
end $$;

-- Saving a key locked with account key N drops the account keys before N. Needs a login under 12 hours old.
create or replace function public.dm_set_key(p_pub text, p_backup text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := public.dm_require();
  kv int;
begin
  -- Swapping your key needs a fresh login too, so an old stolen login can't plant its own key.
  if coalesce(public.dm_login_at(), '-infinity') < now() - interval '12 hours' then raise exception 'dm:relogin'; end if;
  if p_pub is null or p_pub !~ '"kty":"EC"' or char_length(p_pub) >= 1000 or char_length(p_pub) < 60 then raise exception 'dm:bad_key'; end if;
  if p_backup is not null and char_length(p_backup) >= 4000 then raise exception 'dm:bad_key'; end if;
  begin kv := (p_backup::json ->> 'kv')::int; exception when others then kv := null; end;
  if kv is not null and not exists (select 1 from public.dm_vault where discord_id = me and ver = kv) then
    raise exception 'dm:bad_key';
  end if;
  -- the key being replaced: keep its public half so older messages can still be opened
  insert into public.dm_pub_history (discord_id, pub)
  select k.discord_id, k.pub from public.dm_keys k where k.discord_id = me and k.pub <> p_pub
  on conflict do nothing;
  delete from public.dm_pub_history h where h.discord_id = me and h.pub = p_pub;
  delete from public.dm_pub_history h where h.discord_id = me and h.pub not in
    (select x.pub from public.dm_pub_history x where x.discord_id = me order by x.replaced_at desc limit 20);
  insert into public.dm_keys (discord_id, pub, backup, updated_at) values (me, p_pub, p_backup, now())
  on conflict (discord_id) do update set pub = excluded.pub, backup = excluded.backup, updated_at = now();
  if kv is not null then delete from public.dm_vault where discord_id = me and ver < kv; end if;
  return true;
end $$;

-- Public keys of other traders, with the ones they used before (for older messages).
create or replace function public.dm_pub_keys(p_ids text[])
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('id', k.discord_id, 'pub', k.pub,
    'old', (select coalesce(json_agg(h.pub order by h.replaced_at desc), '[]'::json)
            from public.dm_pub_history h where h.discord_id = k.discord_id))), '[]'::json)
  from public.dm_keys k where k.discord_id = any(p_ids[1:50])
$$;

-- Deleting your account also drops your account keys.
create or replace function public.dm_vault_cleanup() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.dm_vault where discord_id = old.discord_id;
  delete from public.dm_pub_history where discord_id = old.discord_id;
  return old;
end $$;
drop trigger if exists dm_vault_cleanup on public.dm_keys;
create trigger dm_vault_cleanup after delete on public.dm_keys for each row execute function public.dm_vault_cleanup();

revoke all on function public.dm_login_at() from public, anon, authenticated;
revoke all on function public.dm_vault_cleanup() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['dm_vault_open()', 'dm_set_key(text,text)', 'dm_pub_keys(text[])']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
