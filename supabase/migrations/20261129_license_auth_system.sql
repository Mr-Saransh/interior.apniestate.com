-- ==============================================================================
-- APNI ESTATE INTERIORS - LICENSE-BASED MULTI-COMPANY AUTH & TEAM SYSTEM
-- Supports:
-- 1. Company-issued ID & Password licenses (2 / 3 / 5 accounts per plan)
-- 2. Project limits enforced by plan (2 / 5 / Unlimited)
-- 3. Same email across multiple companies (different pass -> direct company;
--    same pass -> "Choose Company" picker + top-right switcher)
-- 4. Instant license revocation & direct access without paywalls for team seats
-- ==============================================================================

create extension if not exists pgcrypto with schema extensions;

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

-- 2. Relax profiles FK so both studio owners & company licenses hold clean profile mirrors
alter table if exists public.profiles drop constraint if exists profiles_id_fkey;
alter table if exists public.profiles alter column organization_id drop not null;
alter table if exists public.profiles
  add column if not exists email text,
  add column if not exists studio_name text,
  add column if not exists city text,
  add column if not exists business_type text,
  add column if not exists account_status text default 'active';

-- 3. Owner accounts table (created via Create Account + Zoho OTP)
create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  full_name text not null default '',
  studio_name text not null default '',
  phone text default '',
  city text default '',
  business_type text default '',
  account_status text not null default 'pending_profile'
    check (account_status in ('pending_profile', 'pending_approval', 'active', 'expired', 'rejected')),
  organization_id uuid references public.organizations(id) on delete set null,
  email_verified boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_users_email on public.app_users (lower(trim(email)));
drop trigger if exists trg_app_users_updated_at on public.app_users;
create trigger trg_app_users_updated_at
  before update on public.app_users
  for each row execute function public.set_updated_at();

-- 4. Company-issued team member licenses (ID + Password per organization)
-- Different organizations CAN issue licenses for the same email with same or different passwords!
create table if not exists public.company_licenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  full_name text not null,
  role text not null default 'designer' check (role in ('admin', 'designer', 'supervisor', 'member')),
  phone text default '',
  password_hash text not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, email)
);

create index if not exists idx_company_licenses_org on public.company_licenses (organization_id, status);
create index if not exists idx_company_licenses_email on public.company_licenses (lower(trim(email)), status);
drop trigger if exists trg_company_licenses_updated_at on public.company_licenses;
create trigger trg_company_licenses_updated_at
  before update on public.company_licenses
  for each row execute function public.set_updated_at();

-- 5. Session store (bound via x-apni-session HTTP header)
create table if not exists public.app_sessions (
  token text primary key,
  user_id uuid not null,
  account_type text not null check (account_type in ('owner', 'license')),
  organization_id uuid references public.organizations(id) on delete cascade,
  license_id uuid references public.company_licenses(id) on delete cascade,
  email text not null,
  role text not null default 'member',
  allowed_switch_targets jsonb not null default '[]'::jsonb,
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now()
);

create index if not exists idx_app_sessions_license on public.app_sessions (license_id);
create index if not exists idx_app_sessions_org on public.app_sessions (organization_id);

-- Protect sensitive credential & session tables from direct REST reads/writes
alter table public.app_users enable row level security;
alter table public.company_licenses enable row level security;
alter table public.app_sessions enable row level security;

-- 6. Unified Session & Identity Helpers (works seamlessly with x-apni-session OR Supabase auth.uid)
create or replace function public.current_app_session_token()
returns text
language sql
stable
as $$
  select nullif(trim(coalesce((current_setting('request.headers', true)::jsonb ->> 'x-apni-session'), '')), '');
$$;

create or replace function public.current_app_user_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select s.user_id
      from public.app_sessions s
      left join public.company_licenses l on l.id = s.license_id
      where s.token = public.current_app_session_token()
        and s.expires_at > now()
        and (s.license_id is null or l.status = 'active')
      limit 1
    ),
    auth.uid()
  );
$$;

create or replace function public.current_user_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select s.organization_id
      from public.app_sessions s
      left join public.company_licenses l on l.id = s.license_id
      where s.token = public.current_app_session_token()
        and s.expires_at > now()
        and (s.license_id is null or l.status = 'active')
      limit 1
    ),
    (select organization_id from public.profiles where id = auth.uid() limit 1)
  );
