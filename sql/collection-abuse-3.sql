-- Bloombot website: looser default supply limits for cheaper exclusives/godlies.
-- Run after collection-abuse-2.sql. Safe to run again. Per-unit limits in the admin panel still win.
create or replace function public.col_cap_default(p_item text, p_rarity text, p_each numeric)
returns int language sql immutable set search_path = '' as $$
  select case
      when p_item like 'Gold %' then 15
      when p_item like 'Silver %' then 25
      when p_item like 'Rainbow %' then 25
      when p_item like 'Bronze %' then 40
      when p_rarity = 'exclusive' then case when coalesce(p_each, 0) < 500 then 200
                                            when p_each < 20000 then 100
                                            when p_each < 25000 then 50
                                            else 25 end
      when p_rarity = 'godly' then case when coalesce(p_each, 0) < 500 then 200
                                        when p_each < 20000 then 125
                                        else 60 end
      when p_rarity = 'leaderboard' then 40
      when p_rarity = 'low-rarity-valuable' then 150
      else 400
    end $$;
revoke all on function public.col_cap_default(text, text, numeric) from public, anon, authenticated;

select public.col_abuse_scan() as "scan with the new limits";
