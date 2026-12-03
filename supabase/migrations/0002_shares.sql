-- Short-lived game and list shares, so a QR code only has to carry a short code.
-- The payload is the same CDC1 text the app already makes (names and references only, never rules text).
-- Nobody reads or writes the table directly: RLS is on with no policies, and everything goes through the functions below,
-- which only work for signed-in people with Codecii access. Rows expire on their own and are removed when a game ends.
-- Lives alongside other apps' tables, so the prefix is cdc_.

create table if not exists public.cdc_shares (
  code text primary key,
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  payload text not null check (length(payload) <= 60000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists cdc_shares_expires on public.cdc_shares (expires_at);
create index if not exists cdc_shares_owner on public.cdc_shares (owner_id);
alter table public.cdc_shares enable row level security;
revoke all on public.cdc_shares from anon, authenticated;

-- Store a payload and get its short code. Clears expired rows first, and caps how many live shares one person holds.
create or replace function public.codecii_share_put(p_payload text, p_ttl_minutes int default 1440)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea; made text; i int; tries int := 0;
begin
  if me is null or public.codecii_my_role() is null then raise exception 'not allowed'; end if;
  if p_payload is null or length(p_payload) = 0 or length(p_payload) > 60000 then raise exception 'payload size'; end if;
  delete from public.cdc_shares where expires_at < now();
  if (select count(*) from public.cdc_shares where owner_id = me) >= 30 then raise exception 'too many live shares'; end if;
  loop
    bytes := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
    made := '';
    for i in 0..7 loop
      made := made || substr(letters, (get_byte(bytes, i) % 31) + 1, 1);
    end loop;
    begin
      insert into public.cdc_shares (code, payload, expires_at)
        values (made, p_payload, now() + make_interval(mins => greatest(5, least(coalesce(p_ttl_minutes, 1440), 1440))));
      return made;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 5 then raise; end if;
    end;
  end loop;
end $$;

-- Read a payload by its code. Returns nothing if the code is wrong or has expired.
create or replace function public.codecii_share_get(p_code text)
returns text language sql stable security definer set search_path = '' as $$
  select s.payload from public.cdc_shares s
  where s.code = upper(trim(p_code)) and s.expires_at > now()
    and (select auth.uid()) is not null and public.codecii_my_role() is not null
$$;

-- Remove a share when its game ends. Anyone in the game holds the code, so anyone in it can end it.
create or replace function public.codecii_share_drop(p_code text)
returns void language sql security definer set search_path = '' as $$
  delete from public.cdc_shares s
  where s.code = upper(trim(p_code)) and (select auth.uid()) is not null and public.codecii_my_role() is not null
$$;

revoke all on function public.codecii_share_put(text, int), public.codecii_share_get(text), public.codecii_share_drop(text) from public, anon;
grant execute on function public.codecii_share_put(text, int), public.codecii_share_get(text), public.codecii_share_drop(text) to authenticated;