$$;

-- 7. Plan Limits (2 / 3 / 5 Team Licenses and 2 / 5 / Unlimited Projects)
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
    when 'professional' then 5
    when 'studio' then 5
    when 'pro' then 5
    else 2
  end;
$$;

-- Enforce project creation limit on DB insert as well
create or replace function public.enforce_project_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan text;
  v_limit integer;
  v_count integer;
begin
  select plan into v_plan from public.organizations where id = new.organization_id;
  v_limit := public.get_plan_project_limit(v_plan);
  if v_limit is not null then
    select count(*) into v_count from public.projects where organization_id = new.organization_id;
    if v_count >= v_limit then
      raise exception 'Project limit reached: Your % plan allows up to % projects. Upgrade to add more.', coalesce(v_plan, 'standard'), v_limit;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_project_plan_limit on public.projects;
create trigger trg_enforce_project_plan_limit
  before insert on public.projects
  for each row execute function public.enforce_project_plan_limit();

-- Relax profiles RLS cleanly so license sessions can read team profiles in their org
drop policy if exists "Users can view their own organization" on public.organizations;
create policy "Users can view their own organization"
  on public.organizations for select
  using (id = public.current_user_org_id());

drop policy if exists "Organization owners can update their organization" on public.organizations;
create policy "Organization owners can update their organization"
  on public.organizations for update
  using (id = public.current_user_org_id());

drop policy if exists "Users can view profiles in their organization" on public.profiles;
create policy "Users can view profiles in their organization"
  on public.profiles for select
  using (id = public.current_app_user_id() or organization_id = public.current_user_org_id());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (id = public.current_app_user_id());

-- 8. Core Authentication, Multi-Company Selection & License RPCs

