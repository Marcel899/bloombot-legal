-- Bloombot website: direct messages between traders.
-- Run in the Supabase SQL editor, then run dm-filter.sql. Both are safe to run again.
--
-- Security model
--  * The tables have RLS on and NO policies, and anon/authenticated have no
--    table grants: nobody can read or write them through the REST API.
--  * Everything goes through SECURITY DEFINER functions that work out who
--    the caller is from their Discord login (auth.identities), never from
--    an argument the browser sends.
--  * Images live in a private bucket. You can upload only into your own
--    folder, and read only images from conversations you are part of.

-- ── Who is calling ────────────────────────────────────────────────────
create or replace function public.dm_me()
returns text language sql stable security definer set search_path = '' as $$
  select i.provider_id
  from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'discord'
  limit 1
$$;

-- ── Tables ────────────────────────────────────────────────────────────
create table if not exists public.dm_messages (
  id            bigint generated always as identity primary key,
  sender        text not null check (sender ~ '^[0-9]{15,22}$'),
  recipient     text not null check (recipient ~ '^[0-9]{15,22}$'),
  body          text not null default '' check (char_length(body) <= 2000),
  image_path    text check (image_path is null or image_path ~ '^[0-9]{15,22}/[0-9a-f-]{36}\.(webp|jpg)$'),
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  unsent        boolean not null default false,
  hidden_sender    boolean not null default false,
  hidden_recipient boolean not null default false,
  constraint dm_not_self check (sender <> recipient),
  constraint dm_has_content check (unsent or char_length(body) > 0 or image_path is not null)
);
create index if not exists dm_pair_idx on public.dm_messages (least(sender, recipient), greatest(sender, recipient), id desc);
create index if not exists dm_unread_idx on public.dm_messages (recipient) where read_at is null;
create index if not exists dm_sender_time_idx on public.dm_messages (sender, created_at desc);
create unique index if not exists dm_image_once on public.dm_messages (image_path) where image_path is not null;

