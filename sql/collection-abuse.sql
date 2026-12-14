-- Bloombot website: finding collections that abuse the system, staff review, and wiping them.
-- Run in the Supabase SQL editor after collections.sql, collection-ranks.sql, collection-leaderboard.sql
-- and site-admin.sql. Safe to run again.
--
-- * Every change to a collection is noted in collection_changes (kept 30 days), so the scan can see
--   sudden jumps and scripted bulk edits.
-- * col_abuse_scan() scores every collection and keeps the suspicious ones in collection_flags.
--   Bloombot runs it every 30 minutes and posts each new case in the Bloombot server's mod log.
-- * Staff mark a case "verified" (they checked it is real) and it stays quiet until the collection
--   grows a lot or shows a new kind of problem. Or they hide it (off the leaderboard, no rank XP).
-- * Wipe (admin panel, owner only): saves a copy of the units in collection_wipes, deletes them,
--   and hides the collection. Restore puts the saved copy back. Every step is in admin_audit.
begin;

-- ── change log ───────────────────────────────────────────────────────────────
create table if not exists public.collection_changes (
  id         bigint generated always as identity primary key,
  discord_id text not null,
  item       text not null,
  old_qty    integer not null default 0,
  new_qty    integer not null default 0,
  at         timestamptz not null default now()
);
create index if not exists collection_changes_who on public.collection_changes (discord_id, at desc);
alter table public.collection_changes enable row level security;
revoke all on public.collection_changes from anon, authenticated, public;

create or replace function public.col_note_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.collection_changes (discord_id, item, old_qty, new_qty) values (old.discord_id, old.item, old.qty, 0);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.qty = old.qty then return new; end if;
  insert into public.collection_changes (discord_id, item, old_qty, new_qty)
  values (new.discord_id, new.item, case when tg_op = 'UPDATE' then old.qty else 0 end, new.qty);
  if random() < 0.01 then delete from public.collection_changes where at < now() - interval '30 days'; end if;
  return new;
end $$;
revoke all on function public.col_note_change() from public, anon, authenticated;
drop trigger if exists col_note_change on public.collection_items;
create trigger col_note_change after insert or update or delete on public.collection_items
  for each row execute function public.col_note_change();

-- ── flags and wipes ──────────────────────────────────────────────────────────
create table if not exists public.collection_flags (
  discord_id    text primary key,
  status        text not null default 'flagged' check (status in ('flagged', 'cleared', 'hidden', 'wiped')),
  score         int not null default 0,
  reasons       jsonb not null default '[]'::jsonb,   -- [{code, text, strong}]
  worth         numeric not null default 0,
  kinds         int not null default 0,
  units         int not null default 0,
  first_at      timestamptz not null default now(),
  flagged_at    timestamptz not null default now(),
  checked_at    timestamptz not null default now(),
  notified_at   timestamptz,                           -- posted in the mod log
  handled_by    text,
  handled_at    timestamptz,
  handled_note  text,
  cleared_worth numeric,                               -- worth when staff said it is real
  cleared_codes text[] not null default '{}'
);
create index if not exists collection_flags_status on public.collection_flags (status, flagged_at desc);

create table if not exists public.collection_wipes (
  id          bigint generated always as identity primary key,
  discord_id  text not null,
  items       jsonb not null,                          -- [{item, qty, added_at}]
  worth       numeric not null default 0,
  reason      text,
  wiped_by    text,
  wiped_at    timestamptz not null default now(),
  restored_by text,
  restored_at timestamptz
);
create index if not exists collection_wipes_who on public.collection_wipes (discord_id, wiped_at desc);

alter table public.collection_flags enable row level security;
alter table public.collection_wipes enable row level security;
revoke all on public.collection_flags, public.collection_wipes from anon, authenticated, public;

