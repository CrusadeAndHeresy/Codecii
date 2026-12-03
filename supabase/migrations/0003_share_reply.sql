-- One-scan joining: the guest scans the host's game code, picks an army, and sends it back to the host through the same share row.
-- The host's phone collects it with codecii_share_take_reply. Only the first person to reply may keep replying, and only the owner can read it.

alter table public.cdc_shares add column if not exists reply text check (reply is null or length(reply) <= 60000);
alter table public.cdc_shares add column if not exists reply_by uuid;

-- The guest sends their army. True if it was stored; false if the code is wrong, expired or already answered by someone else.
create or replace function public.codecii_share_reply(p_code text, p_payload text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); n int;
begin
  if me is null or public.codecii_my_role() is null then raise exception 'not allowed'; end if;
  if p_payload is null or length(p_payload) = 0 or length(p_payload) > 60000 then raise exception 'payload size'; end if;
  update public.cdc_shares s set reply = p_payload, reply_by = me
    where s.code = upper(trim(p_code)) and s.expires_at > now() and (s.reply_by is null or s.reply_by = me);
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- The host reads the reply, if one has arrived. Nothing for anyone but the owner of the share.
create or replace function public.codecii_share_take_reply(p_code text)
returns text language sql stable security definer set search_path = '' as $$
  select s.reply from public.cdc_shares s
  where s.code = upper(trim(p_code)) and s.owner_id = (select auth.uid()) and s.expires_at > now()
    and public.codecii_my_role() is not null
$$;

revoke all on function public.codecii_share_reply(text, text), public.codecii_share_take_reply(text) from public, anon;
grant execute on function public.codecii_share_reply(text, text), public.codecii_share_take_reply(text) to authenticated;