create table if not exists public.dm_blocks (
  blocker    text not null,
  blocked    text not null,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create table if not exists public.dm_settings (
  discord_id text primary key,
  allow_new  boolean not null default true,   -- false: only people you already talk to
  updated_at timestamptz not null default now()
);

create table if not exists public.dm_reports (
  id          bigint generated always as identity primary key,
  reporter    text not null,
  message_id  bigint not null references public.dm_messages(id) on delete cascade,
  reason      text not null check (char_length(reason) between 1 and 300),
  created_at  timestamptz not null default now(),
  -- a copy, so a report still shows what was said after an unsend
  sender      text not null,
  body        text not null,
  image_path  text,
  unique (reporter, message_id)
);
-- Added with the owner's report queue. Safe to run again.
alter table public.dm_reports add column if not exists note text;
alter table public.dm_reports add column if not exists status text not null default 'open';
alter table public.dm_reports add column if not exists handled_at timestamptz;
do $$ begin
  alter table public.dm_reports add constraint dm_reports_status check (status in ('open', 'dismissed', 'actioned'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.dm_reports add constraint dm_reports_note check (note is null or char_length(note) <= 500);
exception when duplicate_object then null; end $$;
create index if not exists dm_reports_status_idx on public.dm_reports (status, id desc);
create index if not exists dm_reports_image_idx on public.dm_reports (image_path) where image_path is not null;

-- Messages the filter stopped (bad words or links), for the owner to review.
create table if not exists public.dm_filtered (
  id         bigint generated always as identity primary key,
  sender     text not null,
  recipient  text not null,
  reason     text not null,
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists dm_filtered_sender_idx on public.dm_filtered (sender, created_at desc);

-- Email alerts: on unless turned off in Message settings.
alter table public.dm_settings add column if not exists email_notify boolean not null default true;
-- Verified only: new chats only from traders with a verified Roblox account.
alter table public.dm_settings add column if not exists verified_only boolean not null default false;

-- Which unread messages someone was already emailed about.
create table if not exists public.dm_email_log (
  id         bigint generated always as identity primary key,
  recipient  text not null,
  sender     text not null,
  last_id    bigint not null,
  sent_at    timestamptz not null default now()
);
create index if not exists dm_email_log_pair_idx on public.dm_email_log (recipient, sender, sent_at desc);

create table if not exists public.dm_bans (
  discord_id text primary key,
  reason     text,
  created_at timestamptz not null default now()
);

alter table public.dm_messages enable row level security;
alter table public.dm_blocks   enable row level security;
alter table public.dm_settings enable row level security;
alter table public.dm_reports  enable row level security;
alter table public.dm_bans     enable row level security;
alter table public.dm_filtered enable row level security;
alter table public.dm_email_log enable row level security;
revoke all on public.dm_messages, public.dm_blocks, public.dm_settings, public.dm_reports, public.dm_bans, public.dm_filtered, public.dm_email_log from anon, authenticated, public;

-- ── Helpers ───────────────────────────────────────────────────────────
-- The caller's Discord ID, after checking they may use messages at all.
create or replace function public.dm_require()
returns text language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_me();
begin
  if me is null then raise exception 'dm:login'; end if;
  if exists (select 1 from public.dm_bans where discord_id = me) then raise exception 'dm:banned'; end if;
  if not exists (select 1 from public.profiles where discord_id::text = me) then raise exception 'dm:profile'; end if;
  return me;
end $$;

-- Strip invisible / control / direction-override characters and tidy whitespace.
create or replace function public.dm_clean(t text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
           regexp_replace(
             regexp_replace(coalesce(t, ''), '\r\n?', E'\n', 'g'),
             '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]', '', 'g'),
           '\n{4,}', E'\n\n\n', 'g'), E' \t\n')
$$;

-- Links are blocked, except Bloombot's own website and support server.
-- Catches the usual tricks too: "site . com", "site(dot)com", "www site",
-- full-width letters and dots ("ｅｖｉｌ．ｃｏｍ"), and look-alike domains that
-- only contain ours ("free-bloombot-gtd.vercel.app", "bloombot-gtd.vercel.app.evil.co").
-- js/messages.js has the same rule so the warning shows before sending.
create or replace function public.dm_has_link(t text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare s text := lower(translate(normalize(coalesce(t, ''), NFKC), '。｡︒․', '....'));
begin
  -- Our own links only count when nothing is glued on either side.
  s := regexp_replace(s, '(^|[^a-z0-9.@-])(https?://)?(www\.)?bloombot-gtd\.vercel\.app([/?#][^[:space:]]*)?(?=[.,!?)]*([[:space:]]|$))', '\1 ', 'g');
  s := regexp_replace(s, '(^|[^a-z0-9.@-])(https?://)?(www\.)?discord(app)?\.(gg|com/invite)/tguxfcjxwf(?=[.,!?)]*([[:space:]]|$))', '\1 ', 'g');
  return s ~ '[a-z][a-z0-9+.-]*://'
      or s ~ '\mwww[[:space:]]*\.[[:space:]]*[a-z0-9]'
      or s ~ '[a-z0-9-]\.(com|net|org|gg|io|xyz|ru|ly|tk|ml|ga|cf|gq|info|biz|cc|gl|eu|ws|su|vip|tv|uk|de|fr|ca|au|nl|pl|online|shop|store|site|app|dev|link|gift|gifts|click|top|club|live|codes|sh|gd|nu|co|me|to|us|ai|pw|lol|fun|win|zip|mov|icu|cam|sbs|cfd|cyou|rip|page|art|best|space|wtf|bio|pro|one|world|today|cloud|host|website|tech|games|fyi|ink|lat|bond|buzz|monster|rest|quest|beauty|hair|skin|mom|boo)\M'
      or s ~ '[a-z0-9-][[:space:]]*(\(dot\)|\[dot\]|\{dot\}|[[:space:]]dot[[:space:]])[[:space:]]*(com|net|org|gg|xyz|ru|io|co|me|app)\M'
      or s ~ '[a-z0-9-][[:space:]]+\.[[:space:]]*(com|net|org|gg|xyz|ru|io|co|me|app)\M'
      or s ~ '\m(discord|dsc)[[:space:]]*\.[[:space:]]*gg\M';
end $$;

-- Login secrets people get tricked into pasting: a Roblox .ROBLOSECURITY
-- cookie or a Discord token. These are never sent (or stored), to protect the
-- person typing them.
create or replace function public.dm_has_secret(t text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(t, '') ~* 'warning:-?do-?not-?share-?this'
      or coalesce(t, '') ~* '\.?roblosecurity[[:space:]]*[=:]'
      or coalesce(t, '') ~ '[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,}'
      or coalesce(t, '') ~ '\m[A-F0-9]{250,}\M'
$$;

-- Whether a trader has a verified Roblox account (shown publicly on profiles anyway).
create or replace function public.dm_is_verified(p_user text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.discord_id::text = p_user and coalesce(p.roblox_verified, false))
$$;

-- Used by the storage policies below.
create or replace function public.dm_upload_ok()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_me();
begin
  if me is null or exists (select 1 from public.dm_bans where discord_id = me) then return false; end if;
  if not exists (select 1 from public.profiles where discord_id::text = me) then return false; end if;
  -- at most 30 uploads an hour
  return (select count(*) from storage.objects o
          where o.bucket_id = 'dm-images' and o.name like me || '/%'
            and o.created_at > now() - interval '1 hour') < 30;
end $$;

create or replace function public.dm_can_see_image(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_name like public.dm_me() || '/%'
      or exists (select 1 from public.dm_messages m
                 where m.image_path = p_name and not m.unsent
                   and (m.sender = public.dm_me() or m.recipient = public.dm_me()))
      or (exists (select 1 from public.dm_reports r where r.image_path = p_name)
          and coalesce(public.is_site_owner(), false))
$$;

-- A reported picture is kept as evidence, even if the sender unsends it.
create or replace function public.dm_image_kept(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_reports r where r.image_path = p_name)
$$;

-- ── Sending ───────────────────────────────────────────────────────────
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

-- ── Reading ───────────────────────────────────────────────────────────
create or replace function public.dm_inbox()
returns table (other text, last_id bigint, last_body text, last_image boolean, last_from_me boolean, last_unsent boolean,
               last_at timestamptz, unread integer, name text, avatar text, roblox_name text, roblox_verified boolean,
               level integer, blocked boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me text := public.dm_require();
begin
  return query
  with mine as (
    select m.*, case when m.sender = me then m.recipient else m.sender end as o
    from public.dm_messages m
    where (m.sender = me and not m.hidden_sender) or (m.recipient = me and not m.hidden_recipient)
  ), last as (
    select distinct on (o) * from mine order by o, id desc
  )
  select l.o, l.id, left(l.body, 140), l.image_path is not null, l.sender = me, l.unsent, l.created_at,
         (select count(*)::int from mine u where u.o = l.o and u.recipient = me and u.read_at is null and not u.unsent),
         p.discord_name::text, p.discord_avatar::text, p.roblox_name::text, coalesce(p.roblox_verified, false)::boolean,
         p.level::int,
         exists (select 1 from public.dm_blocks k where k.blocker = me and k.blocked = l.o)
  from last l
  left join public.profiles p on p.discord_id::text = l.o
  order by l.id desc
  limit 100;
end $$;

create or replace function public.dm_thread(p_other text, p_before bigint default null, p_limit integer default 50)
returns table (id bigint, from_me boolean, body text, image_path text, created_at timestamptz, read_at timestamptz, unsent boolean)
language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  if p_other is null or p_other !~ '^[0-9]{15,22}$' then raise exception 'dm:bad_user'; end if;
  return query
  select m.id, m.sender = me,
         case when m.unsent then '' else m.body end,
         case when m.unsent then null else m.image_path end,
         m.created_at, m.read_at, m.unsent
  from public.dm_messages m
  where least(m.sender, m.recipient) = least(me, p_other) and greatest(m.sender, m.recipient) = greatest(me, p_other)
    and ((m.sender = me and not m.hidden_sender) or (m.recipient = me and not m.hidden_recipient))
    and (p_before is null or m.id < p_before)
  order by m.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
end $$;

-- New messages after an id, plus which of mine were read (for live updates).
-- Returns the OLDEST 100 after p_after, so a tab that was away for a while
-- catches up over a few polls instead of skipping the middle.
create or replace function public.dm_poll(p_other text, p_after bigint)
returns json language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  if p_other is null or p_other !~ '^[0-9]{15,22}$' then raise exception 'dm:bad_user'; end if;
  return json_build_object(
    'msgs', coalesce((select json_agg(t order by t.id) from (
               select m.id, m.sender = me as from_me,
                      case when m.unsent then '' else m.body end as body,
                      case when m.unsent then null else m.image_path end as image_path,
                      m.created_at, m.read_at, m.unsent
               from public.dm_messages m
               where least(m.sender, m.recipient) = least(me, p_other) and greatest(m.sender, m.recipient) = greatest(me, p_other)
                 and ((m.sender = me and not m.hidden_sender) or (m.recipient = me and not m.hidden_recipient))
                 and m.id > coalesce(p_after, 0)
               order by m.id
               limit 100) t), '[]'::json),
    'read_upto', (select max(m.id) from public.dm_messages m where m.sender = me and m.recipient = p_other and m.read_at is not null),
    'unsent', coalesce((select json_agg(m.id) from public.dm_messages m
                        where least(m.sender, m.recipient) = least(me, p_other) and greatest(m.sender, m.recipient) = greatest(me, p_other)
                          and m.unsent and m.id <= coalesce(p_after, 0)), '[]'::json));
end $$;

create or replace function public.dm_read(p_other text)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require(); n integer;
begin
  if p_other is null or p_other !~ '^[0-9]{15,22}$' then raise exception 'dm:bad_user'; end if;
  update public.dm_messages set read_at = now()
  where recipient = me and sender = p_other and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.dm_unread()
returns integer language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_me();
begin
  if me is null then return 0; end if;
  return (select count(*)::int from public.dm_messages m
          where m.recipient = me and m.read_at is null and not m.unsent and not m.hidden_recipient
            and not exists (select 1 from public.dm_blocks k where k.blocker = me and k.blocked = m.sender));
end $$;

-- ── Managing messages ─────────────────────────────────────────────────
-- Unsend one of your own messages for both people. Returns the image path so
-- the browser can delete the file from storage too.
create or replace function public.dm_unsend(p_id bigint)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require(); img text;
begin
  select image_path into img from public.dm_messages where id = p_id and sender = me and not unsent for update;
  if not found then raise exception 'dm:not_found'; end if;
  update public.dm_messages set unsent = true, body = '', image_path = null where id = p_id;
  if public.dm_image_kept(img) then return null; end if;
  return img;
end $$;

-- Hide a message (or a whole conversation) just for you.
create or replace function public.dm_hide(p_id bigint default null, p_other text default null)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require(); n integer := 0; k integer;
begin
  if p_id is null and p_other is null then raise exception 'dm:not_found'; end if;
  update public.dm_messages set hidden_sender = true
  where sender = me and (id = p_id or (p_id is null and recipient = p_other));
  get diagnostics k = row_count; n := n + k;
  update public.dm_messages set hidden_recipient = true, read_at = coalesce(read_at, now())
  where recipient = me and (id = p_id or (p_id is null and sender = p_other));
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

create or replace function public.dm_block(p_other text, p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  if p_other is null or p_other !~ '^[0-9]{15,22}$' or p_other = me then raise exception 'dm:bad_user'; end if;
  if p_on then
    insert into public.dm_blocks (blocker, blocked) values (me, p_other) on conflict do nothing;
  else
    delete from public.dm_blocks where blocker = me and blocked = p_other;
  end if;
  return p_on;
end $$;

drop function if exists public.dm_report(bigint, text);
create or replace function public.dm_report(p_id bigint, p_reason text, p_note text default null)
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
  values (me, p_id, why, extra, m.sender, m.body, m.image_path)
  on conflict (reporter, message_id) do nothing;
  return true;
end $$;

create or replace function public.dm_get_settings()
returns json language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  return json_build_object(
    'allow_new', coalesce((select allow_new from public.dm_settings where discord_id = me), true),
    'email_notify', coalesce((select email_notify from public.dm_settings where discord_id = me), true),
    'verified_only', coalesce((select verified_only from public.dm_settings where discord_id = me), false),
    'me_verified', public.dm_is_verified(me),
    'has_email', public.dm_email_of(me) is not null,
    'blocked', coalesce((select json_agg(json_build_object('id', k.blocked, 'name', p.discord_name, 'avatar', p.discord_avatar) order by k.created_at desc)
                         from public.dm_blocks k left join public.profiles p on p.discord_id::text = k.blocked
                         where k.blocker = me), '[]'::json));
end $$;

create or replace function public.dm_set_allow(p_allow boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  insert into public.dm_settings (discord_id, allow_new, updated_at) values (me, coalesce(p_allow, true), now())
  on conflict (discord_id) do update set allow_new = excluded.allow_new, updated_at = now();
  return coalesce(p_allow, true);
end $$;

create or replace function public.dm_set_verified(p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  insert into public.dm_settings (discord_id, verified_only, updated_at) values (me, coalesce(p_on, false), now())
  on conflict (discord_id) do update set verified_only = excluded.verified_only, updated_at = now();
  return coalesce(p_on, false);
end $$;

create or replace function public.dm_set_email(p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  insert into public.dm_settings (discord_id, email_notify, updated_at) values (me, coalesce(p_on, true), now())
  on conflict (discord_id) do update set email_notify = excluded.email_notify, updated_at = now();
  return coalesce(p_on, true);
end $$;

-- ── Email alerts (sent by the bot with the service key) ──────────────
-- The address of a Discord user's website login, or null.
create or replace function public.dm_email_of(p_user text)
returns text language sql stable security definer set search_path = '' as $$
  select u.email::text
  from auth.identities i join auth.users u on u.id = i.user_id
  where i.provider = 'discord' and i.provider_id = p_user
    and u.email is not null and u.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  order by u.created_at
  limit 1
$$;

-- Who should get an email now: messages unread for 2+ minutes, at most one
-- email per chat every 30 minutes and 10 a day per person, never for people
-- they blocked, and only when they left email alerts on.
create or replace function public.dm_email_queue(p_limit integer default 50)
returns table (recipient text, email text, sender text, sender_name text, sender_avatar text,
               sender_roblox text, sender_verified boolean, messages integer, last_id bigint)
language sql stable security definer set search_path = '' as $$
  with waiting as (
    select m.recipient as r, m.sender as s, count(*)::int as n, max(m.id) as top
    from public.dm_messages m
    where m.read_at is null and not m.unsent and not m.hidden_recipient
      and m.created_at < now() - interval '2 minutes'
      and m.created_at > now() - interval '1 day'
      and m.id > coalesce((select max(l.last_id) from public.dm_email_log l
                           where l.recipient = m.recipient and l.sender = m.sender), 0)
    group by m.recipient, m.sender
  )
  select w.r, public.dm_email_of(w.r), w.s, p.discord_name::text, p.discord_avatar::text,
         p.roblox_name::text, coalesce(p.roblox_verified, false)::boolean, w.n, w.top
  from waiting w
  left join public.profiles p on p.discord_id::text = w.s
  where coalesce((select st.email_notify from public.dm_settings st where st.discord_id = w.r), true)
    and public.dm_email_of(w.r) is not null
    and not exists (select 1 from public.dm_blocks k where k.blocker = w.r and k.blocked = w.s)
    and not exists (select 1 from public.dm_bans b where b.discord_id = w.s)
    and not exists (select 1 from public.dm_email_log l where l.recipient = w.r and l.sender = w.s
                    and l.sent_at > now() - interval '30 minutes')
    and (select count(*) from public.dm_email_log l where l.recipient = w.r
         and l.sent_at > now() - interval '1 day') < 10
  order by w.top
  limit greatest(1, least(coalesce(p_limit, 50), 200))
$$;

create or replace function public.dm_email_sent(p_recipient text, p_sender text, p_last_id bigint)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.dm_email_log where sent_at < now() - interval '30 days';
  insert into public.dm_email_log (recipient, sender, last_id) values (p_recipient, p_sender, p_last_id);
$$;

-- Can I message this person right now? Used to show the right note before typing.
create or replace function public.dm_can_message(p_other text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare me text := public.dm_require(); they_replied boolean;
begin
  if p_other is null or p_other !~ '^[0-9]{15,22}$' then return 'bad_user'; end if;
  if p_other = me then return 'self'; end if;
  if not exists (select 1 from public.profiles where discord_id::text = p_other)
     or exists (select 1 from public.dm_bans where discord_id = p_other) then return 'no_user'; end if;
  if exists (select 1 from public.dm_blocks where blocker = me and blocked = p_other) then return 'you_blocked'; end if;
  if exists (select 1 from public.dm_blocks where blocker = p_other and blocked = me) then return 'closed'; end if;
  select exists (select 1 from public.dm_messages where sender = p_other and recipient = me) into they_replied;
  if not they_replied then
    if not coalesce((select allow_new from public.dm_settings where discord_id = p_other), true) then return 'closed'; end if;
    if coalesce((select verified_only from public.dm_settings where discord_id = p_other), false)
       and not public.dm_is_verified(me) then return 'verified_only'; end if;
    if (select count(*) from public.dm_messages where sender = me and recipient = p_other) >= 3 then return 'wait_reply'; end if;
    return 'new';   -- can write; pictures unlock once they reply
  end if;
  return 'ok';
end $$;

-- ── Owner tools (checked with the existing is_site_owner()) ───────────
drop function if exists public.dm_admin_reports();
create or replace function public.dm_admin_reports(p_status text default 'open')
returns table (id bigint, message_id bigint, reporter text, reporter_name text, sender text, sender_name text,
               sender_avatar text, body text, image_path text, reason text, note text, status text,
               created_at timestamptz, handled_at timestamptz, sender_reports integer, sender_banned boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'dm:forbidden'; end if;
  return query
    select r.id, r.message_id, r.reporter, rp.discord_name::text, r.sender, sp.discord_name::text, sp.discord_avatar::text,
           r.body, r.image_path, r.reason, r.note, r.status, r.created_at, r.handled_at,
           (select count(*)::integer from public.dm_reports x where x.sender = r.sender),
           exists (select 1 from public.dm_bans b where b.discord_id = r.sender)
      from public.dm_reports r
      left join public.profiles rp on rp.discord_id::text = r.reporter
      left join public.profiles sp on sp.discord_id::text = r.sender
     where case when p_status = 'open' then r.status = 'open' else r.status <> 'open' end
     order by r.id desc limit 200;
end $$;

create or replace function public.dm_admin_open_count()
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'dm:forbidden'; end if;
  return (select count(*)::integer from public.dm_reports r where r.status = 'open');
end $$;

-- dismiss | reopen | ban (stops the sender messaging and closes every open report about them)
create or replace function public.dm_admin_resolve(p_id bigint, p_action text)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare rep public.dm_reports; n integer;
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'dm:forbidden'; end if;
  select * into rep from public.dm_reports r where r.id = p_id for update;
  if not found then raise exception 'dm:not_found'; end if;
  if p_action = 'dismiss' then
    update public.dm_reports r set status = 'dismissed', handled_at = now() where r.id = p_id;
  elsif p_action = 'reopen' then
    update public.dm_reports r set status = 'open', handled_at = null where r.id = p_id;
  elsif p_action = 'ban' then
    insert into public.dm_bans (discord_id, reason)
    values (rep.sender, left('Report #' || rep.id || ': ' || rep.reason, 300))
    on conflict (discord_id) do nothing;
    update public.dm_reports r set status = 'actioned', handled_at = now()
     where r.sender = rep.sender and (r.status = 'open' or r.id = p_id);
  else
    raise exception 'dm:bad_action';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

drop function if exists public.dm_admin_filtered();
create or replace function public.dm_admin_filtered()
returns table (id bigint, sender text, sender_name text, recipient text, recipient_name text, reason text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'dm:forbidden'; end if;
  return query select f.id, f.sender, sp.discord_name::text, f.recipient, rp.discord_name::text, f.reason, f.body, f.created_at
                 from public.dm_filtered f
                 left join public.profiles sp on sp.discord_id::text = f.sender
                 left join public.profiles rp on rp.discord_id::text = f.recipient
                order by f.id desc limit 200;
end $$;

create or replace function public.dm_admin_bans()
returns table (discord_id text, name text, avatar text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'dm:forbidden'; end if;
  return query select b.discord_id, p.discord_name::text, p.discord_avatar::text, b.reason, b.created_at
                 from public.dm_bans b left join public.profiles p on p.discord_id::text = b.discord_id
                order by b.created_at desc;
end $$;

create or replace function public.dm_admin_ban(p_user text, p_on boolean, p_reason text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'dm:forbidden'; end if;
  if p_on then
    insert into public.dm_bans (discord_id, reason) values (p_user, left(p_reason, 300))
    on conflict (discord_id) do update set reason = excluded.reason;
  else
    delete from public.dm_bans where discord_id = p_user;
  end if;
  return p_on;
end $$;

-- ── Function grants: logged-in users only ─────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'dm_me()', 'dm_require()', 'dm_clean(text)', 'dm_upload_ok()', 'dm_can_see_image(text)',
    'dm_send(text,text,text)', 'dm_inbox()', 'dm_thread(text,bigint,integer)', 'dm_poll(text,bigint)',
    'dm_read(text)', 'dm_unread()', 'dm_unsend(bigint)', 'dm_hide(bigint,text)', 'dm_block(text,boolean)',
    'dm_report(bigint,text,text)', 'dm_get_settings()', 'dm_set_allow(boolean)', 'dm_can_message(text)',
    'dm_admin_reports(text)', 'dm_admin_filtered()', 'dm_admin_ban(text,boolean,text)', 'dm_has_link(text)',
    'dm_set_email(boolean)', 'dm_image_kept(text)', 'dm_admin_open_count()', 'dm_admin_resolve(bigint,text)',
    'dm_admin_bans()', 'dm_has_secret(text)', 'dm_is_verified(text)', 'dm_set_verified(boolean)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- Email addresses never reach the browser: only the bot's service key can call these.
  foreach f in array array['dm_email_of(text)', 'dm_email_queue(integer)', 'dm_email_sent(text,text,bigint)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ── Live updates ──────────────────────────────────────────────────────
-- When a message is sent, read or unsent, both people get a nudge on their
-- own private Realtime topic "dm:<discord id>". The nudge has NO message text,
-- only which chat changed; the page then fetches through dm_poll / dm_inbox,
-- which check everything as before. Pages fall back to polling without it.
create or replace function public.dm_nudge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform realtime.send(jsonb_build_object('with', new.recipient), 'dm', 'dm:' || new.sender, true);
    perform realtime.send(jsonb_build_object('with', new.sender), 'dm', 'dm:' || new.recipient, true);
  exception when others then
    null;   -- live updates are a nice-to-have: never let them stop a message
  end;
  return null;
end $$;
revoke all on function public.dm_nudge() from public, anon, authenticated;

drop trigger if exists dm_nudge_insert on public.dm_messages;
drop trigger if exists dm_nudge_update on public.dm_messages;
create trigger dm_nudge_insert after insert on public.dm_messages
  for each row execute function public.dm_nudge();
create trigger dm_nudge_update after update on public.dm_messages
  for each row when (old.read_at is distinct from new.read_at or old.unsent is distinct from new.unsent)
  execute function public.dm_nudge();

-- Only you can listen on your own topic. Nobody gets a policy to send on it,
-- so nudges can only come from the trigger above.
do $$ begin
  drop policy if exists "dm nudges: own topic only" on realtime.messages;
  create policy "dm nudges: own topic only" on realtime.messages for select to authenticated
    using (realtime.messages.extension = 'broadcast' and (select realtime.topic()) = 'dm:' || public.dm_me());
exception when undefined_table or undefined_function or invalid_schema_name then
  raise notice 'Realtime authorization is not available in this project: messages will poll instead.';
end $$;

-- ── Image storage ─────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dm-images', 'dm-images', false, 3145728, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "dm images: upload own" on storage.objects;
drop policy if exists "dm images: read own chats" on storage.objects;
drop policy if exists "dm images: delete own" on storage.objects;

create policy "dm images: upload own" on storage.objects for insert to authenticated
with check (
  bucket_id = 'dm-images'
  and name ~ '^[0-9]{15,22}/[0-9a-f-]{36}\.(webp|jpg)$'
  and (storage.foldername(name))[1] = public.dm_me()
  and public.dm_upload_ok()
);

create policy "dm images: read own chats" on storage.objects for select to authenticated
using (bucket_id = 'dm-images' and public.dm_can_see_image(name));

create policy "dm images: delete own" on storage.objects for delete to authenticated
using (bucket_id = 'dm-images' and (storage.foldername(name))[1] = public.dm_me()
       and not public.dm_image_kept(name));
-- No update policy: files can't be swapped after a message is sent.
