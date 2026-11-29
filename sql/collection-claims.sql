-- Bloombot website: collection rank claims that stay claimed after a reload.
-- Run in the Supabase SQL editor (after the collection ranks SQL). Safe to run again.
--
-- * col_my_claims(): your colv1-7 / colc1-7 claims, read by the database itself,
--   so table permissions can't hide them from the collection page.
-- * col_claim(t): claims a rank through claim_xp_task (which checks the rank is
--   reached), then makes sure the claim was really saved. A claim the bot refused
--   is put back in its queue ("Try again"); the bot never pays a rank twice.

create or replace function public.col_claim_me()
returns text language sql stable security definer set search_path = '' as $$
  select i.provider_id from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'discord'
  limit 1
$$;

create or replace function public.col_my_claims()
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('task', c.task, 'status', c.status, 'reason', c.reason)), '[]'::json)
  from public.xp_task_claims c
  where c.discord_id::text = public.col_claim_me() and c.task like 'col%'
$$;

create or replace function public.col_claim(t text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := public.col_claim_me();
  st text;
  r text;
begin
  if me is null then return 'Log in with Discord first.'; end if;
  if t is null or t !~ '^col[vc][1-7]$' then return 'Unknown rank.'; end if;
  select c.status into st from public.xp_task_claims c where c.discord_id::text = me and c.task = t;
  if st = 'failed' then
    update public.xp_task_claims c set status = 'pending', reason = null
     where c.discord_id::text = me and c.task = t and c.status = 'failed';
    return 'ok';
  end if;
  if st is not null then return 'done'; end if;
  r := public.claim_xp_task(t);
  if r in ('ok', 'done') and not exists (
    select 1 from public.xp_task_claims c where c.discord_id::text = me and c.task = t
  ) then
    return 'Your claim wasn''t saved, so Bloombot can''t add the XP. Tell the Bloombot team (claim_xp_task saved no row).';
  end if;
  return r;
end $$;

do $$
declare f text;
begin
  foreach f in array array['col_my_claims()', 'col_claim(text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke all on function public.col_claim_me() from public, anon, authenticated;
end $$;