create or replace function public.app_check_email_available(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_clean text := lower(trim(coalesce(p_email, '')));
  v_exists boolean;
begin
  select exists(select 1 from public.app_users where lower(trim(email)) = v_clean) into v_exists;
  return jsonb_build_object('exists', v_exists);
end;
$$;

grant execute on function public.app_check_email_available(text) to anon, authenticated;

create or replace function public.app_register_owner(
  p_email text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_user_id uuid;
  v_token text;
  v_default_name text;
begin
  if v_clean_email = '' or position('@' in v_clean_email) = 0 then
    raise exception 'Valid email address is required.';
  end if;
  if p_password is null or length(p_password) < 6 then
    raise exception 'Password must be at least 6 characters.';
  end if;
  if exists(select 1 from public.app_users where lower(trim(email)) = v_clean_email) then
    raise exception 'An owner studio account with this email already exists. Please sign in instead.';
  end if;

  v_default_name := split_part(v_clean_email, '@', 1);

  insert into public.app_users (email, password_hash, full_name, account_status)
  values (
    v_clean_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    v_default_name,
    'pending_profile'
  ) returning id into v_user_id;

  insert into public.profiles (id, email, full_name, role, account_status)
  values (v_user_id, v_clean_email, v_default_name, 'owner', 'pending_profile')
  on conflict (id) do update set
    email = excluded.email,
    full_name = excluded.full_name,
    role = 'owner',
    account_status = 'pending_profile';

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.app_sessions (token, user_id, account_type, organization_id, email, role)
  values (v_token, v_user_id, 'owner', null, v_clean_email, 'owner');

  return jsonb_build_object(
    'session_token', v_token,
    'user_id', v_user_id,
    'email', v_clean_email,
    'account_status', 'pending_profile'
  );
end;
$$;

grant execute on function public.app_register_owner(text, text) to anon, authenticated;

-- Multi-company Login RPC:
-- Matches BOTH owner accounts and active company_licenses by (email, password).
-- Different passwords for different companies automatically open the matching company.
-- Same email & same password across 2+ companies lets user pick which company to open!
create or replace function public.app_login(
  p_email text,
  p_password text,
  p_preferred_org_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_matches jsonb := '[]'::jsonb;
  v_owner record;
  v_lic record;
  v_projects jsonb;
  v_chosen jsonb;
  v_token text;
begin
  if v_clean_email = '' or coalesce(p_password, '') = '' then
    raise exception 'Email and password are required.';
  end if;

  -- 1. Check owner account match
  for v_owner in
    select
      u.*,
      o.id as org_id,
      o.name as org_name,
      o.plan as org_plan,
      o.subscription_status as org_status,
      o.trial_ends_at as org_trial_ends
    from public.app_users u
    left join public.organizations o on o.id = u.organization_id
    where lower(trim(u.email)) = v_clean_email
      and u.password_hash = extensions.crypt(p_password, u.password_hash)
  loop
    v_projects := '[]'::jsonb;
    if v_owner.org_id is not null then
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status, 'location', p.location) order by p.created_at desc), '[]'::jsonb)
      into v_projects
      from public.projects p where p.organization_id = v_owner.org_id;
    end if;

    v_matches := v_matches || jsonb_build_array(jsonb_build_object(
      'company_id', v_owner.org_id,
      'company_name', coalesce(nullif(trim(v_owner.org_name), ''), nullif(trim(v_owner.studio_name), ''), 'My Studio'),
      'role', 'owner',
      'account_type', 'owner',
      'user_id', v_owner.id,
      'license_id', null,
      'plan', coalesce(v_owner.org_plan, 'standard'),
      'subscription_status', coalesce(v_owner.org_status, v_owner.account_status),
      'account_status', v_owner.account_status,
      'trial_ends_at', v_owner.org_trial_ends,
      'full_name', coalesce(nullif(trim(v_owner.full_name), ''), split_part(v_clean_email, '@', 1)),
      'email', v_clean_email,
      'phone', v_owner.phone,
      'city', coalesce(v_owner.city, ''),
      'business_type', coalesce(v_owner.business_type, ''),
      'projects', v_projects
    ));
  end loop;

  -- 2. Check all active company licenses matching this email + password
  for v_lic in
    select
      l.*,
      o.name as org_name,
      o.plan as org_plan,
      o.subscription_status as org_status,
      o.trial_ends_at as org_trial_ends
    from public.company_licenses l
    join public.organizations o on o.id = l.organization_id
    where lower(trim(l.email)) = v_clean_email
      and l.status = 'active'
      and l.password_hash = extensions.crypt(p_password, l.password_hash)
    order by l.created_at asc
  loop
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status, 'location', p.location) order by p.created_at desc), '[]'::jsonb)
    into v_projects
    from public.projects p where p.organization_id = v_lic.organization_id;

    v_matches := v_matches || jsonb_build_array(jsonb_build_object(
      'company_id', v_lic.organization_id,
      'company_name', v_lic.org_name,
      'role', v_lic.role,
      'account_type', 'license',
      'user_id', v_lic.id,
      'license_id', v_lic.id,
      'plan', coalesce(v_lic.org_plan, 'standard'),
      'subscription_status', case when coalesce(v_lic.org_status, '') in ('pending_profile', 'pending_approval') then 'active' else coalesce(v_lic.org_status, 'active') end,
      'account_status', 'active',
      'trial_ends_at', v_lic.org_trial_ends,
      'full_name', v_lic.full_name,
      'email', v_clean_email,
      'phone', coalesce(v_lic.phone, ''),
      'city', '',
      'business_type', '',
      'projects', v_projects
    ));
  end loop;

  if jsonb_array_length(v_matches) = 0 then
    raise exception 'Invalid email or password (or your company license was revoked).';
  end if;

  if jsonb_array_length(v_matches) > 1 and p_preferred_org_id is null then
    return jsonb_build_object(
      'requires_company_selection', true,
      'companies', v_matches
    );
  end if;

  -- Pick chosen company
  if p_preferred_org_id is not null then
    select item into v_chosen
    from jsonb_array_elements(v_matches) as item
    where (item ->> 'company_id')::uuid = p_preferred_org_id
    limit 1;
  end if;

  if v_chosen is null then
    v_chosen := v_matches -> 0;
  end if;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');

  insert into public.app_sessions (
    token,
    user_id,
    account_type,
    organization_id,
    license_id,
    email,
    role,
    allowed_switch_targets
  ) values (
    v_token,
    (v_chosen ->> 'user_id')::uuid,
    v_chosen ->> 'account_type',
    nullif(v_chosen ->> 'company_id', '')::uuid,
    nullif(v_chosen ->> 'license_id', '')::uuid,
    v_clean_email,
    v_chosen ->> 'role',
    v_matches
  );

  return jsonb_build_object(
    'requires_company_selection', false,
    'session_token', v_token,
    'active_company', v_chosen,
    'companies', v_matches
  );
