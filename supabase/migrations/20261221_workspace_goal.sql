create table if not exists public.workspace_goals (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  title text not null,
  start_date date not null,
  end_date date not null,
  notes text not null default '',
  updated_at timestamptz not null default now(),
  constraint workspace_goals_valid_timeframe check (end_date >= start_date)
);

alter table public.workspace_goals enable row level security;
revoke all on public.workspace_goals from anon, authenticated;
grant all on public.workspace_goals to service_role;

notify pgrst, 'reload schema';
