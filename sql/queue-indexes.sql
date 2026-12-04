-- Bloombot website: small indexes for the queues the bot checks every 10 seconds.
-- Run in the Supabase SQL editor. Safe to run again.
--
-- The bot asks each queue "anything pending?" every 10 seconds. These tables keep
-- every row ever sent, so without an index each question reads the whole table,
-- and that gets slower forever. A partial index only holds the unfinished rows,
-- so it stays tiny and the answer is instant. A table or column that doesn't
-- exist yet is skipped with a notice.

do $$
declare
  q text[];
  qs text[][] := array[
    array['ad_submissions',       'create index if not exists ad_submissions_pending_idx on public.ad_submissions (id) where status in (''pending'', ''processing'')'],
    array['strategy_submissions', 'create index if not exists strategy_submissions_pending_idx on public.strategy_submissions (id) where status in (''pending'', ''processing'')'],
    array['profile_updates',      'create index if not exists profile_updates_pending_idx on public.profile_updates (id) where status in (''pending'', ''processing'')'],
    array['dash_updates',         'create index if not exists dash_updates_pending_idx on public.dash_updates (id) where status in (''pending'', ''processing'')'],
    array['delete_requests',      'create index if not exists delete_requests_pending_idx on public.delete_requests (id) where status in (''pending'', ''processing'')'],
    array['roblox_verifications', 'create index if not exists roblox_verifications_pending_idx on public.roblox_verifications (id) where status in (''pending'', ''processing'')'],
    array['xp_task_claims',       'create index if not exists xp_task_claims_pending_idx on public.xp_task_claims (created_at) where status in (''pending'', ''processing'')'],
    array['admin_actions',        'create index if not exists admin_actions_pending_idx on public.admin_actions (id) where status in (''pending'', ''processing'')'],
    array['giveaway_wins',        'create index if not exists giveaway_wins_unsent_idx on public.giveaway_wins (id) where not notified and not replaced'],
    array['dm_messages',          'create index if not exists dm_messages_unchecked_img_idx on public.dm_messages (id) where image_path is not null and not image_checked']
  ];
begin
  foreach q slice 1 in array qs
  loop
    if to_regclass('public.' || q[1]) is null then
      raise notice 'skipped %: table not found', q[1];
      continue;
    end if;
    begin
      execute q[2];
    exception when undefined_column then
      raise notice 'skipped %: %', q[1], sqlerrm;
    end;
  end loop;
end $$;