end;
$$;

grant execute on function public.app_login(text, text, uuid) to anon, authenticated;

-- Retrieve current active session + fresh organization & switchable company list
create or replace function public.app_get_session()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
  v_lic public.company_licenses%rowtype;
  v_user public.app_users%rowtype;
  v_org public.organizations%rowtype;
  v_companies jsonb := '[]'::jsonb;
  v_item jsonb;
  v_org_id uuid;
  v_projects jsonb;
  v_switch_org record;
begin
  if v_token is null then
    return jsonb_build_object('valid', false);
  end if;

  select * into v_sess
  from public.app_sessions
  where token = v_token and expires_at > now();

  if v_sess.token is null then
    return jsonb_build_object('valid', false);
  end if;

  -- If logged into a license, verify license has NOT been revoked
  if v_sess.account_type = 'license' then
    select * into v_lic
    from public.company_licenses
    where id = v_sess.license_id and status = 'active';
    if v_lic.id is null then
      delete from public.app_sessions where token = v_token;
      return jsonb_build_object('valid', false, 'revoked', true);
    end if;
  else
    select * into v_user from public.app_users where id = v_sess.user_id;
    if v_user.id is null then
      return jsonb_build_object('valid', false);
    end if;
  end if;

  if v_sess.organization_id is not null then
    select * into v_org from public.organizations where id = v_sess.organization_id;
  end if;

  -- Rebuild fresh projects for each company inside allowed_switch_targets
  for v_item in select * from jsonb_array_elements(v_sess.allowed_switch_targets)
  loop
    v_org_id := nullif(v_item ->> 'company_id', '')::uuid;
    if v_org_id is not null then
      -- Skip if license was revoked since login
      if (v_item ->> 'account_type') = 'license' and not exists (
        select 1 from public.company_licenses
        where id = (v_item ->> 'license_id')::uuid and status = 'active'
      ) then
        continue;
      end if;

      select * into v_switch_org from public.organizations where id = v_org_id;
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status, 'location', p.location) order by p.created_at desc), '[]'::jsonb)
      into v_projects
      from public.projects p where p.organization_id = v_org_id;

      v_companies := v_companies || jsonb_build_array(jsonb_build_object(
        'organization_id', v_org_id,
        'organization_name', coalesce(v_switch_org.name, v_item ->> 'company_name'),
        'role', v_item ->> 'role',
        'plan', coalesce(v_switch_org.plan, v_item ->> 'plan'),
        'subscription_status', coalesce(v_switch_org.subscription_status, v_item ->> 'subscription_status'),
        'trial_ends_at', coalesce(v_switch_org.trial_ends_at, (v_item ->> 'trial_ends_at')::timestamptz),
        'is_personal', (v_item ->> 'account_type') = 'owner',
        'is_active', v_org_id = v_sess.organization_id,
        'projects', v_projects
      ));
    end if;
  end loop;

  return jsonb_build_object(
    'valid', true,
    'account_type', v_sess.account_type,
    'user_id', v_sess.user_id,
    'email', v_sess.email,
    'role', v_sess.role,
    'full_name', coalesce(v_lic.full_name, v_user.full_name, split_part(v_sess.email, '@', 1)),
    'phone', coalesce(v_lic.phone, v_user.phone, ''),
    'city', coalesce(v_org.city, v_user.city, ''),
    'business_type', coalesce(v_user.business_type, ''),
    'account_status', case
      when v_sess.account_type = 'license' then 'active'
      else coalesce(v_user.account_status, 'pending_profile')
    end,
    'organization', case when v_org.id is not null then jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'subscription_status', case
        when v_sess.account_type = 'license' and v_org.subscription_status in ('pending_profile', 'pending_approval') then 'active'
        else v_org.subscription_status
      end,
      'plan', v_org.plan,
      'trial_started_at', v_org.trial_started_at,
      'trial_ends_at', v_org.trial_ends_at,
      'city', v_org.city,
      'gst_number', v_org.gst_number,
      'address', v_org.address,
      'company_email', v_org.company_email,
      'company_phone', v_org.company_phone,
      'website', v_org.website,
      'currency', v_org.currency,
      'financial_year_start', v_org.financial_year_start
    ) else null end,
    'companies', v_companies
  );
