-- ==============================================================================
-- APNI ESTATE INTERIORS - MULTI-WORKSPACE COLLABORATION & EMAIL TEAM INVITES
-- Enables:
-- 1. Email-only team invitations (invitees register with their own password + OTP)
-- 2. Subscription-based team limits (Standard/Trial: 2, Pro: 3, Prime: 5)
-- 3. Subscription-based project limits (Standard: 1, Pro: 3, Prime: Unlimited)
-- 4. Multi-workspace / multi-project switching in top-right profile menu
-- ==============================================================================

-- 1. Expand organizations status & plan constraints
alter table if exists public.organizations
  drop constraint if exists organizations_subscription_status_check;
alter table if exists public.organizations
  add constraint organizations_subscription_status_check
  check (subscription_status in (
    'trial', 'active_trial', 'pending_profile', 'pending_approval',
    'active', 'expired', 'rejected', 'cancelled'
  ));

alter table if exists public.organizations
  drop constraint if exists organizations_plan_check;
alter table if exists public.organizations
  add constraint organizations_plan_check
  check (plan in (
    'standard', 'professional', 'prime',
    'starter', 'studio', 'pro', 'basic', 'enterprise'
  ));

-- 2. Expand profiles for standalone signup & multi-workspace switching
alter table if exists public.profiles
  alter column organization_id drop not null;

alter table if exists public.profiles
  add column if not exists email text,
  add column if not exists studio_name text,
  add column if not exists city text,
  add column if not exists business_type text,
  add column if not exists account_status text default 'pending_profile'
    check (account_status in ('pending_profile', 'pending_approval', 'active', 'expired', 'rejected')),
  add column if not exists personal_organization_id uuid references public.organizations(id) on delete set null;

create index if not exists idx_profiles_email_lower on public.profiles (lower(trim(email)));

-- Backfill email & personal_organization_id where missing
update public.profiles p
set
  email = coalesce(p.email, lower(u.email)),
  personal_organization_id = coalesce(p.personal_organization_id, p.organization_id),
  account_status = case
    when p.organization_id is not null and (p.account_status is null or p.account_status = 'pending_profile')
      then 'active'
    else coalesce(p.account_status, 'pending_profile')
  end
from auth.users u
where p.id = u.id
  and (p.email is null or p.personal_organization_id is null);

-- 3. Multi-workspace membership table (many-to-many between auth.users & organizations)
create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'member' check (role in ('owner', 'admin', 'designer', 'supervisor', 'member')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index if not exists idx_org_members_user on public.organization_members (user_id, status);
create index if not exists idx_org_members_org on public.organization_members (organization_id, status);
create index if not exists idx_org_members_email on public.organization_members (lower(trim(email)));

drop trigger if exists trg_org_members_updated_at on public.organization_members;
create trigger trg_org_members_updated_at
  before update on public.organization_members
  for each row execute function public.set_updated_at();

-- Backfill existing profiles into organization_members
insert into public.organization_members (organization_id, user_id, email, full_name, role, status)
select
  p.organization_id,
  p.id,
  lower(trim(coalesce(p.email, u.email, ''))),
  p.full_name,
  p.role,
  'active'
from public.profiles p
join auth.users u on u.id = p.id
where p.organization_id is not null
on conflict (organization_id, user_id) do nothing;

-- 4. Email-based team invitations table
create table if not exists public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  organization_name text not null,
  email text not null,
  role text not null default 'designer' check (role in ('admin', 'designer', 'supervisor', 'member')),
  project_id uuid references public.projects(id) on delete set null,
  project_name text,
  invited_by uuid references auth.users(id) on delete set null,
  invited_by_name text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (organization_id, email)
);

create index if not exists idx_team_invitations_email_lower on public.team_invitations (lower(trim(email)), status);
create index if not exists idx_team_invitations_org on public.team_invitations (organization_id, status);

-- 5. Security helper functions
create or replace function public.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = p_org_id
      and user_id = auth.uid()
      and status = 'active'
  );
