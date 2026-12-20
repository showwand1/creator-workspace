alter table public.workspace_invitations
  alter column email drop not null;

alter table public.workspace_invitations
  add column if not exists invite_type text not null default 'email',
  add column if not exists token_hash text;

create unique index if not exists workspace_invitations_token_hash_idx
  on public.workspace_invitations(token_hash)
  where token_hash is not null;

alter table public.workspace_invitations
  drop constraint if exists workspace_invitations_link_shape_check;

alter table public.workspace_invitations
  add constraint workspace_invitations_link_shape_check
  check (
    (invite_type = 'email' and email is not null and token_hash is null)
    or (invite_type = 'link' and email is null and token_hash is not null)
  );

alter table public.workspace_invitations
  drop constraint if exists workspace_invitations_invite_type_check;

alter table public.workspace_invitations
  add constraint workspace_invitations_invite_type_check
  check (invite_type in ('email', 'link'));

create or replace function public.accept_workspace_invite_link(p_token_hash text, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation public.workspace_invitations%rowtype;
begin
  select *
    into invitation
    from public.workspace_invitations
   where token_hash = p_token_hash
     and invite_type = 'link'
     and status = 'pending'
     and expires_at > now()
   for update;

  if not found then
    raise exception 'This invitation link is invalid, expired, or already used.';
  end if;

  if exists (
    select 1
      from public.workspace_members member
     where member.workspace_id = invitation.workspace_id
       and member.user_id = p_user_id
       and member.role = 'owner'
  ) then
    raise exception 'Workspace owners cannot accept editor invitations to their own workspace.';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role, permissions)
  values (invitation.workspace_id, p_user_id, 'editor', invitation.permissions)
  on conflict (workspace_id, user_id)
  do update set
    role = 'editor',
    permissions = excluded.permissions;

  update public.workspace_invitations
     set status = 'accepted'
   where id = invitation.id;

  return invitation.workspace_id;
end;
$$;

revoke all on function public.accept_workspace_invite_link(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_workspace_invite_link(text, uuid) to service_role;