end;
$$;

grant execute on function public.app_get_session() to anon, authenticated;

-- Switch active company between allowed targets matched on login
create or replace function public.app_switch_company(p_target_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
  v_target jsonb;
begin
  if v_token is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null then
    raise exception 'Session expired.';
  end if;

  select item into v_target
  from jsonb_array_elements(v_sess.allowed_switch_targets) as item
  where nullif(item ->> 'company_id', '')::uuid = p_target_org_id
  limit 1;

  if v_target is null then
    raise exception 'Selected company is not linked to these credentials.';
  end if;

  if (v_target ->> 'account_type') = 'license' and not exists (
    select 1 from public.company_licenses
    where id = (v_target ->> 'license_id')::uuid and status = 'active'
  ) then
    raise exception 'Your license for this company has been revoked.';
  end if;

  update public.app_sessions
  set
    organization_id = p_target_org_id,
    user_id = (v_target ->> 'user_id')::uuid,
    account_type = v_target ->> 'account_type',
    license_id = nullif(v_target ->> 'license_id', '')::uuid,
    role = v_target ->> 'role'
  where token = v_token;

  return public.app_get_session();
end;
$$;

grant execute on function public.app_switch_company(uuid) to anon, authenticated;

-- Complete studio profile for newly registered owner
create or replace function public.app_complete_studio_setup(
  p_studio_name text,
  p_full_name text,
  p_phone text,
  p_city text,
  p_business_type text default 'Turnkey Interior Contractor'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
  v_org_id uuid;
  v_trial_start timestamptz := now();
  v_trial_end timestamptz := now() + interval '7 days';
  v_updated_targets jsonb;
begin
  if v_token is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null or v_sess.account_type <> 'owner' then
    raise exception 'Only registered studio owners can configure studio profiles.';
  end if;

  select organization_id into v_org_id from public.app_users where id = v_sess.user_id;

  if v_org_id is null then
    insert into public.organizations (
      name, owner_user_id, subscription_status, trial_started_at, trial_ends_at, plan, city
    ) values (
      trim(p_studio_name), v_sess.user_id, 'pending_approval', v_trial_start, v_trial_end, 'standard', trim(p_city)
    ) returning id into v_org_id;
  else
    update public.organizations
    set name = trim(p_studio_name), city = trim(p_city)
    where id = v_org_id;
  end if;

  update public.app_users
  set
    organization_id = v_org_id,
    studio_name = trim(p_studio_name),
    full_name = trim(p_full_name),
    phone = trim(p_phone),
    city = trim(p_city),
    business_type = coalesce(nullif(trim(p_business_type), ''), business_type),
    account_status = 'pending_approval'
  where id = v_sess.user_id;

  insert into public.profiles (id, organization_id, email, full_name, studio_name, role, phone, city, business_type, account_status)
  values (v_sess.user_id, v_org_id, v_sess.email, trim(p_full_name), trim(p_studio_name), 'owner', trim(p_phone), trim(p_city), p_business_type, 'pending_approval')
  on conflict (id) do update set
    organization_id = v_org_id,
    full_name = excluded.full_name,
    studio_name = excluded.studio_name,
    phone = excluded.phone,
    city = excluded.city,
    business_type = excluded.business_type,
    account_status = 'pending_approval',
    role = 'owner';

  v_updated_targets := jsonb_build_array(jsonb_build_object(
    'company_id', v_org_id,
    'company_name', trim(p_studio_name),
    'role', 'owner',
    'account_type', 'owner',
    'user_id', v_sess.user_id,
    'license_id', null,
    'plan', 'standard',
    'subscription_status', 'pending_approval',
    'trial_ends_at', v_trial_end
  ));

  update public.app_sessions
  set
    organization_id = v_org_id,
    allowed_switch_targets = v_updated_targets
  where token = v_token;

  return public.app_get_session();
end;
$$;

grant execute on function public.app_complete_studio_setup(text, text, text, text, text) to anon, authenticated;

-- Update subscription plan / request 7-day trial
create or replace function public.app_update_subscription(
  p_status text,
  p_plan text default 'standard'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
  v_clean_plan text := coalesce(nullif(lower(trim(p_plan)), ''), 'standard');
begin
  if v_token is null then
    raise exception 'Authentication required.';
  end if;
  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null or v_sess.organization_id is null then
    raise exception 'No studio organization found.';
  end if;
  if v_sess.role not in ('owner', 'admin') then
    raise exception 'Only studio owners can update subscriptions.';
  end if;

  update public.organizations
  set subscription_status = p_status, plan = v_clean_plan
  where id = v_sess.organization_id;

  update public.app_users
  set account_status = case
    when p_status in ('active', 'active_trial', 'trial') then 'active'
    when p_status = 'pending_approval' then 'pending_approval'
    else account_status
  end
  where id = v_sess.user_id;

  return public.app_get_session();
end;
$$;

grant execute on function public.app_update_subscription(text, text) to anon, authenticated;

-- Create ID + Password License for a Team Member (Enforces 2 / 3 / 5 license limits)
create or replace function public.app_create_license(
  p_email text,
  p_full_name text,
  p_role text default 'designer',
  p_password text default null,
  p_phone text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
  v_org public.organizations%rowtype;
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_role text := coalesce(nullif(lower(trim(p_role)), ''), 'designer');
  v_clean_name text := trim(coalesce(p_full_name, ''));
  v_limit integer;
  v_active_count integer;
  v_license_id uuid;
begin
  if v_token is null then
    raise exception 'Authentication required.';
  end if;
  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null or v_sess.organization_id is null then
    raise exception 'Invalid workspace session.';
  end if;
  if v_sess.role not in ('owner', 'admin') then
    raise exception 'Only Studio Owners or Admins can issue team licenses.';
  end if;
  if v_clean_email = '' or position('@' in v_clean_email) = 0 then
    raise exception 'Valid email address is required.';
  end if;
  if v_clean_name = '' then
    v_clean_name := split_part(v_clean_email, '@', 1);
  end if;
  if v_clean_role not in ('admin', 'designer', 'supervisor', 'member') then
    v_clean_role := 'designer';
  end if;
  if p_password is null or length(p_password) < 6 then
    raise exception 'License password must be at least 6 characters.';
  end if;

  select * into v_org from public.organizations where id = v_sess.organization_id;
  v_limit := public.get_plan_team_limit(v_org.plan);

  select count(*) into v_active_count
  from public.company_licenses
  where organization_id = v_sess.organization_id
    and status = 'active'
    and lower(trim(email)) <> v_clean_email;

  if v_active_count >= v_limit then
    raise exception 'License limit reached: Your % plan allows up to % team member ID & passwords. Upgrade your subscription to add more.', coalesce(v_org.plan, 'standard'), v_limit;
  end if;

  insert into public.company_licenses (
    organization_id, email, full_name, role, phone, password_hash, status, created_by
  ) values (
    v_sess.organization_id,
    v_clean_email,
    v_clean_name,
    v_clean_role,
    coalesce(p_phone, ''),
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    'active',
    v_sess.user_id
  )
  on conflict (organization_id, email) do update set
    full_name = excluded.full_name,
    role = excluded.role,
    phone = excluded.phone,
    password_hash = excluded.password_hash,
    status = 'active'
  returning id into v_license_id;

  -- Upsert mirror profile for task/project creator foreign keys
  insert into public.profiles (id, organization_id, email, full_name, role, phone, account_status)
  values (v_license_id, v_sess.organization_id, v_clean_email, v_clean_name, v_clean_role, coalesce(p_phone, ''), 'active')
  on conflict (id) do update set
    organization_id = v_sess.organization_id,
    full_name = excluded.full_name,
    role = excluded.role,
    phone = excluded.phone,
    account_status = 'active';

  -- Clear older sessions bound to this license so they re-login cleanly with updated pass/role
  delete from public.app_sessions where license_id = v_license_id;

  return jsonb_build_object(
    'id', v_license_id,
    'organization_id', v_sess.organization_id,
    'organization_name', v_org.name,
    'email', v_clean_email,
    'full_name', v_clean_name,
    'role', v_clean_role,
    'phone', coalesce(p_phone, ''),
    'status', 'Active',
    'created_at', now()
  );
end;
$$;

grant execute on function public.app_create_license(text, text, text, text, text) to anon, authenticated;

-- Fetch Owner + Active Licenses for TeamPage
create or replace function public.app_get_org_licenses()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid := public.current_user_org_id();
  v_owners jsonb := '[]'::jsonb;
  v_licenses jsonb := '[]'::jsonb;
begin
  if v_org_id is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'organization_id', u.organization_id,
    'full_name', coalesce(nullif(trim(u.full_name), ''), split_part(u.email, '@', 1)),
    'email', u.email,
    'role', 'owner',
    'phone', coalesce(u.phone, ''),
    'status', 'Active',
    'created_at', u.created_at
  )), '[]'::jsonb)
  into v_owners
  from public.app_users u
  where u.organization_id = v_org_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'organization_id', l.organization_id,
    'full_name', l.full_name,
    'email', l.email,
    'role', l.role,
    'phone', coalesce(l.phone, ''),
    'status', 'Active',
    'created_at', l.created_at
  ) order by l.created_at asc), '[]'::jsonb)
  into v_licenses
  from public.company_licenses l
  where l.organization_id = v_org_id and l.status = 'active';

  return v_owners || v_licenses;
