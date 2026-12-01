-- Bloombot website: content filter hardening (2026-12-01).
-- Run in the Supabase SQL editor AFTER dm-filter.sql (run that one again too,
-- it was regenerated). Safe to run again.
--
-- 1. dm_has_link: links hidden with invisible characters (disc<zero-width>ord.gg),
--    "discord gg/abc", "evil [dot] com", "www (dot) evil", markdown [x](url),
--    and "hxxps : / /" got through. Same rules as bot.moderation.find_link.
-- 2. Pictures in messages are now checked by the bot (Sightengine), like trade
--    ad pictures. A picture that breaks the rules is taken down and logged in
--    dm_filtered with reason 'image'.

create or replace function public.dm_has_link(t text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  dot text := '(\.|\(\s*dot\s*\)|\[\s*dot\s*\]|\{\s*dot\s*\}|\(\.\)|\[\.\]|\s(dot|d0t)\s)';
  dot_word text := '(\(\s*dot\s*\)|\[\s*dot\s*\]|\{\s*dot\s*\}|\(\.\)|\[\.\]|\s(dot|d0t)\s)';
  s text;
  v text;
begin
  s := regexp_replace(coalesce(t, ''), '[­͏؜ᅟ-ᅠ឴-឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ\U000e0000-\U000e007f\U000e0100-\U000e01ef]', '', 'g');
  s := lower(translate(normalize(s, NFKC), '。｡︒․‧·', '......'));
  -- Our own links only count when nothing is glued on either side.
  s := regexp_replace(s, '(^|[^a-z0-9.@-])(https?://)?(www\.)?bloombot-gtd\.vercel\.app([/?#][^[:space:]]*)?(?=[.,!?)]*([[:space:]]|$))', '\1 ', 'g');
  s := regexp_replace(s, '(^|[^a-z0-9.@-])(https?://)?(www\.)?discord(app)?\.(gg|com/invite)/tguxfcjxwf(?=[.,!?)]*([[:space:]]|$))', '\1 ', 'g');
  foreach v in array array[s, translate(s, '*_~|`\', '')] loop
    if v ~ '[a-z][a-z0-9+.-]*:\s*/\s*/'
       or v ~ ('(?<![a-z0-9])www\s*' || dot || '\s*[a-z0-9]')
       or v ~ '[a-z0-9-]\.(com|net|org|gg|io|xyz|ru|ly|tk|ml|ga|cf|gq|info|biz|cc|gl|eu|ws|su|vip|tv|uk|de|fr|ca|au|nl|pl|online|shop|store|site|app|dev|link|gift|gifts|click|top|club|live|codes|sh|gd|nu|co|me|to|us|ai|pw|lol|fun|win|zip|mov|icu|cam|sbs|cfd|cyou|rip|page|art|best|space|wtf|bio|pro|one|world|today|cloud|host|website|tech|games|fyi|ink|lat|bond|buzz|monster|rest|quest|beauty|hair|skin|mom|boo)(?![a-z0-9_])'
       or v ~ ('[a-z0-9-](\s+\.|\s*' || dot_word || ')\s*(com|net|org|gg|xyz|ru|io|co|me|app|ly|tk)(?![a-z0-9_])')
       or v ~ ('(?<![a-z0-9])(discord|dsc|disc)\s*' || dot || '?\s*gg\s*/')
       or v ~ ('(?<![a-z0-9])discord(app)?\s*' || dot || '\s*com\s*/\s*invite')
       or v ~ '\]\(\s*<?[a-z]+:' then
      return true;
    end if;
  end loop;
  return false;
end $$;
revoke all on function public.dm_has_link(text) from public, anon;
grant execute on function public.dm_has_link(text) to authenticated;

-- Pictures waiting for the bot's check. Older pictures count as checked.
alter table public.dm_messages add column if not exists image_checked boolean not null default false;
update public.dm_messages set image_checked = true
 where not image_checked and (image_path is null or created_at < now() - interval '2 days');
create index if not exists dm_image_unchecked_idx on public.dm_messages (id)
  where image_path is not null and not image_checked;
