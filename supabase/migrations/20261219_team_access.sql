create extension if not exists pgcrypto;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Creator workspace',
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create unique index if not exists workspaces_owner_id_idx on public.workspaces(owner_id);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor')),
  permissions jsonb not null default '{"sections":["overview","tracker","calendar"],"calendarAccess":"finished_links"}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index if not exists workspace_members_user_id_idx on public.workspace_members(user_id);

create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  invited_by uuid not null references auth.users(id) on delete cascade,
  permissions jsonb not null default '{"sections":["overview","tracker","calendar"],"calendarAccess":"finished_links"}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table if not exists public.workspace_calendar_events (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  event_id text not null,
  payload jsonb not null,
  thumbnail_path text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, event_id)
);

create index if not exists workspace_calendar_events_date_idx
  on public.workspace_calendar_events(workspace_id, ((payload->>'date')));

create or replace function public.enforce_workspace_daily_post_limit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  scheduled_count integer;
begin
  if new.payload->>'kind' <> 'post' then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and old.payload->>'kind' = 'post'
    and old.payload->>'date' = new.payload->>'date' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text || ':' || (new.payload->>'date'), 0));
  select count(*) into scheduled_count
  from public.workspace_calendar_events event
  where event.workspace_id = new.workspace_id
    and event.event_id <> new.event_id
    and event.payload->>'kind' = 'post'
    and event.payload->>'date' = new.payload->>'date';

  if scheduled_count >= 100 then
    raise exception 'A maximum of 100 posts may be scheduled per day.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists workspace_daily_post_limit on public.workspace_calendar_events;
create trigger workspace_daily_post_limit
before insert or update on public.workspace_calendar_events
for each row execute procedure public.enforce_workspace_daily_post_limit();

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.workspace_calendar_events enable row level security;

revoke all on public.workspaces from anon, authenticated;
revoke all on public.workspace_members from anon, authenticated;
revoke all on public.workspace_invitations from anon, authenticated;
revoke all on public.workspace_calendar_events from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('workspace-thumbnails', 'workspace-thumbnails', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create or replace function public.create_workspace_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace_id uuid;
begin
  if exists (
    select 1
    from public.workspace_invitations invitation
    where lower(invitation.email) = lower(new.email)
      and invitation.status = 'pending'
      and invitation.expires_at > now()
  ) then
    return new;
  end if;

  insert into public.workspaces (owner_id)
  values (new.id)
  on conflict (owner_id) do update set owner_id = excluded.owner_id
  returning id into workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role, permissions)
  values (
    workspace_id,
    new.id,
    'owner',
    '{"sections":["overview","analytics","content","tracker","calendar","veo","settings","team"],"calendarAccess":"full_edit"}'::jsonb
  )
  on conflict (workspace_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists create_workspace_after_signup on auth.users;
create trigger create_workspace_after_signup
after insert on auth.users
for each row execute procedure public.create_workspace_for_new_user();

grant usage on schema public to service_role;
grant all on public.workspaces, public.workspace_members, public.workspace_invitations, public.workspace_calendar_events to service_role;