$$;

create or replace function public.is_org_admin_or_owner(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = p_org_id
      and user_id = auth.uid()
      and status = 'active'
      and role in ('owner', 'admin')
  );
$$;

create or replace function public.get_plan_team_limit(p_plan text)
returns integer
language sql
immutable
as $$
  select case lower(trim(coalesce(p_plan, 'standard')))
    when 'prime' then 5
    when 'enterprise' then 5
    when 'professional' then 3
    when 'studio' then 3
    when 'pro' then 3
    else 2
  end;
$$;

create or replace function public.get_plan_project_limit(p_plan text)
returns integer
language sql
immutable
as $$
  select case lower(trim(coalesce(p_plan, 'standard')))
    when 'prime' then null
    when 'enterprise' then null
    when 'professional' then 3
    when 'studio' then 3
    when 'pro' then 3
    else 1
  end;
$$;

-- 6. RLS Policies for organization_members, team_invitations, organizations, and profiles
alter table public.organization_members enable row level security;
alter table public.team_invitations enable row level security;

drop policy if exists "Members can view org memberships" on public.organization_members;
create policy "Members can view org memberships"
  on public.organization_members for select
  using (user_id = auth.uid() or public.is_org_member(organization_id));

drop policy if exists "Owners and admins manage org members" on public.organization_members;
create policy "Owners and admins manage org members"
  on public.organization_members for all
  using (public.is_org_admin_or_owner(organization_id))
  with check (public.is_org_admin_or_owner(organization_id));

drop policy if exists "Org members and invitees read invitations" on public.team_invitations;
create policy "Org members and invitees read invitations"
  on public.team_invitations for select
  using (
    public.is_org_member(organization_id)
    or lower(trim(email)) = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
  );

drop policy if exists "Owners and admins manage invitations" on public.team_invitations;
create policy "Owners and admins manage invitations"
  on public.team_invitations for all
  using (public.is_org_admin_or_owner(organization_id))
  with check (public.is_org_admin_or_owner(organization_id));

-- Allow users to view all organizations they belong to
drop policy if exists "Users can view their own organization" on public.organizations;
create policy "Users can view their own organization"
  on public.organizations for select
  using (id = public.current_user_org_id() or public.is_org_member(id));

drop policy if exists "Organization owners can update their organization" on public.organizations;
create policy "Organization owners can update their organization"
  on public.organizations for update
  using (id = public.current_user_org_id() and public.is_org_admin_or_owner(id));

-- Profiles RLS updates: users can always read/insert/update their own profile row
drop policy if exists "Users can view profiles in their organization" on public.profiles;
create policy "Users can view profiles in their organization"
  on public.profiles for select
  using (id = auth.uid() or organization_id = public.current_user_org_id() or public.is_org_member(organization_id));

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (id = auth.uid());

-- 7. Guard profiles.organization_id and profiles.role from client-side tampering
create or replace function public.prevent_self_role_escalation()
returns trigger as $$
declare
  v_caller_role text;
begin
  -- Trusted RPC workspace switch / org creation bypass
  if current_setting('app.switching_org', true) = 'true' then
    return new;
  end if;

  -- Prevent users from moving themselves into another organization directly
  if new.organization_id is distinct from old.organization_id then
    if old.organization_id is not null then
      raise exception 'Workspace switches must be performed through switch_active_organization.';
    end if;
  end if;

  if new.role is not distinct from old.role then
    return new;
  end if;

  select role into v_caller_role
  from public.organization_members
  where organization_id = new.organization_id
    and user_id = auth.uid()
    and status = 'active'
  limit 1;

  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Unauthorized: Only studio owners and admins can modify team roles.';
  end if;

  if (old.role = 'owner' or new.role = 'owner') and v_caller_role <> 'owner' then
    raise exception 'Unauthorized: Only studio owners can assign or modify the owner role.';
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists trg_prevent_role_escalation on public.profiles;
create trigger trg_prevent_role_escalation
  before update on public.profiles
  for each row
  execute function public.prevent_self_role_escalation();

