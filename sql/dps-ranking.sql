-- Bloombot website: the weekly DPS ranking (dps.html).
-- Run in the Supabase SQL editor. Safe to run again.
--
-- The bot works out the ranking every Saturday night (/dps) and copies it
-- here as one row. Anyone can read it; only the service key can write.

create table if not exists public.dps_ranking (
  id          smallint primary key default 1 check (id = 1),
  week        text not null,
  computed_at timestamptz not null,
  units       jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now()
);

create or replace function public.dps_ranking_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists dps_ranking_touch on public.dps_ranking;
create trigger dps_ranking_touch before insert or update on public.dps_ranking
  for each row execute function public.dps_ranking_touch();

alter table public.dps_ranking enable row level security;
revoke all on public.dps_ranking from anon, authenticated, public;
grant select on public.dps_ranking to anon, authenticated;
grant all on public.dps_ranking to service_role;

drop policy if exists dps_ranking_read on public.dps_ranking;
create policy dps_ranking_read on public.dps_ranking for select to anon, authenticated using (true);
