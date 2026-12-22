create table if not exists public.workspace_push_subscriptions (
  endpoint text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspace_push_subscriptions_workspace_idx
  on public.workspace_push_subscriptions(workspace_id);

alter table public.workspace_push_subscriptions enable row level security;
revoke all on public.workspace_push_subscriptions from anon, authenticated;
grant all on public.workspace_push_subscriptions to service_role;

create table if not exists public.workspace_notification_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  reminder_enabled boolean not null default true,
  reminder_time text not null default '09:00'
    check (reminder_time ~ '^([01][0-9]|2[0-3]):00$'),
  timezone text not null default 'UTC',
  updated_at timestamptz not null default now()
);

alter table public.workspace_notification_settings enable row level security;
revoke all on public.workspace_notification_settings from anon, authenticated;
grant all on public.workspace_notification_settings to service_role;

create table if not exists public.workspace_notification_deliveries (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  notification_type text not null check (notification_type = 'daily_uploads'),
  local_date date not null,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (workspace_id, notification_type, local_date)
);

alter table public.workspace_notification_deliveries enable row level security;
revoke all on public.workspace_notification_deliveries from anon, authenticated;
grant all on public.workspace_notification_deliveries to service_role;

notify pgrst, 'reload schema';