-- 8. Core RPCs for signup bootstrap, email invites, workspace switching, & subscription plans

-- 8.1 Ensure a starter profile row exists immediately after signup/login and sync pending invites
create or replace function public.sync_my_invitations()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_full_name text;
  v_profile public.profiles%rowtype;
  v_inv record;
  v_first_org_id uuid;
  v_first_role text;
  v_synced_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_email = '' then
    select lower(trim(email)) into v_email from auth.users where id = v_uid;
  end if;

  select coalesce(nullif(trim(raw_user_meta_data ->> 'full_name'), ''), split_part(v_email, '@', 1))
  into v_full_name
  from auth.users where id = v_uid;

  insert into public.profiles (id, email, full_name, role, account_status)
  values (v_uid, v_email, v_full_name, 'member', 'pending_profile')
  on conflict (id) do update set
    email = coalesce(public.profiles.email, excluded.email);

  select * into v_profile from public.profiles where id = v_uid;

  for v_inv in
    select *
    from public.team_invitations
    where lower(trim(email)) = v_email
      and status = 'pending'
    order by created_at asc
  loop
    insert into public.organization_members (
      organization_id, user_id, email, full_name, role, status, invited_by
    ) values (
      v_inv.organization_id,
      v_uid,
      v_email,
      coalesce(nullif(trim(v_profile.full_name), ''), v_full_name),
      v_inv.role,
      'active',
      v_inv.invited_by
    )
    on conflict (organization_id, user_id) do update set
      status = 'active',
      role = excluded.role;

    update public.team_invitations
    set status = 'accepted', accepted_at = now()
    where id = v_inv.id;

    if v_first_org_id is null then
      v_first_org_id := v_inv.organization_id;
      v_first_role := v_inv.role;
    end if;

    v_synced_count := v_synced_count + 1;
  end loop;

  -- If user has no active organization yet and has an invited workspace, activate it automatically
  if v_profile.organization_id is null then
    if v_first_org_id is null then
      select organization_id, role into v_first_org_id, v_first_role
      from public.organization_members
      where user_id = v_uid and status = 'active'
      order by created_at asc
      limit 1;
    end if;

    if v_first_org_id is not null then
      perform set_config('app.switching_org', 'true', true);
      update public.profiles
      set
        organization_id = v_first_org_id,
        role = coalesce(v_first_role, 'member')
      where id = v_uid;
    end if;
  end if;

  return jsonb_build_object(
    'synced_invitations', v_synced_count,
    'active_organization_id', coalesce(v_profile.organization_id, v_first_org_id)
  );
end;
$$;

grant execute on function public.sync_my_invitations to authenticated;

