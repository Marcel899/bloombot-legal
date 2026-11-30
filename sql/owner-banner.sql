-- Bloombot website: the owner-only "Cosmic" profile banner and the Owner rank.
-- Run in the Supabase SQL editor. Safe to run again.
--
-- * Only site owners (public.is_site_owner()) can pick it, with the usual
--   "-weld" / "-studs" texture ending. Writes profile_banners like
--   set_my_banner and adv_set_banner.
-- * set_my_banner doesn't know "cosmic", so nobody else can save it there.

create or replace function public.owner_set_banner(b text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me text := public.my_discord_id();
begin
  if me is null then raise exception 'banner:login'; end if;
  if not coalesce(public.is_site_owner(), false) then raise exception 'banner:owner'; end if;
  if b is null or b !~ '^cosmic(-weld|-studs)?$' then raise exception 'banner:bad'; end if;
  execute format('insert into public.profile_banners (discord_id, banner) values (%L, %L) '
                 'on conflict (discord_id) do update set banner = excluded.banner', me, b);
  return b;
end $$;

revoke all on function public.owner_set_banner(text) from public, anon;
grant execute on function public.owner_set_banner(text) to authenticated;

-- Who the owners are (their Discord IDs only), so every visitor sees the Owner rank on
-- an owner's profile. Discord IDs are public anyway; nothing else is shared.
create or replace function public.site_owner_ids()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(discord_id::text order by discord_id::text), '{}') from public.site_owners
$$;
revoke all on function public.site_owner_ids() from public;
grant execute on function public.site_owner_ids() to anon, authenticated;
