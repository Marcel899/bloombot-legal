-- Log in with Roblox (run once in the Supabase SQL editor).
-- roblox_login_user(rid) finds the website login that owns a Roblox account:
--   1. the Discord login whose CURRENT verified Roblox account (latest verified row,
--      still shown as verified on the profile) is this Roblox id, else
--   2. else the login made with "Continue with Roblox" for it (app_metadata, which
--      only the server can set).
-- Never matches by username. Only the roblox-oauth edge function (service_role) can call it.

create or replace function public.roblox_login_user(rid bigint)
 returns uuid
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select coalesce(
    (select i.user_id
       from (select distinct on (v.discord_id) v.discord_id, v.roblox_id, v.id
               from public.roblox_verifications v
              where v.status = 'verified'
                and v.discord_id in (select w.discord_id from public.roblox_verifications w
                                      where w.roblox_id = rid and w.status = 'verified')
              order by v.discord_id, v.id desc) last
       join public.profiles p on p.discord_id = last.discord_id and p.roblox_verified
       join auth.identities i on i.provider = 'discord' and i.provider_id = last.discord_id
      where last.roblox_id = rid
      order by last.id desc
      limit 1),
    (select u.id from auth.users u
      where u.raw_app_meta_data ->> 'roblox_id' = rid::text
        and u.raw_app_meta_data ->> 'roblox_signup' = 'true'
      order by u.created_at
      limit 1)
  )
$function$;

revoke all on function public.roblox_login_user(bigint) from public, anon, authenticated;
grant execute on function public.roblox_login_user(bigint) to service_role;

-- Logins made with Roblox get a placeholder address (roblox-<id>@bloombot-gtd.vercel.app)
-- that nobody reads: never send alert or message emails to it.
create or replace function public.alert_email_of(p_user text)
 returns text
 language sql
 stable security definer
 set search_path to ''
as $function$
  select u.email::text from auth.identities i join auth.users u on u.id = i.user_id
  where i.provider = 'discord' and i.provider_id = p_user
    and u.email is not null and u.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and u.email !~* '^roblox-[0-9]+@bloombot-gtd\.vercel\.app$'
  order by u.created_at limit 1
$function$;

create or replace function public.dm_email_of(p_user text)
 returns text
 language sql
 stable security definer
 set search_path to ''
as $function$
  select u.email::text
  from auth.identities i join auth.users u on u.id = i.user_id
  where i.provider = 'discord' and i.provider_id = p_user
    and u.email is not null and u.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and u.email !~* '^roblox-[0-9]+@bloombot-gtd\.vercel\.app$'
  order by u.created_at
  limit 1
$function$;
