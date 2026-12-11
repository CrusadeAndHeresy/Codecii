-- Owner-only store for books added from the app (About > Add a book): the compressed, searchable PDF and, once Claude
-- has read it, the book file (rules-library/v1 JSON) beside it. One row per book records sizes and parse progress.
-- Only the owner on the codecii_access list can read or write any of it. Rules text from books: never make this public.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('codecii-sources', 'codecii-sources', false, 52428800, array['application/pdf', 'application/json'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists codecii_sources_owner on storage.objects;
create policy codecii_sources_owner on storage.objects for all to authenticated
  using (bucket_id = 'codecii-sources' and (select public.codecii_my_role()) = 'owner')
  with check (bucket_id = 'codecii-sources' and (select public.codecii_my_role()) = 'owner');

create table if not exists public.cdc_source_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  storage_path text not null unique,
  edition_id text not null,
  system text not null,
  edition text not null,
  title text not null,
  kind text not null check (kind in ('rulebook','supplement','download','faq','errata','user')),
  published date,
  addon jsonb,
  original_name text,
  original_bytes bigint,
  compressed_bytes bigint,
  page_count int,
  native_pages int,
  ocr_pages int,
  settings jsonb not null default '{}',
  parse_status text not null default 'waiting' check (parse_status in ('waiting','parsing','parsed','failed')),
  parsed_pages int[] not null default '{}',
  result_path text,
  parse_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.cdc_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists cdc_source_files_touch on public.cdc_source_files;
create trigger cdc_source_files_touch before update on public.cdc_source_files for each row execute function public.cdc_touch();

alter table public.cdc_source_files enable row level security;
revoke all on public.cdc_source_files from anon;
drop policy if exists cdc_source_files_owner on public.cdc_source_files;
create policy cdc_source_files_owner on public.cdc_source_files for all to authenticated
  using ((select public.codecii_my_role()) = 'owner')
  with check ((select public.codecii_my_role()) = 'owner');
