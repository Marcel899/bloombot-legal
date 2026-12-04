-- Bloombot website: the queues the website writes to directly can't be sent in
-- someone else's name. Run in the Supabase SQL editor. Safe to run again.
--
-- The site inserts rows into dash_updates (server dashboard), profile_updates,
-- strategy_submissions and ad_submissions, and the bot acts on each row as the
-- person in its discord_id column (for the dashboard it checks that person is a
-- server admin). This trigger fills discord_id from the logged-in account on
-- every insert from the website, and stops it being changed later, whatever the
-- table's row-level policies allow. The bot uses the service key and isn't affected.

create or replace function public.queue_owner_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- current_user is the API role here (the function is not security definer).
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.discord_id := public.my_discord_id();
    if new.discord_id is null then
      raise exception 'Connect your Discord account first.' using errcode = '42501';
    end if;
    new.status := 'pending';
  else
    new.discord_id := old.discord_id;
  end if;
  return new;
end $$;

revoke all on function public.queue_owner_guard() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['dash_updates', 'profile_updates', 'strategy_submissions', 'ad_submissions']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists queue_owner_guard on public.%I', t);
      execute format('create trigger queue_owner_guard before insert or update on public.%I '
                     'for each row execute function public.queue_owner_guard()', t);
    end if;
  end loop;
end $$;

-- Check: public tables without row-level security. Anyone with the website's
-- public key could read or change these. This should return no rows.
select c.relname as table_without_rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
 order by 1;