-- 8.2 Complete lightweight profile for an invited member (skips creating personal studio/trial gate)
create or replace function public.complete_invited_profile(
  p_full_name text,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_has_membership boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  perform public.sync_my_invitations();

  select exists (
    select 1 from public.organization_members
    where user_id = v_uid and status = 'active'
  ) into v_has_membership;

  if not v_has_membership then
    raise exception 'No active workspace invitation found for your account.';
  end if;

  update public.profiles
  set
    full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
    phone = coalesce(nullif(trim(p_phone), ''), phone),
    account_status = 'active'
  where id = v_uid;

  update public.organization_members
  set full_name = coalesce(nullif(trim(p_full_name), ''), full_name)
  where user_id = v_uid;

  return jsonb_build_object('success', true);
end;
$$;

grant execute on function public.complete_invited_profile to authenticated;

-- 8.3 Updated atomic trial/studio setup RPC (supports standard/professional/prime + multi-org)
create or replace function public.create_trial_organization(
  org_name text,
  full_name text,
  phone text default null,
  plan_name text default 'standard',
  city_name text default null,
  business_type_name text default null,
  sub_status text default 'pending_approval'
)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
  v_email text;
  v_org_id uuid;
  v_trial_start timestamptz := now();
  v_trial_end timestamptz := now() + interval '7 days';
  v_clean_plan text := coalesce(nullif(lower(trim(plan_name)), ''), 'standard');
  v_clean_status text := coalesce(nullif(lower(trim(sub_status)), ''), 'pending_approval');
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Unauthorized: User must be signed in to create an organization.';
  end if;

  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_email = '' then
    select lower(trim(email)) into v_email from auth.users where id = v_user_id;
  end if;

  if v_clean_status not in ('trial', 'active_trial', 'pending_approval', 'active') then
    v_clean_status := 'pending_approval';
  end if;

  -- Check if user already has a personal organization
  select personal_organization_id into v_org_id
  from public.profiles
  where id = v_user_id;

  if v_org_id is null then
    insert into public.organizations (
      name,
      owner_user_id,
      subscription_status,
      trial_started_at,
      trial_ends_at,
      plan,
      city
    ) values (
      coalesce(nullif(trim(org_name), ''), 'My Interior Studio'),
      v_user_id,
      v_clean_status,
      v_trial_start,
      v_trial_end,
      v_clean_plan,
      city_name
    ) returning id into v_org_id;
  else
    update public.organizations
    set
      name = coalesce(nullif(trim(org_name), ''), name),
      city = coalesce(city_name, city)
    where id = v_org_id;
  end if;

  perform set_config('app.switching_org', 'true', true);

  insert into public.profiles (
    id,
    organization_id,
    personal_organization_id,
    email,
    full_name,
    studio_name,
    role,
    phone,
    city,
    business_type,
    account_status
  ) values (
    v_user_id,
    v_org_id,
    v_org_id,
    v_email,
    coalesce(nullif(trim(full_name), ''), 'Studio Owner'),
    coalesce(nullif(trim(org_name), ''), 'My Interior Studio'),
    'owner',
    phone,
    city_name,
    business_type_name,
    case when v_clean_status in ('active', 'active_trial', 'trial') then 'active' else 'pending_approval' end
  )
  on conflict (id) do update set
    organization_id = v_org_id,
    personal_organization_id = v_org_id,
    email = coalesce(public.profiles.email, excluded.email),
    full_name = excluded.full_name,
    studio_name = excluded.studio_name,
    phone = coalesce(excluded.phone, public.profiles.phone),
    city = coalesce(excluded.city, public.profiles.city),
    business_type = coalesce(excluded.business_type, public.profiles.business_type),
    role = 'owner',
    account_status = case when v_clean_status in ('active', 'active_trial', 'trial') then 'active' else 'pending_approval' end;

  insert into public.organization_members (
    organization_id, user_id, email, full_name, role, status
  ) values (
    v_org_id, v_user_id, v_email, coalesce(nullif(trim(full_name), ''), 'Studio Owner'), 'owner', 'active'
  )
  on conflict (organization_id, user_id) do update set
    role = 'owner',
    status = 'active',
    full_name = excluded.full_name;

  return json_build_object(
    'organization_id', v_org_id,
    'user_id', v_user_id,
    'plan', v_clean_plan,
    'subscription_status', v_clean_status,
    'trial_ends_at', v_trial_end
  );
end;
$$;

grant execute on function public.create_trial_organization to authenticated;

-- 8.4 Activate paid subscription plan or submit 7-day trial request for caller's personal studio
create or replace function public.update_my_subscription(
  p_status text,
  p_plan text default 'standard'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_clean_plan text := coalesce(nullif(lower(trim(p_plan)), ''), 'standard');
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select coalesce(personal_organization_id, organization_id) into v_org_id
  from public.profiles where id = v_uid;

  if v_org_id is null then
    raise exception 'No studio organization found to update subscription.';
  end if;

  if not exists (
    select 1 from public.organization_members
    where organization_id = v_org_id and user_id = v_uid and role in ('owner', 'admin')
  ) then
    raise exception 'Only studio owners or admins can update subscription settings.';
  end if;

  update public.organizations
  set
    subscription_status = p_status,
    plan = v_clean_plan
  where id = v_org_id;

  update public.profiles
  set account_status = case
    when p_status in ('active', 'active_trial', 'trial') then 'active'
    when p_status = 'pending_approval' then 'pending_approval'
    else account_status
  end
  where id = v_uid;

  return jsonb_build_object(
    'organization_id', v_org_id,
    'subscription_status', p_status,
    'plan', v_clean_plan
  );
end;
$$;

grant execute on function public.update_my_subscription to authenticated;

-- 8.5 Invite team member by email ONLY (no temp password), enforcing subscription limit
create or replace function public.invite_team_member(
  p_email text,
  p_role text default 'designer',
  p_project_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_org public.organizations%rowtype;
  v_inviter_name text;
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_role text := coalesce(nullif(lower(trim(p_role)), ''), 'designer');
  v_project_name text;
  v_team_limit integer;
  v_used_slots integer;
  v_invite_id uuid;
  v_existing_user_id uuid;
  v_existing_name text;
  v_caller_role text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if v_clean_email = '' or position('@' in v_clean_email) = 0 then
    raise exception 'A valid email address is required.';
  end if;

  if v_clean_role not in ('admin', 'designer', 'supervisor', 'member') then
    v_clean_role := 'designer';
  end if;

  v_org_id := public.current_user_org_id();
  if v_org_id is null then
    raise exception 'No active studio workspace found.';
  end if;

  select role into v_caller_role
  from public.organization_members
  where organization_id = v_org_id and user_id = v_uid and status = 'active';

  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Only studio owners or admins can invite team members.';
  end if;

  select * into v_org from public.organizations where id = v_org_id;
  select full_name into v_inviter_name from public.profiles where id = v_uid;

  if p_project_id is not null then
    select name into v_project_name
    from public.projects
    where id = p_project_id and organization_id = v_org_id;
    if v_project_name is null then
      raise exception 'Selected project does not belong to this workspace.';
    end if;
  end if;

  v_team_limit := public.get_plan_team_limit(v_org.plan);

  -- Count existing non-owner members + pending invitations (excluding re-invites for same email)
  select
    (select count(*) from public.organization_members
     where organization_id = v_org_id and status = 'active' and role <> 'owner'
       and lower(trim(email)) <> v_clean_email)
    +
    (select count(*) from public.team_invitations
     where organization_id = v_org_id and status = 'pending'
       and lower(trim(email)) <> v_clean_email)
  into v_used_slots;

  if v_used_slots >= v_team_limit then
    raise exception 'Team limit reached: Your % plan allows up to % team member accounts. Please upgrade your subscription to invite more.', coalesce(v_org.plan, 'standard'), v_team_limit;
  end if;

  insert into public.team_invitations (
    organization_id,
    organization_name,
    email,
    role,
    project_id,
    project_name,
    invited_by,
    invited_by_name,
    status
  ) values (
    v_org_id,
    v_org.name,
    v_clean_email,
    v_clean_role,
    p_project_id,
    v_project_name,
    v_uid,
    coalesce(v_inviter_name, 'Studio Owner'),
    'pending'
  )
  on conflict (organization_id, email) do update set
    role = excluded.role,
    project_id = excluded.project_id,
    project_name = excluded.project_name,
    invited_by = excluded.invited_by,
    invited_by_name = excluded.invited_by_name,
    status = 'pending',
    accepted_at = null
  returning id into v_invite_id;

  -- Check if invitee already has an account; if so, immediately grant membership so it shows in their top-right dropdown!
  select u.id, coalesce(p.full_name, split_part(v_clean_email, '@', 1))
  into v_existing_user_id, v_existing_name
  from auth.users u
  left join public.profiles p on p.id = u.id
  where lower(trim(u.email)) = v_clean_email
  limit 1;

  if v_existing_user_id is not null then
    insert into public.organization_members (
      organization_id, user_id, email, full_name, role, status, invited_by
    ) values (
      v_org_id, v_existing_user_id, v_clean_email, v_existing_name, v_clean_role, 'active', v_uid
    )
    on conflict (organization_id, user_id) do update set
      role = excluded.role,
      status = 'active';

    update public.team_invitations
    set status = 'accepted', accepted_at = now()
    where id = v_invite_id;
  end if;

  return jsonb_build_object(
    'invitation_id', v_invite_id,
    'organization_id', v_org_id,
    'organization_name', v_org.name,
    'inviter_name', coalesce(v_inviter_name, 'Studio Owner'),
    'email', v_clean_email,
    'role', v_clean_role,
    'project_id', p_project_id,
    'project_name', v_project_name,
    'already_registered', (v_existing_user_id is not null),
    'status', case when v_existing_user_id is not null then 'accepted' else 'pending' end
  );
end;
$$;

grant execute on function public.invite_team_member to authenticated;

-- 8.6 Return all workspaces & projects accessible by current user (for top-right account dropdown!)
create or replace function public.get_my_workspaces_and_projects()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_active_org_id uuid;
  v_result jsonb;
begin
  if v_uid is null then
    return '[]'::jsonb;
  end if;

  -- Sync any pending email invitations first
  perform public.sync_my_invitations();

  select organization_id into v_active_org_id
  from public.profiles where id = v_uid;

  select coalesce(jsonb_agg(ws_row order by is_personal desc, created_at asc), '[]'::jsonb)
  into v_result
  from (
    select
      o.id as organization_id,
      o.name as organization_name,
      om.role,
      o.plan,
      o.subscription_status,
      o.trial_ends_at,
      (o.owner_user_id = v_uid) as is_personal,
      (o.id = v_active_org_id) as is_active,
      om.created_at,
      coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', pr.id,
            'name', pr.name,
            'status', pr.status,
            'location', pr.location,
            'progress', pr.progress
          )
          order by pr.created_at desc
        )
        from public.projects pr
        where pr.organization_id = o.id
      ), '[]'::jsonb) as projects
    from public.organization_members om
    join public.organizations o on o.id = om.organization_id
    where om.user_id = v_uid and om.status = 'active'
  ) ws_row;

  return v_result;
