create table if not exists public.journal_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  journal_role text not null unique check (journal_role in ('owner', 'geia'))
);

create table if not exists public.daily_entries (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  author_role text not null default 'owner' check (author_role in ('owner', 'geia')),
  entry_date date not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

alter table public.daily_entries
  add column if not exists author_role text not null default 'owner';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'daily_entries_author_role_check'
      and conrelid = 'public.daily_entries'::regclass
  ) then
    alter table public.daily_entries
      add constraint daily_entries_author_role_check
      check (author_role in ('owner', 'geia'));
  end if;
end
$$;

create index if not exists daily_entries_author_date_idx
  on public.daily_entries (author_id, entry_date desc, created_at desc);
create index if not exists daily_entries_role_date_idx
  on public.daily_entries (author_role, entry_date desc, created_at desc);

alter table public.journal_members enable row level security;
alter table public.daily_entries enable row level security;
revoke all on table public.journal_members from public, anon, authenticated;
revoke all on table public.daily_entries from public, anon, authenticated;
grant select on table public.journal_members to service_role;
grant select, insert on table public.daily_entries to service_role;

drop policy if exists "Invited members can view journal members" on public.journal_members;
drop policy if exists "Invited members can read daily entries" on public.daily_entries;
drop policy if exists "Invited members can add their own entries" on public.daily_entries;

drop function if exists public.is_journal_member();

create table if not exists public.journal_passphrase_attempts (
  client_hash text primary key check (char_length(client_hash) = 64),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz
);

alter table public.journal_passphrase_attempts enable row level security;
revoke all on table public.journal_passphrase_attempts from public, anon, authenticated;
grant all on table public.journal_passphrase_attempts to service_role;

create or replace function public.record_journal_passphrase_attempt(
  p_client_hash text,
  p_success boolean
)
returns table (blocked boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_attempt public.journal_passphrase_attempts%rowtype;
  next_attempts integer;
  next_window timestamptz;
  next_lock timestamptz;
begin
  insert into public.journal_passphrase_attempts (client_hash)
  values (p_client_hash)
  on conflict (client_hash) do nothing;

  select *
    into current_attempt
    from public.journal_passphrase_attempts
   where client_hash = p_client_hash
   for update;

  if current_attempt.locked_until is not null and current_attempt.locked_until > now() then
    return query
      select true,
        greatest(1, ceil(extract(epoch from (current_attempt.locked_until - now())))::integer);
    return;
  end if;

  if p_success then
    update public.journal_passphrase_attempts
       set failed_attempts = 0,
           window_started_at = now(),
           locked_until = null
     where client_hash = p_client_hash;
    return query select false, 0;
    return;
  end if;

  if current_attempt.window_started_at <= now() - interval '15 minutes' then
    next_attempts := 1;
    next_window := now();
  else
    next_attempts := current_attempt.failed_attempts + 1;
    next_window := current_attempt.window_started_at;
  end if;

  if next_attempts >= 5 then
    next_lock := now() + interval '15 minutes';
  else
    next_lock := null;
  end if;

  update public.journal_passphrase_attempts
     set failed_attempts = next_attempts,
         window_started_at = next_window,
         locked_until = next_lock
   where client_hash = p_client_hash;

  delete from public.journal_passphrase_attempts
   where window_started_at < now() - interval '1 day'
     and client_hash <> p_client_hash;

  return query
    select next_lock is not null,
      case
        when next_lock is null then 0
        else greatest(1, ceil(extract(epoch from (next_lock - now())))::integer)
      end;
end
$$;

revoke all on function public.record_journal_passphrase_attempt(text, boolean)
  from public, anon, authenticated;
grant execute on function public.record_journal_passphrase_attempt(text, boolean)
  to service_role;
