-- Bloombot website: staff rank tag on profiles (Mod, Trial Mod, Lead Support, Support,
-- Strat Maker, Contributor). Run once in the Supabase SQL editor. Safe to run again.
-- A bot admin sets the rank in /admin -> User Management -> Access Roles; the bot fills
-- profiles.staff_rank. Keys match bot/staff_ranks.py and BB.STAFF_RANKS in js/app.js.
begin;
alter table public.profiles add column if not exists staff_rank text;
alter table public.profiles drop constraint if exists profiles_staff_rank_check;
alter table public.profiles add constraint profiles_staff_rank_check check (
  staff_rank is null or staff_rank in ('mod', 'trial_mod', 'lead_support', 'support', 'strat_maker', 'contributor'));
-- Only the bot (service key) writes it.
revoke insert (staff_rank), update (staff_rank) on public.profiles from anon, authenticated;
commit;

-- Website admin panel (admin.html -> Users -> a user -> Staff rank). Owner-only like every
-- admin_* call: shows on the profile right away and queues it for the bot, which saves
-- it so /level and the bot's own sync agree. Needs site-admin.sql. Empty rank = remove.
create or replace function public.admin_staff_rank(p_target text, p_rank text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  why text := public.admin_check('action set_staff_rank', true);
  t text := btrim(coalesce(p_target, ''));
  k text := nullif(btrim(coalesce(p_rank, '')), '');
  aid bigint;
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  if t !~ '^[0-9]{15,22}$' then return jsonb_build_object('error', 'bad id'); end if;
  if k is not null and k not in ('mod', 'trial_mod', 'lead_support', 'support', 'strat_maker', 'contributor') then
    return jsonb_build_object('error', 'unknown rank');
  end if;
  update public.profiles set staff_rank = k where discord_id = t;
  insert into public.admin_actions (kind, target, reason, payload, created_by)
  values ('set_staff_rank', t, k, '{}'::jsonb, public.my_discord_id()) returning id into aid;
  perform public.admin_log('set_staff_rank', t, jsonb_build_object('rank', k, 'action_id', aid));
  return jsonb_build_object('ok', true, 'id', aid);
end $$;
revoke execute on function public.admin_staff_rank(text, text) from public, anon;
grant execute on function public.admin_staff_rank(text, text) to authenticated;