end;
$$;

grant execute on function public.get_my_workspaces_and_projects to authenticated;

-- 8.7 Switch active workspace in profiles cleanly
create or replace function public.switch_active_organization(p_target_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_member_role text;
  v_org public.organizations%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select role into v_member_role
  from public.organization_members
  where organization_id = p_target_org_id
    and user_id = v_uid
    and status = 'active';

  if v_member_role is null then
    raise exception 'You do not have access to the selected workspace.';
  end if;

  perform set_config('app.switching_org', 'true', true);

  update public.profiles
  set
    organization_id = p_target_org_id,
    role = v_member_role,
    account_status = 'active'
  where id = v_uid;

  select * into v_org from public.organizations where id = p_target_org_id;

  return jsonb_build_object(
    'organization_id', v_org.id,
    'name', v_org.name,
    'plan', v_org.plan,
    'subscription_status', v_org.subscription_status,
    'trial_ends_at', v_org.trial_ends_at,
    'role', v_member_role
  );
end;
$$;

grant execute on function public.switch_active_organization to authenticated;

-- 8.8 Return combined active members + pending invitations for TeamPage
create or replace function public.get_org_team_members(p_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_members jsonb;
  v_invites jsonb;
begin
  if auth.uid() is null or not public.is_org_member(p_org_id) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', om.user_id,
      'membership_id', om.id,
      'organization_id', om.organization_id,
      'full_name', coalesce(nullif(trim(p.full_name), ''), nullif(trim(om.full_name), ''), split_part(om.email, '@', 1)),
      'email', om.email,
      'role', om.role,
      'phone', coalesce(p.phone, ''),
      'avatar_url', p.avatar_url,
      'status', 'Active',
      'is_invite', false,
      'created_at', om.created_at
    )
    order by (case when om.role = 'owner' then 0 else 1 end), om.created_at asc
  ), '[]'::jsonb)
  into v_members
  from public.organization_members om
  left join public.profiles p on p.id = om.user_id
  where om.organization_id = p_org_id and om.status = 'active';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', ti.id,
      'organization_id', ti.organization_id,
      'full_name', split_part(ti.email, '@', 1),
      'email', ti.email,
      'role', ti.role,
      'phone', '',
      'status', 'Invited',
      'is_invite', true,
      'project_id', ti.project_id,
      'project_name', ti.project_name,
      'created_at', ti.created_at
    )
    order by ti.created_at desc
  ), '[]'::jsonb)
  into v_invites
  from public.team_invitations ti
  where ti.organization_id = p_org_id and ti.status = 'pending';

  return v_members || v_invites;
