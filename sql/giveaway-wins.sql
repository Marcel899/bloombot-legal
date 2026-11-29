-- Bloombot website: tell giveaway winners they won.
-- Run in the Supabase SQL editor. Safe to run again.
--
-- * Picking a winner on the website (gw_admin_draw, or a reroll) saves a row
--   here through a trigger on public.giveaways, so the draw itself is untouched.
-- * The bot adds rows for Discord giveaways too (source 'discord').
-- * The bot DMs each new web winner and the owner, and posts in the mod log
--   (notified = true once done). The winner also sees a "You won" popup on the
--   website the next time they open it (seen = true once closed).
-- * RLS on, no grants: the site goes through the functions below, the bot uses
--   the service key.

create table if not exists public.giveaway_wins (
  id           bigint generated always as identity primary key,
  source       text not null default 'web' check (source in ('web', 'discord')),
  giveaway_id  text not null,
  discord_id   text not null check (discord_id ~ '^[0-9]{15,22}$'),
  prize        text not null default '',
  image_url    text,
  entries      integer,
  where_text   text,                                -- e.g. the Discord server's name
  won_at       timestamptz not null default now(),
  notified     boolean not null default false,      -- bot sent the DMs and mod log
  seen         boolean not null default false,      -- winner closed the popup on the website
  replaced     boolean not null default false,      -- rerolled to someone else
  unique (source, giveaway_id, discord_id)
);
create index if not exists giveaway_wins_notify_idx on public.giveaway_wins (won_at) where not notified;
create index if not exists giveaway_wins_user_idx on public.giveaway_wins (discord_id) where not seen;
alter table public.giveaway_wins enable row level security;
revoke all on public.giveaway_wins from anon, authenticated, public;

create or replace function public.gw_win_me()
returns text language sql stable security definer set search_path = '' as $$
  select i.provider_id from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'discord'
  limit 1
$$;

-- A website giveaway got a (new) winner: save it. Columns are read through
-- jsonb so this never breaks the draw, whatever the giveaways table holds.
create or replace function public.gw_win_saved()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  j jsonb := to_jsonb(new);
  w text := nullif(j->>'winner_id', '');
  was text;
begin
  if tg_op = 'UPDATE' then was := nullif(to_jsonb(old)->>'winner_id', ''); end if;
  if w is null or w is not distinct from was or w !~ '^[0-9]{15,22}$' then return new; end if;
  begin
    -- a reroll: the earlier winner's popup must not show any more
    update public.giveaway_wins set replaced = true, seen = true
     where source = 'web' and giveaway_id = j->>'id' and discord_id <> w;
    insert into public.giveaway_wins (source, giveaway_id, discord_id, prize, image_url)
    values ('web', j->>'id', w, coalesce(j->>'title', ''), nullif(j->>'image_url', ''))
    on conflict (source, giveaway_id, discord_id)
      do update set replaced = false, seen = false, notified = false, won_at = now();
  exception when others then
    raise warning 'gw_win_saved: %', sqlerrm;  -- never stop the draw
  end;
  return new;
end $$;
drop trigger if exists gw_win_saved on public.giveaways;
create trigger gw_win_saved after insert or update on public.giveaways
  for each row execute function public.gw_win_saved();

-- Your wins you haven't seen yet (newest first), for the popup.
create or replace function public.gw_my_wins()
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object(
           'id', w.id, 'source', w.source, 'prize', w.prize, 'image_url', w.image_url,
           'entries', w.entries, 'where', w.where_text, 'won_at', w.won_at) order by w.won_at desc), '[]'::json)
  from public.giveaway_wins w
  where w.discord_id = public.gw_win_me() and not w.seen and not w.replaced
    and w.won_at > now() - interval '30 days'
$$;

-- Closed the popup: don't show these again.
create or replace function public.gw_wins_seen(p_ids bigint[])
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer;
begin
  update public.giveaway_wins set seen = true
   where id = any(p_ids) and discord_id = public.gw_win_me();
  get diagnostics n = row_count;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['gw_my_wins()', 'gw_wins_seen(bigint[])']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['gw_win_me()', 'gw_win_saved()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