end;
$$;

grant execute on function public.app_get_org_licenses() to anon, authenticated;

-- Revoke License ID & Password immediately
create or replace function public.app_revoke_license(p_license_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
begin
  if v_token is null then raise exception 'Unauthorized.'; end if;
  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null or v_sess.role not in ('owner', 'admin') then
    raise exception 'Only studio owners or admins can revoke team licenses.';
  end if;

  update public.company_licenses
  set status = 'revoked'
  where id = p_license_id and organization_id = v_sess.organization_id;

  delete from public.app_sessions where license_id = p_license_id;
end;
$$;

grant execute on function public.app_revoke_license(uuid) to anon, authenticated;

-- Update Role on a License
create or replace function public.app_update_license_role(p_license_id uuid, p_new_role text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
begin
  if v_token is null then raise exception 'Unauthorized.'; end if;
  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null or v_sess.role not in ('owner', 'admin') then
    raise exception 'Only owners or admins can change team roles.';
  end if;
  if p_new_role not in ('admin', 'designer', 'supervisor', 'member') then
    raise exception 'Invalid role specified.';
  end if;

  update public.company_licenses
  set role = p_new_role
  where id = p_license_id and organization_id = v_sess.organization_id;

  update public.profiles set role = p_new_role where id = p_license_id;
  update public.app_sessions set role = p_new_role where license_id = p_license_id;
end;
$$;

grant execute on function public.app_update_license_role(uuid, text) to anon, authenticated;

-- Change own password (scoped cleanly to active owner or license account)
create or replace function public.app_change_password(p_new_password text)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
  v_sess public.app_sessions%rowtype;
begin
  if v_token is null then raise exception 'Unauthorized.'; end if;
  if p_new_password is null or length(p_new_password) < 6 then
    raise exception 'Password must be at least 6 characters.';
  end if;
  select * into v_sess from public.app_sessions where token = v_token and expires_at > now();
  if v_sess.token is null then raise exception 'Session expired.'; end if;

  if v_sess.account_type = 'license' then
    update public.company_licenses
    set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf'))
    where id = v_sess.license_id;
  else
    update public.app_users
    set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf'))
    where id = v_sess.user_id;
  end if;
end;
$$;

grant execute on function public.app_change_password(text) to anon, authenticated;

-- Logout current session
create or replace function public.app_logout()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text := public.current_app_session_token();
begin
  if v_token is not null then
    delete from public.app_sessions where token = v_token;
  end if;
end;
$$;

grant execute on function public.app_logout() to anon, authenticated;

-- Admin Portal (/login-admin passcode 1221) RPCs (works with zero service_role key!)
create or replace function public.app_admin_list_users(p_passcode text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if trim(coalesce(p_passcode, '')) <> '1221' then
    raise exception 'Invalid admin passcode.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'fullName', u.full_name,
      'studioName', coalesce(o.name, u.studio_name),
      'phone', coalesce(u.phone, ''),
      'city', coalesce(o.city, u.city, ''),
      'businessType', coalesce(u.business_type, ''),
      'emailVerified', u.email_verified,
      'status', case
        when o.subscription_status = 'trial' then 'active_trial'
        else coalesce(o.subscription_status, u.account_status)
      end,
      'plan', coalesce(o.plan, 'standard'),
      'trialEndsAt', o.trial_ends_at,
      'registeredAt', u.created_at,
      'organizationId', u.organization_id
    ) order by u.created_at desc)
    from public.app_users u
    left join public.organizations o on o.id = u.organization_id
  ), '[]'::jsonb);
