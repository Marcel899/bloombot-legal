-- Bloombot website: collection abuse finder v2. Run after collection-abuse.sql. Safe to run again.
-- * Supply limits: how many of a unit one person can really own (collection_caps, editable in the
--   admin panel). Units without their own limit use a default from their name and rarity.
--   Going over a limit flags the collection; 3+ units over, or one far over, is a strong flag.
-- * Reports: the collection page and the admin panel also show reports staff already handled
--   (before, "Verified" dismissed them and they vanished).
begin;

create table if not exists public.collection_caps (
  item       text primary key,
  max_qty    int not null check (max_qty between 1 and 9999),
  note       text,
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.collection_caps enable row level security;
revoke all on public.collection_caps from anon, authenticated, public;

-- Marcel's numbers (Dec 2026): 100 Gold Infectia exist, 15 Gold Chicken Coops, ~4k Grim Gardeners.
insert into public.collection_caps (item, max_qty, note) values
  ('Gold Infectia', 15, 'only ~100 exist'),
  ('Gold Chicken Coop', 15, 'only ~15 exist'),
  ('Grim Gardener', 125, '~4k exist')
on conflict (item) do nothing;

-- The limit for one unit: its own, else a default from its name and rarity.
create or replace function public.col_cap_default(p_item text, p_rarity text, p_each numeric)
returns int language sql immutable set search_path = '' as $$
  select case
      when p_item like 'Gold %' then 15
      when p_item like 'Silver %' then 25
      when p_item like 'Rainbow %' then 25
      when p_item like 'Bronze %' then 40
      when p_rarity = 'exclusive' then case when coalesce(p_each, 0) >= 500 then 40 else 150 end
      when p_rarity = 'godly' then case when coalesce(p_each, 0) >= 500 then 60 else 150 end
      when p_rarity = 'leaderboard' then 40
      when p_rarity = 'low-rarity-valuable' then 150
      else 400
    end $$;
revoke all on function public.col_cap_default(text, text, numeric) from public, anon, authenticated;

create or replace function public.col_cap(p_item text, p_rarity text, p_each numeric)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select c.max_qty from public.collection_caps c where c.item = p_item), public.col_cap_default(p_item, p_rarity, p_each)) $$;
revoke all on function public.col_cap(text, text, numeric) from public, anon, authenticated;