end;
$$;

grant execute on function public.get_org_team_members to authenticated;

-- 8.9 Update member role safely
create or replace function public.update_org_member_role(
  p_member_user_id uuid,
  p_new_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid := public.current_user_org_id();
  v_caller_role text;
  v_target_role text;
begin
  if auth.uid() is null or v_org_id is null then
    raise exception 'Unauthorized.';
  end if;

  if p_new_role not in ('admin', 'designer', 'supervisor', 'member') then
    raise exception 'Invalid role specified.';
  end if;

  select role into v_caller_role
  from public.organization_members
  where organization_id = v_org_id and user_id = auth.uid() and status = 'active';

  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Only studio owners and admins can change member roles.';
  end if;

  select role into v_target_role
  from public.organization_members
  where organization_id = v_org_id and user_id = p_member_user_id;

  if v_target_role = 'owner' then
    raise exception 'Primary Owner role cannot be reassigned.';
  end if;

  update public.organization_members
  set role = p_new_role
  where organization_id = v_org_id and user_id = p_member_user_id;

  perform set_config('app.switching_org', 'true', true);
  update public.profiles
  set role = p_new_role
  where id = p_member_user_id and organization_id = v_org_id;
end;
$$;

grant execute on function public.update_org_member_role to authenticated;

-- 8.10 Remove team member OR revoke pending invite
create or replace function public.remove_team_member_or_invite(
  p_target_id uuid,
  p_is_invite boolean default false
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid := public.current_user_org_id();
  v_caller_role text;
  v_target_role text;
  v_target_email text;
  v_personal_org uuid;
begin
  if auth.uid() is null or v_org_id is null then
    raise exception 'Unauthorized.';
  end if;

  select role into v_caller_role
  from public.organization_members
  where organization_id = v_org_id and user_id = auth.uid() and status = 'active';

  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Only studio owners and admins can remove team members.';
  end if;

  if p_is_invite then
    delete from public.team_invitations
    where id = p_target_id and organization_id = v_org_id;
    return;
  end if;

  select role, email into v_target_role, v_target_email
  from public.organization_members
  where organization_id = v_org_id and user_id = p_target_id;

  if v_target_role = 'owner' then
    raise exception 'Primary Owner cannot be removed.';
  end if;

  delete from public.organization_members
  where organization_id = v_org_id and user_id = p_target_id;

  if v_target_email is not null then
    delete from public.team_invitations
    where organization_id = v_org_id and lower(trim(email)) = lower(trim(v_target_email));
  end if;

  -- If the removed user's currently selected workspace was this org, switch them back to their personal org (or null)
  select personal_organization_id into v_personal_org
  from public.profiles where id = p_target_id;

  perform set_config('app.switching_org', 'true', true);
  update public.profiles
  set
    organization_id = case when organization_id = v_org_id then v_personal_org else organization_id end,
    role = case when organization_id = v_org_id and v_personal_org is not null then 'owner' else role end
  where id = p_target_id;
end;
$$;

grant execute on function public.remove_team_member_or_invite to authenticated;
