-- Bloombot website: a Discord DM from Bloombot when someone messages you here.
-- Run in the Supabase SQL editor (after dm-messages.sql). Safe to run again.
--
-- Like the email alerts: messages unread for 1 minute, at most one DM per chat
-- every 15 minutes and 20 a day, never about someone you blocked or a banned
-- sender, and only while "Discord DM alerts" is on in Message settings. The DM
-- says who wrote and how many messages, never what they wrote.

alter table public.dm_settings add column if not exists discord_notify boolean not null default true;

create table if not exists public.dm_ping_log (
  recipient text not null,
  sender    text not null,
  last_id   bigint not null,
  sent_at   timestamptz not null default now()
);
create index if not exists dm_ping_log_idx on public.dm_ping_log (recipient, sender, sent_at desc);
alter table public.dm_ping_log enable row level security;
revoke all on public.dm_ping_log from anon, authenticated, public;

create or replace function public.dm_ping_queue(p_limit integer default 50)
returns table (recipient text, sender text, sender_name text, sender_avatar text,
               sender_roblox text, sender_verified boolean, messages integer, last_id bigint)
language sql stable security definer set search_path = '' as $$
  with waiting as (
    select m.recipient as r, m.sender as s, count(*)::int as n, max(m.id) as top
    from public.dm_messages m
    where m.read_at is null and not m.unsent and not m.hidden_recipient
      and m.created_at < now() - interval '1 minute'
      and m.created_at > now() - interval '1 day'
      and m.id > coalesce((select max(l.last_id) from public.dm_ping_log l
                           where l.recipient = m.recipient and l.sender = m.sender), 0)
    group by m.recipient, m.sender
  )
  select w.r, w.s, p.discord_name::text, p.discord_avatar::text,
         p.roblox_name::text, coalesce(p.roblox_verified, false)::boolean, w.n, w.top
  from waiting w
  left join public.profiles p on p.discord_id::text = w.s
  where coalesce((select st.discord_notify from public.dm_settings st where st.discord_id = w.r), true)
    and not exists (select 1 from public.dm_blocks k where k.blocker = w.r and k.blocked = w.s)
    and not exists (select 1 from public.dm_bans b where b.discord_id = w.s)
    and not exists (select 1 from public.dm_ping_log l where l.recipient = w.r and l.sender = w.s
                    and l.sent_at > now() - interval '15 minutes')
    and (select count(*) from public.dm_ping_log l where l.recipient = w.r
         and l.sent_at > now() - interval '1 day') < 20
  order by w.top
  limit greatest(1, least(coalesce(p_limit, 50), 200))
$$;

create or replace function public.dm_ping_sent(p_recipient text, p_sender text, p_last_id bigint)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.dm_ping_log where sent_at < now() - interval '30 days';
  insert into public.dm_ping_log (recipient, sender, last_id) values (p_recipient, p_sender, p_last_id);
$$;

create or replace function public.dm_get_discord()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select discord_notify from public.dm_settings where discord_id = public.dm_require()), true)
$$;

create or replace function public.dm_set_discord(p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.dm_require();
begin
  insert into public.dm_settings (discord_id, discord_notify, updated_at) values (me, coalesce(p_on, true), now())
  on conflict (discord_id) do update set discord_notify = excluded.discord_notify, updated_at = now();
  return coalesce(p_on, true);
end $$;

do $$
declare f text;
begin
  foreach f in array array['dm_ping_queue(integer)', 'dm_ping_sent(text,text,bigint)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['dm_get_discord()', 'dm_set_discord(boolean)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
