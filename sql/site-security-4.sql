-- Website security pass 4 (2026-12-01). Safe to run more than once.
--
-- Reports of end-to-end encrypted messages: the server can't read the message, so the
-- reporter's browser sends the text it shows. A reporter could type anything there and get
-- someone banned over words they never wrote. The stored copy is now clearly marked as the
-- reporter's copy, so moderators know it can't be checked against the real message.

create or replace function public.dm_report_e2e(p_id bigint, p_reason text, p_note text default null, p_text text default null)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  me text := public.dm_require();
  why text := left(public.dm_clean(p_reason), 300);
  extra text := nullif(left(public.dm_clean(coalesce(p_note, '')), 500), '');
  claimed text := nullif(btrim(left(public.dm_clean(coalesce(p_text, '')), 2000)), '');
  m public.dm_messages;
begin
  if char_length(why) = 0 then raise exception 'dm:empty'; end if;
  select * into m from public.dm_messages where id = p_id and recipient = me and not unsent;
  if not found then raise exception 'dm:not_found'; end if;
  if (select count(*) from public.dm_reports where reporter = me and created_at > now() - interval '1 day') >= 10 then raise exception 'dm:slow'; end if;
  insert into public.dm_reports (reporter, message_id, reason, note, sender, body, image_path)
  values (me, p_id, why, extra, m.sender,
          case when m.body like 'e1:%'
               then case when claimed is null then '[encrypted]'
                         else '[Encrypted. Reporter''s copy, can''t be checked] ' || claimed end
               else m.body end,
          m.image_path)
  on conflict (reporter, message_id) do nothing;
  return true;
end $function$;

revoke all on function public.dm_report_e2e(bigint, text, text, text) from public, anon;
grant execute on function public.dm_report_e2e(bigint, text, text, text) to authenticated;
