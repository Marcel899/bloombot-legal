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