create or replace function public.col_abuse_reasons(who text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  out jsonb := '[]'::jsonb;
  w numeric; k int; top_share numeric; n_hour int; n_day int; gain numeric; reps int; verified boolean;
  over_n int; worst record; list text;
begin
  select coalesce(sum(c.qty * public.col_est(v.value::numeric, v.value_text)), 0), count(*)::int into w, k
    from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = who;
  if coalesce(k, 0) = 0 then return out; end if;

  -- 1. More of a unit than anyone can own (supply limits).
  with o as (
    select c.item, c.qty, public.col_cap(c.item, v.rarity, public.col_est(v.value::numeric, v.value_text)) as cap
      from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = who)
  select count(*) filter (where qty > cap),
         string_agg(qty || 'x ' || item || ' (max ' || cap || ')', ', ' order by qty::numeric / cap desc) filter (where qty > cap)
    into over_n, list from o;
  if over_n > 0 then
    select o.item, o.qty, o.cap into worst from (
      select c.item, c.qty, public.col_cap(c.item, v.rarity, public.col_est(v.value::numeric, v.value_text)) as cap
        from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = who) o
     where o.qty > o.cap order by o.qty::numeric / o.cap desc limit 1;
    out := out || jsonb_build_object('code', 'over_cap', 'strong', over_n >= 3 or worst.qty >= worst.cap * 2,
      'text', case when over_n = 1 then 'Over the supply limit: ' else over_n || ' units over the supply limit: ' end
              || left(list, 220));
  end if;

  -- 2. Worth far above everyone else.
  if w >= 10000000 then
    out := out || jsonb_build_object('code', 'huge_worth', 'strong', true, 'text', 'Worth ' || round(w) || ', far above any real collection');
  end if;

  -- 3. One unit is almost the whole value of a small, rich collection.
  if w >= 500000 and k <= 5 then
    select max(c.qty * public.col_est(v.value::numeric, v.value_text)) / nullif(w, 0) into top_share
      from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = who;
    if top_share >= 0.9 then
      out := out || jsonb_build_object('code', 'one_unit', 'strong', false,
        'text', 'Only ' || k || ' unit' || case when k = 1 then '' else 's' end || ' but worth ' || round(w));
    end if;
  end if;

  -- 4. Value that appeared in the last day.
  select coalesce(sum((ch.new_qty - ch.old_qty) * public.col_est(v.value::numeric, v.value_text)), 0) into gain
    from public.collection_changes ch join public.item_values v on v.name = ch.item
   where ch.discord_id = who and ch.at > now() - interval '1 day';
  if gain >= 1000000 then
    out := out || jsonb_build_object('code', 'fast_gain', 'strong', gain >= 5000000, 'text', '+' || round(gain) || ' value added in the last 24 hours');
  end if;

  -- 5. Scripted edits.
  select count(*) filter (where ch.at > now() - interval '1 hour'), count(*) into n_hour, n_day
    from public.collection_changes ch where ch.discord_id = who and ch.at > now() - interval '1 day';
  if n_hour >= 300 or n_day >= 1500 then
    out := out || jsonb_build_object('code', 'bulk_edits', 'strong', false, 'text', n_hour || ' changes in the last hour, ' || n_day || ' in a day');
  end if;

  -- 6. Reported by other traders (one report is enough to be looked at).
  select count(*) into reps from public.collection_reports r where r.target = who and r.status = 'open';
  if reps >= 1 then
    out := out || jsonb_build_object('code', 'reports', 'strong', reps >= 3, 'text', reps || ' open report' || case when reps = 1 then '' else 's' end || ' from other traders');
  end if;

  -- 7. A rich collection without a verified Roblox account behind it.
  select coalesce(p.roblox_verified, false) into verified from public.profiles p where p.discord_id::text = who;
  if w >= 250000 and not coalesce(verified, false) then
    out := out || jsonb_build_object('code', 'unverified', 'strong', false, 'text', 'Worth ' || round(w) || ' with no verified Roblox account');
  end if;

  return out;
end $$;
revoke all on function public.col_abuse_reasons(text) from public, anon, authenticated;

-- Reports for the collection page (owner): open ones first, then the last 30 days of handled ones.
create or replace function public.col_admin_reports()
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_site_owner() then raise exception 'not allowed'; end if;
  return coalesce((select json_agg(x order by x.open desc, x.n desc, x.last desc) from (
    select r.target as id, (select p.discord_name::text from public.profiles p where p.discord_id::text = r.target) as name,
           count(*)::int as n, max(r.created_at) as last, bool_or(r.status = 'open') as open,
           case when bool_or(r.status = 'open') then 'open' when bool_or(r.status = 'actioned') then 'actioned' else 'dismissed' end as status,
           (array_agg(r.note order by r.created_at desc) filter (where r.note is not null))[1:3] as notes,
           coalesce((select s.hidden from public.collection_settings s where s.discord_id = r.target), false) as hidden
      from public.collection_reports r
     where r.status = 'open' or r.created_at > now() - interval '30 days'
     group by r.target) x), '[]'::json);
end $$;
revoke all on function public.col_admin_reports() from public, anon;
grant execute on function public.col_admin_reports() to authenticated;

-- Admin panel: every report, with reporter.
create or replace function public.admin_col_reports()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare why text := public.admin_check('read collection reports');
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'target', r.target, 'reporter', r.reporter,
      'target_name', (select p.discord_name::text from public.profiles p where p.discord_id::text = r.target),
      'reporter_name', (select p.discord_name::text from public.profiles p where p.discord_id::text = r.reporter),
      'note', r.note, 'status', r.status, 'created_at', r.created_at) order by (r.status = 'open') desc, r.created_at desc)
    from public.collection_reports r), '[]'::jsonb);
end $$;

-- Admin panel: supply limits. p_max null or 0 removes a unit's own limit.
create or replace function public.admin_col_caps()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare why text := public.admin_check('read collection limits');
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  return jsonb_build_object(
    'caps', coalesce((select jsonb_agg(jsonb_build_object('item', c.item, 'max', c.max_qty, 'note', c.note, 'at', c.updated_at) order by c.item)
                      from public.collection_caps c), '[]'::jsonb),
    'units', coalesce((select jsonb_agg(jsonb_build_object('item', v.name, 'default', public.col_cap_default(v.name, v.rarity, public.col_est(v.value::numeric, v.value_text)), 'rarity', v.rarity) order by v.name) from public.item_values v), '[]'::jsonb));
end $$;

create or replace function public.admin_col_set_cap(p_item text, p_max int, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare why text := public.admin_check('collection limit', true);
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  if not exists (select 1 from public.item_values v where v.name = p_item) then return jsonb_build_object('error', 'unknown unit'); end if;
  if coalesce(p_max, 0) <= 0 then
    delete from public.collection_caps where item = p_item;
  else
    insert into public.collection_caps (item, max_qty, note, updated_by) values (p_item, least(p_max, 9999), nullif(left(btrim(coalesce(p_note, '')), 120), ''), public.my_discord_id())
    on conflict (item) do update set max_qty = excluded.max_qty, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  end if;
  perform public.admin_log('collection limit', p_item, jsonb_build_object('max', p_max, 'note', p_note));
  return jsonb_build_object('ok', true);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_col_reports()', 'admin_col_caps()', 'admin_col_set_cap(text,int,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;

select public.col_abuse_scan() as "scan with the new rules";
