-- Bloombot website: end-to-end encrypted messages (js/dm-crypto.js).
-- Run in the Supabase SQL editor (after dm-messages.sql and dm-filter.sql). Safe to run again.
--
-- * Each trader publishes a public key (dm_keys.pub). Their private key stays in their
--   browser; dm_keys.backup is it locked with a PIN only they know.
-- * Encrypted bodies look like "e1:<iv>.<ciphertext>". The server can't read them, so the
--   sender's browser runs the content filter first. Messages that aren't encrypted are
--   still filtered here.
-- * Reports of an encrypted message carry the text the reporter's browser reads.

create table if not exists public.dm_keys (
  discord_id text primary key check (discord_id ~ '^[0-9]{15,22}$'),
  pub        text not null check (char_length(pub) < 1000),
  backup     text check (char_length(backup) < 4000),
  updated_at timestamptz not null default now()
);
alter table public.dm_keys enable row level security;
revoke all on public.dm_keys from anon, authenticated, public;

create or replace function public.dm_my_key()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('pub', k.pub, 'backup', k.backup)
  from public.dm_keys k where k.discord_id = public.dm_require()
$$;

create or replace function public.dm_set_key(p_pub text, p_backup text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  if p_pub is null or p_pub !~ '"kty":"EC"' or char_length(p_pub) >= 1000 then raise exception 'dm:bad_key'; end if;
  insert into public.dm_keys (discord_id, pub, backup, updated_at) values (me, p_pub, p_backup, now())
  on conflict (discord_id) do update set pub = excluded.pub, backup = excluded.backup, updated_at = now();
  return true;
end $$;

create or replace function public.dm_pub_keys(p_ids text[])
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('id', k.discord_id, 'pub', k.pub)), '[]'::json)
  from public.dm_keys k where k.discord_id = any(p_ids[1:50])
$$;

