create table if not exists public.journal_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  journal_role text not null unique check (journal_role in ('owner', 'geia'))
);

create table if not exists public.daily_entries (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  entry_date date not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists daily_entries_author_date_idx
  on public.daily_entries (author_id, entry_date desc, created_at desc);

alter table public.journal_members enable row level security;
alter table public.daily_entries enable row level security;

create or replace function public.is_journal_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.journal_members
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_journal_member() from public;
grant execute on function public.is_journal_member() to authenticated;

revoke all on table public.journal_members from anon, authenticated;
grant select on table public.journal_members to authenticated;

revoke all on table public.daily_entries from anon, authenticated;
grant select, insert on table public.daily_entries to authenticated;

drop policy if exists "Invited members can view journal members" on public.journal_members;
create policy "Invited members can view journal members"
  on public.journal_members
  for select
  to authenticated
  using (public.is_journal_member());

drop policy if exists "Invited members can read daily entries" on public.daily_entries;
create policy "Invited members can read daily entries"
  on public.daily_entries
  for select
  to authenticated
  using (public.is_journal_member());

drop policy if exists "Invited members can add their own entries" on public.daily_entries;
create policy "Invited members can add their own entries"
  on public.daily_entries
  for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and public.is_journal_member()
  );
