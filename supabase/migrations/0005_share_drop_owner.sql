-- A game code can be closed only by the two players in that game: the host who made it or the guest who replied.
create or replace function public.codecii_share_drop(p_code text)
returns void language sql security definer set search_path = '' as $$
  delete from public.cdc_shares s
  where s.code = upper(trim(p_code))
    and (select auth.uid()) is not null and public.codecii_my_role() is not null
    and (s.owner_id = (select auth.uid()) or s.reply_by = (select auth.uid()))
$$;
revoke all on function public.codecii_share_drop(text) from public, anon;
grant execute on function public.codecii_share_drop(text) to authenticated;