create or replace function public.dm_send(p_to text, p_body text, p_image text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := public.dm_require();
  b text := public.dm_clean(p_body);
  img text := nullif(btrim(coalesce(p_image, '')), '');
  talked boolean;
  they_replied boolean;
  why text;
  sealed boolean;
  r public.dm_messages;
begin
  if p_to is null or p_to !~ '^[0-9]{15,22}$' then raise exception 'dm:bad_user'; end if;
  if p_to = me then raise exception 'dm:self'; end if;
  -- An end-to-end encrypted body ("e1:<iv>.<ciphertext>", sql/dm-e2ee.sql) is longer than its text,
  -- and the sender's browser filtered it before encrypting.
  sealed := b ~ '^e1:[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$';
  if char_length(b) > (case when sealed then 12000 else 2000 end) then raise exception 'dm:too_long'; end if;
  if char_length(b) = 0 and img is null then raise exception 'dm:empty'; end if;
  if img is not null then
    if img !~ ('^' || me || '/[0-9a-f-]{36}\.(webp|jpg)$') then raise exception 'dm:bad_image'; end if;
    if not exists (select 1 from storage.objects where bucket_id = 'dm-images' and name = img) then raise exception 'dm:bad_image'; end if;
    if exists (select 1 from public.dm_messages where image_path = img) then raise exception 'dm:bad_image'; end if;
  end if;
  if not exists (select 1 from public.profiles where discord_id::text = p_to) then raise exception 'dm:no_user'; end if;
  if exists (select 1 from public.dm_bans where discord_id = p_to) then raise exception 'dm:no_user'; end if;
  if exists (select 1 from public.dm_blocks where blocker = me and blocked = p_to) then raise exception 'dm:you_blocked'; end if;
  if exists (select 1 from public.dm_blocks where blocker = p_to and blocked = me) then raise exception 'dm:closed'; end if;

  -- One sender at a time, so the limits below can't be raced.
  perform pg_advisory_xact_lock(hashtext('dm:' || me));

  if (select count(*) from public.dm_messages where sender = me and created_at > now() - interval '10 seconds') >= 5
     or (select count(*) from public.dm_messages where sender = me and created_at > now() - interval '1 hour') >= 200
     or (select count(*) from public.dm_filtered where sender = me and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'dm:slow';
  end if;

  -- Content rules. Logged rather than raised, so the owner can see what was tried.
  -- A pasted login secret is never stored, not even in the log.
  if char_length(b) > 0 and not sealed then
    why := case when public.dm_has_secret(b) then 'secret'
                when public.dm_has_link(b) then 'link'
                when public.dm_bad_text(b) then 'bad_word' end;
    if why is not null then
      insert into public.dm_filtered (sender, recipient, reason, body)
      values (me, p_to, why, case when why = 'secret' then '[hidden: looked like a login cookie or token]' else b end);
      return json_build_object('error', why);
    end if;
  end if;

  select exists (select 1 from public.dm_messages where sender = p_to and recipient = me) into they_replied;
  select they_replied or exists (select 1 from public.dm_messages where sender = me and recipient = p_to) into talked;

  if not they_replied then
    if not coalesce((select allow_new from public.dm_settings where discord_id = p_to), true) then raise exception 'dm:closed'; end if;
    if coalesce((select verified_only from public.dm_settings where discord_id = p_to), false)
       and not public.dm_is_verified(me) then raise exception 'dm:verified_only'; end if;
    -- Until they answer, you can send 3 messages. Unsent ones still count, so
    -- send → unsend → send can't be used to keep pinging a stranger.
    if (select count(*) from public.dm_messages where sender = me and recipient = p_to) >= 3 then raise exception 'dm:wait_reply'; end if;
    -- No pictures from strangers: they unlock once the other person replies.
    if img is not null then raise exception 'dm:image_wait'; end if;
  end if;
  if not talked and (select count(distinct m.recipient) from public.dm_messages m
                     where m.sender = me and m.created_at > now() - interval '1 day'
                       and not exists (select 1 from public.dm_messages o where o.sender = m.recipient and o.recipient = me)) >= 15 then
    raise exception 'dm:new_limit';
  end if;
  if char_length(b) > 0 and exists (select 1 from public.dm_messages
            where sender = me and recipient = p_to and body = b and created_at > now() - interval '1 minute') then
    raise exception 'dm:duplicate';
  end if;

  insert into public.dm_messages (sender, recipient, body, image_path)
  values (me, p_to, b, img) returning * into r;
  return json_build_object('id', r.id, 'from_me', true, 'body', r.body, 'image_path', r.image_path,
                           'created_at', r.created_at, 'read_at', r.read_at, 'unsent', false);
end $$;

create or replace function public.dm_report_e2e(p_id bigint, p_reason text, p_note text default null, p_text text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := public.dm_require();
  why text := left(public.dm_clean(p_reason), 300);
  extra text := nullif(left(public.dm_clean(coalesce(p_note, '')), 500), '');
  m public.dm_messages;
begin
  if char_length(why) = 0 then raise exception 'dm:empty'; end if;
  select * into m from public.dm_messages where id = p_id and recipient = me and not unsent;
  if not found then raise exception 'dm:not_found'; end if;
  if (select count(*) from public.dm_reports where reporter = me and created_at > now() - interval '1 day') >= 10 then raise exception 'dm:slow'; end if;
  insert into public.dm_reports (reporter, message_id, reason, note, sender, body, image_path)
  -- An encrypted message: the reporter's browser sends what it reads, so moderators can see it.
  values (me, p_id, why, extra, m.sender,
          case when m.body like 'e1:%' then coalesce(nullif(left(public.dm_clean(coalesce(p_text, '')), 2000), ''), '[encrypted]') else m.body end,
          m.image_path)
  on conflict (reporter, message_id) do nothing;
  return true;
end $$;

do $$
declare f text;
begin
  foreach f in array array['dm_my_key()', 'dm_set_key(text,text)', 'dm_pub_keys(text[])', 'dm_report_e2e(bigint,text,text,text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