end;
$$;

grant execute on function public.app_admin_list_users(text) to anon, authenticated;

create or replace function public.app_admin_action(
  p_passcode text,
  p_action text,
  p_user_id uuid,
  p_plan text default 'standard'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user public.app_users%rowtype;
  v_trial_end timestamptz := now() + interval '7 days';
  v_clean_plan text := coalesce(nullif(lower(trim(p_plan)), ''), 'standard');
begin
  if trim(coalesce(p_passcode, '')) <> '1221' then
    raise exception 'Invalid admin passcode.';
  end if;

  select * into v_user from public.app_users where id = p_user_id;
  if v_user.id is null then
    raise exception 'User record not found.';
  end if;

  if p_action = 'approve_trial' then
    if v_user.organization_id is not null then
      update public.organizations
      set subscription_status = 'active_trial', trial_started_at = now(), trial_ends_at = v_trial_end, plan = v_clean_plan
      where id = v_user.organization_id;
    end if;
    update public.app_users set account_status = 'active' where id = p_user_id;
    return jsonb_build_object('success', true, 'status', 'active_trial', 'trialEndsAt', v_trial_end, 'email', v_user.email, 'fullName', v_user.full_name, 'studioName', v_user.studio_name);
  elsif p_action = 'activate_subscription' then
    if v_user.organization_id is not null then
      update public.organizations set subscription_status = 'active', plan = v_clean_plan where id = v_user.organization_id;
    end if;
    update public.app_users set account_status = 'active' where id = p_user_id;
    return jsonb_build_object('success', true, 'status', 'active', 'plan', v_clean_plan);
  elsif p_action = 'reject' then
    if v_user.organization_id is not null then
      update public.organizations set subscription_status = 'rejected' where id = v_user.organization_id;
    end if;
    update public.app_users set account_status = 'rejected' where id = p_user_id;
    return jsonb_build_object('success', true, 'status', 'rejected');
  elsif p_action = 'delete' then
    delete from public.app_sessions where user_id = p_user_id;
    delete from public.app_users where id = p_user_id;
    return jsonb_build_object('success', true);
  end if;

  raise exception 'Unknown admin action.';
end;
$$;

grant execute on function public.app_admin_action(text, text, uuid, text) to anon, authenticated;

-- 9. Backfill any legacy Supabase auth.users into app_users (excluding apni@gmail.com demo account)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    insert into public.app_users (id, email, password_hash, full_name, studio_name, account_status, email_verified)
    select
      au.id,
      lower(trim(au.email)),
      coalesce(nullif(au.encrypted_password, ''), extensions.crypt('reset-required-' || au.id::text, extensions.gen_salt('bf'))),
      coalesce(nullif(trim(au.raw_user_meta_data ->> 'full_name'), ''), split_part(au.email, '@', 1)),
      coalesce(au.raw_user_meta_data ->> 'studio_name', ''),
      'pending_profile',
      true
    from auth.users au
    where au.email is not null
      and lower(trim(au.email)) <> 'apni@gmail.com'
    on conflict (email) do nothing;
  end if;
exception
  when insufficient_privilege then null;
end $$;