-- ── the checks ──────────────────────────────────────────────────────────────
-- What looks wrong with one collection. Strong reasons flag on their own; weak ones need two.
create or replace function public.col_abuse_reasons(who text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  out jsonb := '[]'::jsonb;
  w numeric; k int; u int; top_item text; top_qty int; top_share numeric;
  big record; n_hour int; n_day int; gain numeric; reps int; verified boolean;
begin
  select coalesce(sum(c.qty * public.col_est(v.value::numeric, v.value_text)), 0), count(*)::int, coalesce(sum(c.qty), 0)::int
    into w, k, u
    from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = who;
  if coalesce(k, 0) = 0 then return out; end if;

  -- 1. Absurd amounts of one unit.
  select c.item, c.qty into top_item, top_qty from public.collection_items c
   where c.discord_id = who order by c.qty desc limit 1;
  if top_qty >= 500 then
    out := out || jsonb_build_object('code', 'huge_qty', 'strong', true,
      'text', top_qty || 'x ' || top_item || ' (nobody really has that many)');
  end if;

  -- 2. Many copies of a valuable unit.
  select c.item, c.qty, public.col_est(v.value::numeric, v.value_text) as each into big
    from public.collection_items c join public.item_values v on v.name = c.item
   where c.discord_id = who and public.col_est(v.value::numeric, v.value_text) >= 1000 and c.qty >= 50
   order by c.qty * public.col_est(v.value::numeric, v.value_text) desc limit 1;
  if found and not (big.item = top_item and top_qty >= 500) then
    out := out || jsonb_build_object('code', 'many_valuable', 'strong', big.qty >= 150,
      'text', big.qty || 'x ' || big.item || ' (worth ' || round(big.each) || ' each)');
  end if;

  -- 3. Worth far above everyone else.
  if w >= 10000000 then
    out := out || jsonb_build_object('code', 'huge_worth', 'strong', true,
      'text', 'Worth ' || round(w) || ', far above any real collection');
  end if;

  -- 4. One unit is almost the whole value of a small, rich collection.
  if w >= 500000 and k <= 5 then
    select max(c.qty * public.col_est(v.value::numeric, v.value_text)) / nullif(w, 0) into top_share
      from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = who;
    if top_share >= 0.9 then
      out := out || jsonb_build_object('code', 'one_unit', 'strong', false,
        'text', 'Only ' || k || ' unit' || case when k = 1 then '' else 's' end || ' but worth ' || round(w));
    end if;
  end if;

  -- 5. Value that appeared in the last day.
  select coalesce(sum((ch.new_qty - ch.old_qty) * public.col_est(v.value::numeric, v.value_text)), 0)
    into gain
    from public.collection_changes ch join public.item_values v on v.name = ch.item
   where ch.discord_id = who and ch.at > now() - interval '1 day';
  if gain >= 1000000 then
    out := out || jsonb_build_object('code', 'fast_gain', 'strong', gain >= 5000000,
      'text', '+' || round(gain) || ' value added in the last 24 hours');
  end if;

  -- 6. Scripted edits: hundreds of changes in an hour, or a collection rebuilt over and over.
  select count(*) filter (where ch.at > now() - interval '1 hour'), count(*) into n_hour, n_day
    from public.collection_changes ch where ch.discord_id = who and ch.at > now() - interval '1 day';
  if n_hour >= 300 or n_day >= 1500 then
    out := out || jsonb_build_object('code', 'bulk_edits', 'strong', false,
      'text', n_hour || ' changes in the last hour, ' || n_day || ' in a day');
  end if;

  -- 7. Reported by other traders.
  select count(*) into reps from public.collection_reports r where r.target = who and r.status = 'open';
  if reps >= 2 then
    out := out || jsonb_build_object('code', 'reports', 'strong', reps >= 4,
      'text', reps || ' open reports from other traders');
  end if;

  -- 8. A rich collection without a verified Roblox account behind it.
  select coalesce(p.roblox_verified, false) into verified from public.profiles p where p.discord_id::text = who;
  if w >= 400000 and not coalesce(verified, false) then
    out := out || jsonb_build_object('code', 'unverified', 'strong', false,
      'text', 'Worth ' || round(w) || ' with no verified Roblox account');
  end if;

  return out;
end $$;
revoke all on function public.col_abuse_reasons(text) from public, anon, authenticated;

-- Scores every collection and updates collection_flags. Returns how many are open now.
create or replace function public.col_abuse_scan()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record; rs jsonb; strong int; weak int; codes text[]; f public.collection_flags; w numeric; k int; u int;
  sus boolean; newly int := 0;
begin
  for r in select distinct c.discord_id from public.collection_items c
           union select fl.discord_id from public.collection_flags fl where fl.status = 'flagged' loop
    rs := public.col_abuse_reasons(r.discord_id);
    select count(*) filter (where (x->>'strong')::boolean), count(*) filter (where not (x->>'strong')::boolean),
           coalesce(array_agg(x->>'code'), '{}')
      into strong, weak, codes from jsonb_array_elements(rs) x;
    sus := strong >= 1 or weak >= 2;
    select coalesce(sum(c.qty * public.col_est(v.value::numeric, v.value_text)), 0), count(*)::int, coalesce(sum(c.qty), 0)::int
      into w, k, u from public.collection_items c join public.item_values v on v.name = c.item where c.discord_id = r.discord_id;
    select * into f from public.collection_flags fl where fl.discord_id = r.discord_id;

    if f.discord_id is null then
      if sus then
        insert into public.collection_flags (discord_id, score, reasons, worth, kinds, units)
        values (r.discord_id, strong * 3 + weak, rs, w, k, u);
        newly := newly + 1;
      end if;
    elsif f.status = 'flagged' then
      -- still open: keep the numbers fresh; a case that fixed itself goes away quietly
      if sus then
        update public.collection_flags set score = strong * 3 + weak, reasons = rs, worth = w, kinds = k, units = u, checked_at = now()
         where discord_id = r.discord_id;
      else
        delete from public.collection_flags where discord_id = r.discord_id and notified_at is null;
        update public.collection_flags set score = 0, reasons = rs, worth = w, kinds = k, units = u, checked_at = now()
         where discord_id = r.discord_id;
      end if;
    elsif sus and (
        -- verified by staff: only a new kind of problem or a much bigger collection brings it back
        (f.status = 'cleared' and (not (codes <@ f.cleared_codes) or w >= greatest(coalesce(f.cleared_worth, 0) * 1.5, coalesce(f.cleared_worth, 0) + 250000)))
        -- wiped or hidden: suspicious again after a wipe = they filled it up again
        or (f.status = 'wiped' and u > 0)) then
      update public.collection_flags set status = 'flagged', score = strong * 3 + weak, reasons = rs, worth = w, kinds = k, units = u,
             flagged_at = now(), checked_at = now(), notified_at = null
       where discord_id = r.discord_id;
      newly := newly + 1;
    else
      update public.collection_flags set worth = w, kinds = k, units = u, checked_at = now() where discord_id = r.discord_id;
    end if;
  end loop;
  return jsonb_build_object('new', newly,
    'open', (select count(*) from public.collection_flags fl where fl.status = 'flagged' and fl.score > 0));
end $$;
revoke all on function public.col_abuse_scan() from public, anon, authenticated;

-- One case as JSON (bot and admin panel).
create or replace function public.col_abuse_case(who text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', who,
    'name', (select p.discord_name::text from public.profiles p where p.discord_id::text = who),
    'avatar', (select p.discord_avatar::text from public.profiles p where p.discord_id::text = who),
    'roblox', (select p.roblox_name::text from public.profiles p where p.discord_id::text = who),
    'verified', coalesce((select p.roblox_verified from public.profiles p where p.discord_id::text = who), false),
    'status', coalesce(f.status, 'none'), 'score', coalesce(f.score, 0), 'reasons', coalesce(f.reasons, public.col_abuse_reasons(who)),
    'worth', round(coalesce(f.worth, (select c.worth from public.col_worth(who) c))),
    'kinds', coalesce(f.kinds, (select c.kinds from public.col_worth(who) c)), 'units', f.units,
    'public', coalesce((select s.public from public.collection_settings s where s.discord_id = who), false),
    'hidden', coalesce((select s.hidden from public.collection_settings s where s.discord_id = who), false),
    'flagged_at', f.flagged_at, 'first_at', f.first_at, 'handled_by', f.handled_by, 'handled_at', f.handled_at,
    'handled_note', f.handled_note,
    'top', coalesce((select jsonb_agg(t) from (
        select c.item, c.qty, round(c.qty * public.col_est(v.value::numeric, v.value_text)) as worth
          from public.collection_items c join public.item_values v on v.name = c.item
         where c.discord_id = who order by 3 desc nulls last, 2 desc limit 8) t), '[]'::jsonb),
    'changes_24h', (select count(*) from public.collection_changes ch where ch.discord_id = who and ch.at > now() - interval '1 day'),
    'reports', (select count(*) from public.collection_reports r where r.target = who and r.status = 'open'),
    'wipe', (select jsonb_build_object('id', x.id, 'at', x.wiped_at, 'by', x.wiped_by, 'worth', round(x.worth),
                                       'units', jsonb_array_length(x.items), 'restored', x.restored_at is not null)
               from public.collection_wipes x where x.discord_id = who order by x.wiped_at desc limit 1))
  from (select 1) one left join public.collection_flags f on f.discord_id = who $$;
revoke all on function public.col_abuse_case(text) from public, anon, authenticated;

-- The actions, shared by the bot and the admin panel. by = Discord ID of the staff member.
create or replace function public.col_abuse_do(who text, act text, by text, note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n text := nullif(left(btrim(coalesce(note, '')), 300), '');
  w numeric; codes text[]; snap jsonb; wid bigint; cnt int; wp public.collection_wipes;
begin
  if who is null or who !~ '^[0-9]{15,22}$' then return jsonb_build_object('error', 'bad id'); end if;
  if act not in ('clear', 'hide', 'unhide', 'wipe', 'restore', 'reopen') then return jsonb_build_object('error', 'unknown action'); end if;
  select c.worth into w from public.col_worth(who) c;
  insert into public.collection_flags (discord_id, status, score, worth, notified_at) values (who, 'flagged', 0, coalesce(w, 0), now())
    on conflict (discord_id) do nothing;

  if act = 'clear' then
    select coalesce(array_agg(x->>'code'), '{}') into codes from jsonb_array_elements(public.col_abuse_reasons(who)) x;
    update public.collection_flags set status = 'cleared', cleared_worth = coalesce(w, 0), cleared_codes = codes,
           handled_by = by, handled_at = now(), handled_note = coalesce(n, 'Checked by staff: real collection')
     where discord_id = who;
    update public.collection_reports set status = 'dismissed' where target = who and status = 'open';

  elsif act = 'hide' then
    perform public.col_abuse_hide(who, coalesce(n, 'Needs staff verification'));
    update public.collection_flags set status = 'hidden', handled_by = by, handled_at = now(), handled_note = n where discord_id = who;
    update public.collection_reports set status = 'actioned' where target = who and status = 'open';

  elsif act = 'unhide' then
    update public.collection_settings set hidden = false, hidden_reason = null, hidden_at = null, updated_at = now() where discord_id = who;
    update public.collection_flags set status = 'cleared', cleared_worth = coalesce(w, 0), handled_by = by, handled_at = now(),
           handled_note = coalesce(n, 'Shown again by staff') where discord_id = who;

  elsif act = 'reopen' then
    update public.collection_flags set status = 'flagged', handled_by = by, handled_at = now(), handled_note = n where discord_id = who;

  elsif act = 'wipe' then
    select coalesce(jsonb_agg(jsonb_build_object('item', c.item, 'qty', c.qty, 'added_at', c.added_at)), '[]'::jsonb), count(*)
      into snap, cnt from public.collection_items c where c.discord_id = who;
    if cnt = 0 then return jsonb_build_object('error', 'nothing to wipe'); end if;
    insert into public.collection_wipes (discord_id, items, worth, reason, wiped_by)
    values (who, snap, coalesce(w, 0), coalesce(n, 'Collection abuse'), by) returning id into wid;
    delete from public.collection_items where discord_id = who;
    perform public.col_abuse_hide(who, coalesce(n, 'Collection wiped by staff'));
    update public.collection_flags set status = 'wiped', units = 0, kinds = 0, worth = 0, handled_by = by, handled_at = now(),
           handled_note = coalesce(n, 'Collection abuse') where discord_id = who;
    update public.collection_reports set status = 'actioned' where target = who and status = 'open';
    return jsonb_build_object('ok', true, 'wipe_id', wid, 'units', cnt, 'worth', round(coalesce(w, 0)));

  elsif act = 'restore' then
    select * into wp from public.collection_wipes cw where cw.discord_id = who and cw.restored_at is null order by cw.wiped_at desc limit 1;
    if wp.id is null then return jsonb_build_object('error', 'no wipe to undo'); end if;
    insert into public.collection_items (discord_id, item, qty, added_at)
    select who, i->>'item', (i->>'qty')::int, coalesce((i->>'added_at')::timestamptz, now())
      from jsonb_array_elements(wp.items) i
    on conflict (discord_id, item) do update set qty = greatest(public.collection_items.qty, excluded.qty);
    update public.collection_wipes set restored_by = by, restored_at = now() where id = wp.id;
    update public.collection_settings set hidden = false, hidden_reason = null, hidden_at = null, updated_at = now() where discord_id = who;
    select c.worth into w from public.col_worth(who) c;
    update public.collection_flags set status = 'cleared', cleared_worth = coalesce(w, 0), handled_by = by, handled_at = now(),
           handled_note = coalesce(n, 'Wipe undone') where discord_id = who;
    return jsonb_build_object('ok', true, 'units', jsonb_array_length(wp.items));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.col_abuse_do(text, text, text, text) from public, anon, authenticated;

create or replace function public.col_abuse_hide(who text, why text)
returns void language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.collection_settings (discord_id, public, hidden, hidden_reason, hidden_at, updated_at)
  values (who, false, true, left(why, 200), now(), now())
  on conflict (discord_id) do update set hidden = true, hidden_reason = excluded.hidden_reason, hidden_at = now(), updated_at = now() $$;
revoke all on function public.col_abuse_hide(text, text) from public, anon, authenticated;

-- ── Bloombot (service role only) ────────────────────────────────────────────
-- Scan, then the cases not yet posted in the mod log.
create or replace function public.col_abuse_bot_scan()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare s jsonb := public.col_abuse_scan();
begin
  return s || jsonb_build_object('cases', coalesce((select jsonb_agg(public.col_abuse_case(f.discord_id) order by f.score desc)
    from public.collection_flags f where f.status = 'flagged' and f.score > 0 and f.notified_at is null), '[]'::jsonb));
end $$;

create or replace function public.col_abuse_bot_posted(ids text[])
returns void language sql volatile security definer set search_path = public, pg_temp as $$
  update public.collection_flags set notified_at = now() where discord_id = any(ids) $$;

-- Open cases (no ID) or one person's case.
create or replace function public.col_abuse_bot_get(who text default null)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case when nullif(who, '') is not null then public.col_abuse_case(who)
    else coalesce((select jsonb_agg(public.col_abuse_case(f.discord_id) order by f.score desc, f.flagged_at desc)
                     from public.collection_flags f where f.status = 'flagged' and f.score > 0), '[]'::jsonb) end $$;

-- Discord staff can verify, hide and show again. Wiping is only in the admin panel.
create or replace function public.col_abuse_bot_action(who text, act text, by text, note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if act not in ('clear', 'hide', 'unhide', 'reopen') then return jsonb_build_object('error', 'not allowed from Discord'); end if;
  if by is null or by !~ '^[0-9]{15,22}$' then return jsonb_build_object('error', 'bad staff id'); end if;
  r := public.col_abuse_do(who, act, by, note);
  insert into public.admin_audit (discord_id, action, target, detail)
  values (by, 'collection ' || act || ' (Discord)', who, jsonb_build_object('note', note, 'result', r));
  return r;
end $$;

do $$
declare f text;
begin
  foreach f in array array['col_abuse_bot_scan()', 'col_abuse_bot_posted(text[])', 'col_abuse_bot_get(text)',
                           'col_abuse_bot_action(text,text,text,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ── admin panel (site owners, through admin_check) ──────────────────────────
create or replace function public.admin_col_flags(p_status text default 'flagged')
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare why text := public.admin_check('read collection flags');
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(public.col_abuse_case(f.discord_id) order by f.score desc, f.flagged_at desc)
      from public.collection_flags f
     where case coalesce(p_status, 'flagged') when 'flagged' then f.status = 'flagged' and f.score > 0
                                               when 'all' then true else f.status = p_status end), '[]'::jsonb),
    'counts', (select jsonb_object_agg(s, n) from (
      select case when f.status = 'flagged' and f.score = 0 then 'quiet' else f.status end as s, count(*) as n
        from public.collection_flags f group by 1) c),
    'scanned_at', (select max(f.checked_at) from public.collection_flags f));
end $$;

-- Any collection, flagged or not (search by Discord ID).
create or replace function public.admin_col_case(p_user text)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare why text := public.admin_check('read collection');
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  if p_user is null or p_user !~ '^[0-9]{15,22}$' then return jsonb_build_object('error', 'bad id'); end if;
  return public.col_abuse_case(p_user);
end $$;

-- clear | hide | unhide | reopen | wipe | restore | scan. Wipe needs p_confirm = 'WIPE' and a reason.
create or replace function public.admin_col_action(p_user text, p_action text, p_reason text default null, p_confirm text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  why text := public.admin_check('collection ' || coalesce(p_action, '?'), true);
  r text := nullif(btrim(coalesce(p_reason, '')), '');
  res jsonb;
begin
  if why is not null then return jsonb_build_object('error', why); end if;
  if p_action = 'scan' then
    res := public.col_abuse_scan();
    perform public.admin_log('collection scan', null, res);
    return res;
  end if;
  if r is not null and (char_length(r) > 300 or r ~ '[\x00-\x1F\x7F]') then return jsonb_build_object('error', 'bad reason'); end if;
  if p_action = 'wipe' then
    if coalesce(p_confirm, '') <> 'WIPE' then return jsonb_build_object('error', 'type WIPE to confirm'); end if;
    if r is null then return jsonb_build_object('error', 'reason needed'); end if;
    if p_user in (select o.discord_id from public.site_owners o) then return jsonb_build_object('error', 'can''t wipe an owner'); end if;
  end if;
  res := public.col_abuse_do(p_user, p_action, public.my_discord_id(), r);
  perform public.admin_log('collection ' || p_action, p_user, jsonb_build_object('reason', r, 'result', res));
  return res;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_col_flags(text)', 'admin_col_case(text)', 'admin_col_action(text,text,text,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Deleting a Bloombot account removes its flags, change log and saved wipes too.
create or replace function public.col_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.collection_items where discord_id = old.discord_id::text;
  delete from public.collection_settings where discord_id = old.discord_id::text;
  delete from public.collection_reports where reporter = old.discord_id::text or target = old.discord_id::text;
  delete from public.collection_changes where discord_id = old.discord_id::text;
  delete from public.collection_flags where discord_id = old.discord_id::text;
  delete from public.collection_wipes where discord_id = old.discord_id::text;
  return old;
end $$;
revoke all on function public.col_forget() from public, anon, authenticated;

commit;

-- First scan, so the admin panel has something to show right away.
select public.col_abuse_scan() as "first scan";
