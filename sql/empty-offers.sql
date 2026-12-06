-- Bloombot website: offers may leave a side (or both) empty, meaning "we'll decide in DMs".
-- Run in the Supabase SQL editor AFTER offers.sql. Safe to run again.
create or replace function public.dm_offer_side(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare out jsonb := '[]'::jsonb; e jsonb; n text; q integer; seen text[] := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 15 then
    raise exception 'dm:bad_offer';
  end if;
  for e in select * from jsonb_array_elements(p) loop
    n := e->>'name';
    q := coalesce((e->>'qty')::integer, 1);
    if n is null or q < 1 or q > 999 or n = any(seen)
       or not exists (select 1 from public.item_values v where v.name = n) then
      raise exception 'dm:bad_offer';
    end if;
    seen := seen || n;
    out := out || jsonb_build_array(jsonb_build_object('name', n, 'qty', q));
  end loop;
  return out;
end $$;

-- "2x Grim Gardener + Witchleaf"
create or replace function public.dm_offer_text(p jsonb)
returns text language sql immutable set search_path = '' as $$
  select coalesce(string_agg(case when (e->>'qty')::int > 1 then (e->>'qty') || 'x ' else '' end || (e->>'name'), ' + '),
                  'open (decide in DMs)')
  from jsonb_array_elements(p) e
$$;
