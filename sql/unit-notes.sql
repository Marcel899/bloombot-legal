-- Bloombot website: staff notes on units ("Careful: this one is inflated…").
-- Run in the Supabase SQL editor. Safe to run again.
--
-- * One note per unit, shown on its full page (/units/<slug>) and as a line on
--   its card on the values page.
-- * Everyone can read the notes. Only site owners (public.is_site_owner()) can
--   write them, through unit_note_set below, from the unit page itself.
-- * Notes go through the website message filter: no blocked words or slurs,
--   no links, no login secrets.
-- * tone: info (a plain note), tip, warn (careful) or hot (in demand right now).

create table if not exists public.unit_notes (
  name         text primary key check (length(name) between 1 and 80),
  note         text not null check (length(btrim(note)) between 1 and 600),
  tone         text not null default 'info' check (tone in ('info', 'tip', 'warn', 'hot')),
  author_id    text,
  author_name  text,
  updated_at   timestamptz not null default now()
);

alter table public.unit_notes enable row level security;
drop policy if exists unit_notes_read on public.unit_notes;
create policy unit_notes_read on public.unit_notes for select using (true);
revoke all on public.unit_notes from anon, authenticated;
grant select on public.unit_notes to anon, authenticated;

-- Write, change or (with an empty note) remove a unit's note. Owners only.
create or replace function public.unit_note_set(p_name text, p_note text, p_tone text default 'info', p_author text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare n text := btrim(coalesce(p_note, '')); r public.unit_notes; bad boolean := false; chk text; nm text;
begin
  if not coalesce(public.is_site_owner(), false) then raise exception 'notes:forbidden'; end if;
  if p_name is null or length(btrim(p_name)) = 0 then raise exception 'notes:name'; end if;
  if n = '' then
    delete from public.unit_notes where name = p_name;
    return null;
  end if;
  if length(n) > 600 then raise exception 'notes:long'; end if;
  -- the same filter as website messages (sql/dm-filter.sql): blocked words, slurs, links, login secrets.
  -- Unit names are taken out first: the word list has "fire", "fairy" and "shooter",
  -- which would block Fire Dragon, Garden Fairy Well and Passion Shooter.
  chk := lower(n);
  if to_regclass('public.item_values') is not null then
    for nm in execute 'select lower(name) from public.item_values where length(name) >= 3 order by length(name) desc' loop
      chk := replace(chk, nm, ' ');
    end loop;
  end if;
  if to_regprocedure('public.dm_bad_text(text)') is not null then
    execute 'select public.dm_bad_text($1)' into bad using chk;
  end if;
  if coalesce(bad, false) or n ~* '(https?://|www\.|discord\.gg|\.(com|net|org|gg|xyz|ru)\y)' then
    raise exception 'notes:blocked';
  end if;
  insert into public.unit_notes (name, note, tone, author_id, author_name, updated_at)
  values (p_name, n, coalesce(nullif(p_tone, ''), 'info'), public.my_discord_id(), left(nullif(btrim(coalesce(p_author, '')), ''), 40), now())
  on conflict (name) do update
    set note = excluded.note, tone = excluded.tone, author_id = excluded.author_id,
        author_name = excluded.author_name, updated_at = now()
  returning * into r;
  return row_to_json(r);
end $$;

revoke all on function public.unit_note_set(text, text, text, text) from public, anon;
grant execute on function public.unit_note_set(text, text, text, text) to authenticated;
