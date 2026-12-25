-- ==============================================================================
-- APNI ESTATE INTERIORS - COMPLETE SUPABASE SETUP SCRIPT (IDEMPOTENT)
-- Paste & Run this single file in Supabase SQL Editor.
-- Includes: Core schema, P0-P2 modules, License-Based Multi-Company Auth System,
-- 2/3/5 Team Licenses, 2/5/Unlimited Project Caps, Storage Buckets & RLS.
-- ==============================================================================

create extension if not exists "uuid-ossp";
create extension if not exists pgcrypto with schema extensions;

create or replace function public.current_app_session_token()
returns text
language sql
stable
as $$
  select nullif(trim(coalesce((current_setting('request.headers', true)::jsonb ->> 'x-apni-session'), '')), '');
$$;

-- Forward declaration so early policies/functions compile cleanly;
-- replaced cleanly by the 20261129_license_auth_system section below.
create or replace function public.current_app_user_id()
returns uuid
language plpgsql
stable
as $$
begin
  return auth.uid();
end;
$$;

-- >>> BEGIN MIGRATION: 20260904_initial_schema.sql
-- ==============================================================================
-- APNI ESTATE INTERIORS - SUPABASE INITIAL DATABASE SCHEMA & MULTI-TENANCY RLS
-- ==============================================================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ==============================================================================
-- 1. UPDATED_AT TRIGGER FUNCTION
-- ==============================================================================
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ==============================================================================
-- 2. CORE TABLES
-- ==============================================================================

-- 2.1 Organizations (Tenants)
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid, -- Linked to auth.users after profile creation
  subscription_status text not null default 'trial' check (subscription_status in ('trial', 'active', 'expired', 'cancelled')),
  trial_started_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default (now() + interval '15 days'),
  plan text default 'studio' check (plan in ('starter', 'studio', 'pro')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.2 Profiles (Linked to Supabase auth.users)
create table if not exists public.profiles (
  id uuid primary key ,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  full_name text not null,
  role text not null default 'owner' check (role in ('owner', 'designer', 'supervisor')),
  phone text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.3 Clients
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.4 Projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  name text not null,
  location text,
  project_type text default 'residential' check (project_type in ('residential', 'commercial', 'hospitality', 'retail', 'other')),
  budget numeric not null default 0 check (budget >= 0),
  contract_value numeric check (contract_value is null or contract_value >= 0),
  start_date date,
  deadline date,
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  status text not null default 'on_track' check (status in ('on_track', 'needs_attention', 'budget_alert', 'delayed', 'completed')),
  description text,
  cover_image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.5 Rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  room_type text,
  budget numeric not null default 0 check (budget >= 0),
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.6 BOQ Items
create table if not exists public.boq_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  item_name text not null,
  description text,
  category text,
  quantity numeric not null default 1 check (quantity >= 0),
  unit text default 'units',
  rate numeric not null default 0 check (rate >= 0),
  estimated_cost numeric not null default 0 check (estimated_cost >= 0),
  actual_cost numeric check (actual_cost is null or actual_cost >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.7 Expenses
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  title text not null,
  category text not null,
  amount numeric not null check (amount >= 0),
  vendor text,
  expense_date date not null default current_date,
  payment_status text not null default 'paid' check (payment_status in ('paid', 'pending', 'partially_paid')),
  notes text,
  receipt_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.8 Materials
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  name text not null,
  category text,
  unit text default 'pcs',
  quantity_ordered numeric not null default 0 check (quantity_ordered >= 0),
  minimum_stock numeric not null default 0 check (minimum_stock >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.9 Material Transactions (In/Out site tracking)
create table if not exists public.material_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  transaction_type text not null check (transaction_type in ('in', 'out')),
  quantity numeric not null check (quantity > 0),
  transaction_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

-- 2.10 Milestones
create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  description text,
  start_date date,
  due_date date,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'delayed')),
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.11 Daily Updates / DPR
create table if not exists public.daily_updates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  update_date date not null default current_date,
  work_completed text,
  work_pending text,
  issues text,
  next_day_tasks text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.12 Project Photos
create table if not exists public.project_photos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  daily_update_id uuid references public.daily_updates(id) on delete set null,
  category text default 'site_progress',
  caption text,
  storage_path text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 2.13 Calendar Events
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  title text not null,
  event_type text default 'site_visit',
  event_date timestamptz not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ==============================================================================
-- 3. APPLY UPDATED_AT TRIGGERS
-- ==============================================================================
drop trigger if exists trg_organizations_updated_at on public.organizations;
create trigger trg_organizations_updated_at before update on public.organizations for each row execute function public.set_updated_at();
drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists trg_clients_updated_at on public.clients;
create trigger trg_clients_updated_at before update on public.clients for each row execute function public.set_updated_at();
drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at before update on public.projects for each row execute function public.set_updated_at();
drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at before update on public.rooms for each row execute function public.set_updated_at();
drop trigger if exists trg_boq_items_updated_at on public.boq_items;
create trigger trg_boq_items_updated_at before update on public.boq_items for each row execute function public.set_updated_at();
drop trigger if exists trg_expenses_updated_at on public.expenses;
create trigger trg_expenses_updated_at before update on public.expenses for each row execute function public.set_updated_at();
drop trigger if exists trg_materials_updated_at on public.materials;
create trigger trg_materials_updated_at before update on public.materials for each row execute function public.set_updated_at();
drop trigger if exists trg_milestones_updated_at on public.milestones;
create trigger trg_milestones_updated_at before update on public.milestones for each row execute function public.set_updated_at();
drop trigger if exists trg_daily_updates_updated_at on public.daily_updates;
create trigger trg_daily_updates_updated_at before update on public.daily_updates for each row execute function public.set_updated_at();
drop trigger if exists trg_calendar_events_updated_at on public.calendar_events;
create trigger trg_calendar_events_updated_at before update on public.calendar_events for each row execute function public.set_updated_at();

-- ==============================================================================
-- 4. PERFORMANCE & FOREIGN KEY INDEXES
-- ==============================================================================
create index if not exists ifs_profiles_org on public.profiles(organization_id);
create index if not exists ifs_clients_org on public.clients(organization_id);
create index if not exists ifs_projects_org on public.projects(organization_id);
create index if not exists ifs_projects_client on public.projects(client_id);
create index if not exists ifs_rooms_project on public.rooms(project_id);
create index if not exists ifs_rooms_org on public.rooms(organization_id);
create index if not exists ifs_boq_project on public.boq_items(project_id);
create index if not exists ifs_boq_room on public.boq_items(room_id);
create index if not exists ifs_expenses_project on public.expenses(project_id);
create index if not exists ifs_expenses_org on public.expenses(organization_id);
create index if not exists ifs_expenses_date on public.expenses(expense_date);
create index if not exists ifs_materials_project on public.materials(project_id);
create index if not exists ifs_mat_tx_mat on public.material_transactions(material_id);
create index if not exists ifs_mat_tx_project on public.material_transactions(project_id);
create index if not exists ifs_milestones_project on public.milestones(project_id);
create index if not exists ifs_daily_updates_project on public.daily_updates(project_id);
create index if not exists ifs_project_photos_project on public.project_photos(project_id);
create index if not exists ifs_calendar_events_org_date on public.calendar_events(organization_id, event_date);
create index if not exists ifs_org_trial_ends on public.organizations(trial_ends_at);

-- ==============================================================================
-- 5. SECURE RLS HELPER FUNCTION (Prevents Recursive Policy Queries)
-- ==============================================================================
create or replace function public.current_user_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id from public.profiles where id = public.current_app_user_id() limit 1;
$$;

-- ==============================================================================
-- 6. ENABLE ROW LEVEL SECURITY (RLS) & POLICIES
-- ==============================================================================

-- Enable RLS on all tenant tables
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.projects enable row level security;
alter table public.rooms enable row level security;
alter table public.boq_items enable row level security;
alter table public.expenses enable row level security;
alter table public.materials enable row level security;
alter table public.material_transactions enable row level security;
alter table public.milestones enable row level security;
alter table public.daily_updates enable row level security;
alter table public.project_photos enable row level security;
alter table public.calendar_events enable row level security;

-- 6.1 Organizations Policies
drop policy if exists "Users can view their own organization" on public.organizations;
create policy "Users can view their own organization"
  on public.organizations for select
  using (id = public.current_user_org_id());

drop policy if exists "Organization owners can update their organization" on public.organizations;
create policy "Organization owners can update their organization"
  on public.organizations for update
  using (id = public.current_user_org_id());

-- 6.2 Profiles Policies
drop policy if exists "Users can view profiles in their organization" on public.profiles;
create policy "Users can view profiles in their organization"
  on public.profiles for select
  using (organization_id = public.current_user_org_id());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (id = public.current_app_user_id());

-- 6.3 Clients Policies
drop policy if exists "Tenant access on clients" on public.clients;
create policy "Tenant access on clients"
  on public.clients for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.4 Projects Policies
drop policy if exists "Tenant access on projects" on public.projects;
create policy "Tenant access on projects"
  on public.projects for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.5 Rooms Policies
drop policy if exists "Tenant access on rooms" on public.rooms;
create policy "Tenant access on rooms"
  on public.rooms for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.6 BOQ Items Policies
drop policy if exists "Tenant access on boq_items" on public.boq_items;
create policy "Tenant access on boq_items"
  on public.boq_items for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.7 Expenses Policies
drop policy if exists "Tenant access on expenses" on public.expenses;
create policy "Tenant access on expenses"
  on public.expenses for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.8 Materials Policies
drop policy if exists "Tenant access on materials" on public.materials;
create policy "Tenant access on materials"
  on public.materials for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.9 Material Transactions Policies
drop policy if exists "Tenant access on material_transactions" on public.material_transactions;
create policy "Tenant access on material_transactions"
  on public.material_transactions for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.10 Milestones Policies
drop policy if exists "Tenant access on milestones" on public.milestones;
create policy "Tenant access on milestones"
  on public.milestones for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.11 Daily Updates Policies
drop policy if exists "Tenant access on daily_updates" on public.daily_updates;
create policy "Tenant access on daily_updates"
  on public.daily_updates for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.12 Project Photos Policies
drop policy if exists "Tenant access on project_photos" on public.project_photos;
create policy "Tenant access on project_photos"
  on public.project_photos for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- 6.13 Calendar Events Policies
drop policy if exists "Tenant access on calendar_events" on public.calendar_events;
create policy "Tenant access on calendar_events"
  on public.calendar_events for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 7. ATOMIC SIGNUP & TRIAL BOOTSTRAP RPC FUNCTION
-- ==============================================================================
create or replace function public.create_trial_organization(
  org_name text,
  full_name text,
  phone text default null,
  plan_name text default 'studio'
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_org_id uuid;
  v_trial_start timestamptz := now();
  v_trial_end timestamptz := now() + interval '15 days';
begin
  -- Grab authenticated user ID from context
  v_user_id := public.current_app_user_id();
  if v_user_id is null then
    raise exception 'Unauthorized: User must be signed in to create an organization.';
  end if;

  -- 1. Create Organization with 15-day Trial
  insert into public.organizations (
    name,
    owner_user_id,
    subscription_status,
    trial_started_at,
    trial_ends_at,
    plan
  ) values (
    coalesce(nullif(trim(org_name), ''), 'My Interior Studio'),
    v_user_id,
    'trial',
    v_trial_start,
    v_trial_end,
    coalesce(plan_name, 'studio')
  ) returning id into v_org_id;

  -- 2. Create / Upsert Profile as Owner
  insert into public.profiles (
    id,
    organization_id,
    full_name,
    role,
    phone
  ) values (
    v_user_id,
    v_org_id,
    coalesce(nullif(trim(full_name), ''), 'Studio Owner'),
    'owner',
    phone
  )
  on conflict (id) do update set
    organization_id = v_org_id,
    full_name = excluded.full_name,
    phone = excluded.phone,
    role = 'owner';

  -- Return created tenant payload
  return json_build_object(
    'organization_id', v_org_id,
    'user_id', v_user_id,
    'plan', plan_name,
    'trial_ends_at', v_trial_end
  );
end;
$$;

-- Grant execution permission to anon, authenticated users
grant execute on function public.create_trial_organization to anon, authenticated;

-- ==============================================================================
-- 8. STORAGE BUCKET PREPARATION & RLS (For Receipts, Photos, Documents)
-- ==============================================================================
-- Storage buckets can be created in the Supabase Dashboard:
-- 1. 'receipts' (Private)
-- 2. 'project-photos' (Private or Public with cache)
-- 3. 'documents' (Private)
--
-- Tenant-scoped storage path convention: "<organization_id>/<project_id>/<filename>"
-- <<< END MIGRATION: 20260904_initial_schema.sql

-- >>> BEGIN MIGRATION: 20260904_phase6_operations.sql
-- ==============================================================================
-- APNI ESTATE INTERIORS - PHASE 6 OPERATIONS & ATOMIC MATERIAL TRANSACTIONS
-- ==============================================================================

-- 1. Additive columns on daily_updates (for enhanced DPR site reporting)
alter table if exists public.daily_updates 
  add column if not exists workers_count integer default 0 check (workers_count >= 0);

alter table if exists public.daily_updates 
  add column if not exists progress integer default 0 check (progress >= 0 and progress <= 100);

-- 2. Atomic Material Stock Transaction RPC
-- Safely processes IN and OUT transactions with row-level locking and negative-stock prevention
create or replace function public.record_material_transaction_atomic(
  p_material_id uuid,
  p_project_id uuid,
  p_room_id uuid,
  p_transaction_type text,
  p_quantity numeric,
  p_transaction_date date default current_date,
  p_notes text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_mat_org_id uuid;
  v_total_in numeric := 0;
  v_total_out numeric := 0;
  v_available numeric := 0;
  v_tx_id uuid;
  v_new_available numeric := 0;
begin
  -- 1. Authenticate caller and retrieve tenant organization
  v_org_id := public.current_user_org_id();
  if v_org_id is null then
    raise exception 'Unauthorized: No active organization found.';
  end if;

  -- 2. Validate parameters
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero.';
  end if;

  if p_transaction_type not in ('in', 'out') then
    raise exception 'Invalid transaction type: must be in or out.';
  end if;

  -- 3. Lock target material row to prevent concurrent race conditions
  select organization_id into v_mat_org_id
  from public.materials
  where id = p_material_id and project_id = p_project_id
  for update;

  if v_mat_org_id is null or v_mat_org_id <> v_org_id then
    raise exception 'Material not found or does not belong to your organization.';
  end if;

  -- 4. Calculate authoritative available quantity from transaction history
  select 
    coalesce(sum(case when transaction_type = 'in' then quantity else 0 end), 0),
    coalesce(sum(case when transaction_type = 'out' then quantity else 0 end), 0)
  into v_total_in, v_total_out
  from public.material_transactions
  where material_id = p_material_id and organization_id = v_org_id;

  v_available := v_total_in - v_total_out;

  -- 5. Strict rejection if requested OUT exceeds available balance
  if p_transaction_type = 'out' and p_quantity > v_available then
    raise exception 'Only % available. Cannot stock out %.', v_available, p_quantity;
  end if;

  -- 6. Insert new transaction record
  insert into public.material_transactions (
    organization_id,
    material_id,
    project_id,
    room_id,
    transaction_type,
    quantity,
    transaction_date,
    notes
  ) values (
    v_org_id,
    p_material_id,
    p_project_id,
    p_room_id,
    p_transaction_type,
    p_quantity,
    coalesce(p_transaction_date, current_date),
    p_notes
  ) returning id into v_tx_id;

  -- 7. Calculate new available balance
  if p_transaction_type = 'in' then
    v_new_available := v_available + p_quantity;
  else
    v_new_available := v_available - p_quantity;
  end if;

  return json_build_object(
    'success', true,
    'transaction_id', v_tx_id,
    'available_quantity', v_new_available
  );
end;
$$;

-- Grant execution to anon, authenticated users
grant execute on function public.record_material_transaction_atomic to anon, authenticated;
-- <<< END MIGRATION: 20260904_phase6_operations.sql

-- >>> BEGIN MIGRATION: 20260904_phase6_storage_policies.sql
-- ==============================================================================
-- APNI ESTATE INTERIORS - PHASE 6 STORAGE RLS POLICIES FOR PROJECT PHOTOS
-- ==============================================================================

-- Ensure bucket 'project-photos' exists and is private
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-photos',
  'project-photos',
  false,
  10485760, -- 10 MB limit
  array['image/jpeg', 'image/png', 'image/webp', 'image/jpg']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760;

-- 1. RLS Policy: Users can select/view photos belonging to their organization
drop policy if exists "Tenant Select Project Photos" on storage.objects;
create policy "Tenant Select Project Photos"
  on storage.objects for select
  using (
    bucket_id = 'project-photos'
    and (storage.foldername(name))[1] = (public.current_user_org_id())::text
  );

-- 2. RLS Policy: Users can insert/upload photos under their organization folder
drop policy if exists "Tenant Insert Project Photos" on storage.objects;
create policy "Tenant Insert Project Photos"
  on storage.objects for insert
  with check (
    bucket_id = 'project-photos'
    and (storage.foldername(name))[1] = (public.current_user_org_id())::text
  );

-- 3. RLS Policy: Users can delete photos under their organization folder
drop policy if exists "Tenant Delete Project Photos" on storage.objects;
create policy "Tenant Delete Project Photos"
  on storage.objects for delete
  using (
    bucket_id = 'project-photos'
    and (storage.foldername(name))[1] = (public.current_user_org_id())::text
  );
-- <<< END MIGRATION: 20260904_phase6_storage_policies.sql

-- >>> BEGIN MIGRATION: 20260906_p0_basic_expansion.sql
-- ==============================================================================
-- APNI ESTATE INTERIORS - PHASE P0: BASIC EXPANSION & ENTITLEMENTS FOUNDATION
-- Non-destructive, additive migration for Leads, Tasks, Documents & Storage
-- ==============================================================================

-- 1. Extend Organizations Plan Tier Check Constraint safely
alter table public.organizations drop constraint if exists organizations_plan_check;
alter table public.organizations add constraint organizations_plan_check 
  check (plan in ('starter', 'studio', 'pro', 'basic', 'professional', 'enterprise'));

-- 2. Extend Profiles Role Check Constraint safely & enforce privilege escalation protection
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check 
  check (role in ('owner', 'designer', 'supervisor', 'admin', 'member'));

create or replace function public.prevent_self_role_escalation()
returns trigger as $$
declare
  v_caller_role text;
begin
  -- If role is not being modified, allow regular profile updates (e.g. name, phone, avatar)
  if new.role is not distinct from old.role then
    return new;
  end if;

  -- Check the authenticated caller's profile role
  select role into v_caller_role
  from public.profiles
  where id = public.current_app_user_id();

  -- Only owners and admins can modify roles
  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Unauthorized: Only studio owners and admins can modify team roles.';
  end if;

  -- Protect owner role: Only existing owners can assign or modify the owner role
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

-- 3. Additive columns for Organization Settings
alter table public.organizations 
  add column if not exists logo_url text,
  add column if not exists gst_number text,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists pincode text;

-- ==============================================================================
-- 3. LEADS TABLE (SALES CRM)
-- ==============================================================================
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  source text default 'Instagram',
  requirement text,
  estimated_budget numeric default 0 check (estimated_budget >= 0),
  status text not null default 'new' check (status in ('new', 'contacted', 'site_visit_scheduled', 'proposal_sent', 'negotiation', 'won', 'lost')),
  notes text,
  assigned_to uuid references public.profiles(id) on delete set null,
  converted_client_id uuid references public.clients(id) on delete set null,
  converted_project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Leads
drop trigger if exists trg_leads_updated_at on public.leads;
create trigger trg_leads_updated_at before update on public.leads for each row execute function public.set_updated_at();

create index if not exists ifs_leads_org on public.leads(organization_id);
create index if not exists ifs_leads_status on public.leads(status);
create index if not exists ifs_leads_assigned on public.leads(assigned_to);

-- Leads RLS
alter table public.leads enable row level security;

drop policy if exists "Tenant access on leads" on public.leads;
create policy "Tenant access on leads"
  on public.leads for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 4. TASKS TABLE (TEAM & PROJECT TASK ASSIGNMENTS)
-- ==============================================================================
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  title text not null,
  description text,
  assigned_to uuid references public.profiles(id) on delete set null,
  due_date date,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'completed', 'cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Tasks
drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at before update on public.tasks for each row execute function public.set_updated_at();

create index if not exists ifs_tasks_org on public.tasks(organization_id);
create index if not exists ifs_tasks_project on public.tasks(project_id);
create index if not exists ifs_tasks_assigned on public.tasks(assigned_to);
create index if not exists ifs_tasks_status on public.tasks(status);

-- Tasks RLS
alter table public.tasks enable row level security;

drop policy if exists "Tenant access on tasks" on public.tasks;
create policy "Tenant access on tasks"
  on public.tasks for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 5. DOCUMENTS TABLE (CENTRAL BLUEPRINT & CONTRACT VAULT)
-- ==============================================================================
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  category text not null default 'Contract' check (category in ('Proposal', 'Contract', 'Moodboard', 'Drawing', 'Estimate', 'Site Plan', 'Invoice', 'Other')),
  file_name text not null,
  file_size integer not null default 0,
  file_type text,
  storage_path text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Documents
drop trigger if exists trg_documents_updated_at on public.documents;
create trigger trg_documents_updated_at before update on public.documents for each row execute function public.set_updated_at();

create index if not exists ifs_documents_org on public.documents(organization_id);
create index if not exists ifs_documents_project on public.documents(project_id);
create index if not exists ifs_documents_category on public.documents(category);

-- Documents RLS
alter table public.documents enable row level security;

drop policy if exists "Tenant access on documents" on public.documents;
create policy "Tenant access on documents"
  on public.documents for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 6. PRIVATE STORAGE BUCKET & RLS POLICIES FOR DOCUMENTS
-- ==============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  26214400, -- 25 MB limit
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/jpg',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/acad',
    'application/x-dwg',
    'application/dxf',
    'image/vnd.dwg'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 26214400;

-- Storage Policies
drop policy if exists "Tenant Select Documents" on storage.objects;
create policy "Tenant Select Documents"
  on storage.objects for select
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (public.current_user_org_id())::text
  );

drop policy if exists "Tenant Insert Documents" on storage.objects;
create policy "Tenant Insert Documents"
  on storage.objects for insert
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (public.current_user_org_id())::text
  );

drop policy if exists "Tenant Delete Documents" on storage.objects;
create policy "Tenant Delete Documents"
  on storage.objects for delete
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (public.current_user_org_id())::text
  );
-- <<< END MIGRATION: 20260906_p0_basic_expansion.sql

-- >>> BEGIN MIGRATION: 20260906_p1_professional_expansion.sql
-- ==============================================================================
-- APNI ESTATE INTERIORS - PHASE P1: PROFESSIONAL PLAN EXPANSION
-- Non-destructive, additive migration for Vendors, Client Payments, Purchases & Atomic Procurement
-- ==============================================================================

-- 1. Additive column on Expenses: vendor_id (preserving existing free-text vendor)
alter table if exists public.expenses
  add column if not exists vendor_id uuid;

-- ==============================================================================
-- 2. VENDORS TABLE (SUPPLIERS, CONTRACTORS, FABRICATORS)
-- ==============================================================================
create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  contact_person text,
  phone text,
  email text,
  address text,
  category text not null default 'Materials' check (category in (
    'Materials', 'Furniture', 'Electrical', 'Plumbing', 'Civil', 
    'Hardware', 'Fabric', 'Lighting', 'Glass', 'Paint', 'Other'
  )),
  gst_number text,
  rating numeric default 5 check (rating >= 1 and rating <= 5),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Foreign key on expenses -> vendors
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints 
    where constraint_name = 'fk_expenses_vendor_id' and table_name = 'expenses'
  ) then
    alter table public.expenses
      add constraint fk_expenses_vendor_id foreign key (vendor_id) references public.vendors(id) on delete set null;
  end if;
end $$;

-- Triggers & Indexes for Vendors
drop trigger if exists trg_vendors_updated_at on public.vendors;
create trigger trg_vendors_updated_at before update on public.vendors for each row execute function public.set_updated_at();

create index if not exists ifs_vendors_org on public.vendors(organization_id);
create index if not exists ifs_vendors_category on public.vendors(category);
create index if not exists ifs_expenses_vendor_id on public.expenses(vendor_id);

-- Vendors RLS
alter table public.vendors enable row level security;

drop policy if exists "Tenant access on vendors" on public.vendors;
create policy "Tenant access on vendors"
  on public.vendors for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 3. CLIENT PAYMENTS TABLE (SCHEDULED & RECEIVED CLIENT REVENUE)
-- ==============================================================================
create table if not exists public.client_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  title text not null,
  amount numeric not null check (amount >= 0),
  due_date date not null default current_date,
  paid_amount numeric not null default 0 check (paid_amount >= 0),
  paid_date date,
  status text not null default 'pending' check (status in ('pending', 'partially_paid', 'paid', 'overdue')),
  payment_method text,
  payment_reference text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Client Payments
drop trigger if exists trg_client_payments_updated_at on public.client_payments;
create trigger trg_client_payments_updated_at before update on public.client_payments for each row execute function public.set_updated_at();

create index if not exists ifs_client_payments_org on public.client_payments(organization_id);
create index if not exists ifs_client_payments_project on public.client_payments(project_id);
create index if not exists ifs_client_payments_client on public.client_payments(client_id);
create index if not exists ifs_client_payments_status on public.client_payments(status);
create index if not exists ifs_client_payments_due on public.client_payments(due_date);

-- Client Payments RLS
alter table public.client_payments enable row level security;

drop policy if exists "Tenant access on client_payments" on public.client_payments;
create policy "Tenant access on client_payments"
  on public.client_payments for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 4. PURCHASES TABLE (PURCHASE ORDERS & PROCUREMENT)
-- ==============================================================================
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  po_number text not null,
  order_date date not null default current_date,
  expected_delivery date,
  status text not null default 'draft' check (status in ('draft', 'ordered', 'partially_received', 'received', 'cancelled')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'partially_paid', 'paid')),
  notes text,
  total_amount numeric not null default 0 check (total_amount >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Purchases
drop trigger if exists trg_purchases_updated_at on public.purchases;
create trigger trg_purchases_updated_at before update on public.purchases for each row execute function public.set_updated_at();

create index if not exists ifs_purchases_org on public.purchases(organization_id);
create index if not exists ifs_purchases_project on public.purchases(project_id);
create index if not exists ifs_purchases_vendor on public.purchases(vendor_id);
create index if not exists ifs_purchases_status on public.purchases(status);
create index if not exists ifs_purchases_date on public.purchases(order_date);
create unique index if not exists uq_purchases_org_po on public.purchases(organization_id, po_number);

-- Purchases RLS
alter table public.purchases enable row level security;

drop policy if exists "Tenant access on purchases" on public.purchases;
create policy "Tenant access on purchases"
  on public.purchases for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 5. PURCHASE ITEMS TABLE (LINE ITEMS & DERIVED TOTALS)
-- ==============================================================================
create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  item_name text not null,
  description text,
  quantity numeric not null default 1 check (quantity > 0),
  unit text not null default 'pcs',
  rate numeric not null default 0 check (rate >= 0),
  total numeric not null default 0 check (total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Purchase Items
drop trigger if exists trg_purchase_items_updated_at on public.purchase_items;
create trigger trg_purchase_items_updated_at before update on public.purchase_items for each row execute function public.set_updated_at();

-- Database-enforced line item total calculation trigger (guarantees total = quantity * rate for all writes)
create or replace function public.calculate_purchase_item_total()
returns trigger as $$
begin
  if new.quantity is null or new.quantity <= 0 then
    raise exception 'Validation error: Quantity must be strictly greater than zero.';
  end if;
  if new.rate is null or new.rate < 0 then
    raise exception 'Validation error: Rate cannot be negative.';
  end if;
  new.total := round(new.quantity * new.rate, 2);
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_calculate_purchase_item_total on public.purchase_items;
create trigger trg_calculate_purchase_item_total
  before insert or update on public.purchase_items
  for each row execute function public.calculate_purchase_item_total();

create index if not exists ifs_purchase_items_org on public.purchase_items(organization_id);
create index if not exists ifs_purchase_items_purchase on public.purchase_items(purchase_id);

-- Purchase Items RLS
alter table public.purchase_items enable row level security;

drop policy if exists "Tenant access on purchase_items" on public.purchase_items;
create policy "Tenant access on purchase_items"
  on public.purchase_items for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- ==============================================================================
-- 6. CROSS-TENANT RELATIONSHIP INTEGRITY VALIDATION TRIGGERS
-- Ensures child and related foreign keys belong strictly to the same organization_id
-- ==============================================================================

-- 6.1 Validate Client Payment relationships
create or replace function public.validate_client_payment_tenant_integrity()
returns trigger as $$
declare
  v_proj_org uuid;
  v_client_org uuid;
begin
  -- Validate Project belongs to same org
  select organization_id into v_proj_org from public.projects where id = new.project_id;
  if v_proj_org is null or v_proj_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Project does not belong to your organization.';
  end if;

  -- Validate Client (if specified) belongs to same org
  if new.client_id is not null then
    select organization_id into v_client_org from public.clients where id = new.client_id;
    if v_client_org is null or v_client_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Client does not belong to your organization.';
    end if;
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_client_payment_tenant on public.client_payments;
create trigger trg_validate_client_payment_tenant
  before insert or update on public.client_payments
  for each row execute function public.validate_client_payment_tenant_integrity();

-- 6.2 Validate Purchase relationships
create or replace function public.validate_purchase_tenant_integrity()
returns trigger as $$
declare
  v_proj_org uuid;
  v_vendor_org uuid;
begin
  -- Validate Project belongs to same org
  select organization_id into v_proj_org from public.projects where id = new.project_id;
  if v_proj_org is null or v_proj_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Project does not belong to your organization.';
  end if;

  -- Validate Vendor belongs to same org
  select organization_id into v_vendor_org from public.vendors where id = new.vendor_id;
  if v_vendor_org is null or v_vendor_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Vendor does not belong to your organization.';
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_purchase_tenant on public.purchases;
create trigger trg_validate_purchase_tenant
  before insert or update on public.purchases
  for each row execute function public.validate_purchase_tenant_integrity();

-- 6.3 Validate Purchase Item relationships
create or replace function public.validate_purchase_item_tenant_integrity()
returns trigger as $$
declare
  v_purchase_org uuid;
begin
  -- Validate parent Purchase belongs to same org
  select organization_id into v_purchase_org from public.purchases where id = new.purchase_id;
  if v_purchase_org is null or v_purchase_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Purchase Order does not belong to your organization.';
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_purchase_item_tenant on public.purchase_items;
create trigger trg_validate_purchase_item_tenant
  before insert or update on public.purchase_items
  for each row execute function public.validate_purchase_item_tenant_integrity();

-- 6.4 Validate Expense Vendor relationship (if vendor_id provided)
create or replace function public.validate_expense_vendor_tenant_integrity()
returns trigger as $$
declare
  v_vendor_org uuid;
begin
  if new.vendor_id is not null then
    select organization_id into v_vendor_org from public.vendors where id = new.vendor_id;
    if v_vendor_org is null or v_vendor_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Vendor does not belong to your organization.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_expense_vendor_tenant on public.expenses;
create trigger trg_validate_expense_vendor_tenant
  before insert or update on public.expenses
  for each row execute function public.validate_expense_vendor_tenant_integrity();

-- ==============================================================================
-- 7. ATOMIC TRANSACTIONAL PURCHASE RPC
-- Ensures header + all items are written atomically and server calculates total_amount
-- ==============================================================================
create or replace function public.save_purchase_order_atomic(
  p_purchase jsonb,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid;
  v_purchase_id uuid;
  v_existing_org uuid;
  v_proj_org uuid;
  v_vendor_org uuid;
  v_is_update boolean := false;
  v_item record;
  v_calculated_total numeric := 0;
  v_item_total numeric := 0;
  v_quantity numeric;
  v_rate numeric;
begin
  -- 1. Authenticate caller and retrieve tenant organization
  v_org_id := public.current_user_org_id();
  if v_org_id is null then
    raise exception 'Unauthorized: No active organization profile found.';
  end if;

  -- 2. Validate and authorize purchase ID (if updating existing purchase)
  if p_purchase ? 'id' and (p_purchase->>'id') is not null and (p_purchase->>'id') <> '' then
    begin
      v_purchase_id := (p_purchase->>'id')::uuid;
    exception when others then
      raise exception 'Invalid format: Purchase ID must be a valid UUID.';
    end;

    -- Look up existing purchase ownership
    select organization_id into v_existing_org from public.purchases where id = v_purchase_id;
    if v_existing_org is null then
      raise exception 'Invalid operation: Specified purchase order does not exist.';
    end if;
    if v_existing_org <> v_org_id then
      raise exception 'Unauthorized: Purchase order does not belong to your organization.';
    end if;
    v_is_update := true;
  else
    v_purchase_id := gen_random_uuid();
    v_is_update := false;
  end if;

  -- 3. Verify Project and Vendor belong to anon, authenticated organization before any mutation
  if (p_purchase->>'project_id') is null or (p_purchase->>'vendor_id') is null then
    raise exception 'Validation error: Project ID and Vendor ID are required.';
  end if;

  select organization_id into v_proj_org from public.projects where id = (p_purchase->>'project_id')::uuid;
  if v_proj_org is null or v_proj_org <> v_org_id then
    raise exception 'Cross-tenant violation: Project does not belong to your organization.';
  end if;

  select organization_id into v_vendor_org from public.vendors where id = (p_purchase->>'vendor_id')::uuid;
  if v_vendor_org is null or v_vendor_org <> v_org_id then
    raise exception 'Cross-tenant violation: Vendor does not belong to your organization.';
  end if;

  -- 4. Upsert / Update Purchase Header
  if v_is_update then
    update public.purchases
    set
      project_id = (p_purchase->>'project_id')::uuid,
      vendor_id = (p_purchase->>'vendor_id')::uuid,
      po_number = coalesce(p_purchase->>'po_number', po_number),
      order_date = coalesce((p_purchase->>'order_date')::date, order_date),
      expected_delivery = (p_purchase->>'expected_delivery')::date,
      status = coalesce(p_purchase->>'status', status),
      payment_status = coalesce(p_purchase->>'payment_status', payment_status),
      notes = p_purchase->>'notes',
      updated_at = now()
    where id = v_purchase_id and organization_id = v_org_id;
  else
    insert into public.purchases (
      id,
      organization_id,
      project_id,
      vendor_id,
      po_number,
      order_date,
      expected_delivery,
      status,
      payment_status,
      notes,
      total_amount,
      created_by
    ) values (
      v_purchase_id,
      v_org_id,
      (p_purchase->>'project_id')::uuid,
      (p_purchase->>'vendor_id')::uuid,
      coalesce(p_purchase->>'po_number', 'PO-' || to_char(now(), 'YYYYMMDD-HH24MISS')),
      coalesce((p_purchase->>'order_date')::date, current_date),
      (p_purchase->>'expected_delivery')::date,
      coalesce(p_purchase->>'status', 'draft'),
      coalesce(p_purchase->>'payment_status', 'pending'),
      p_purchase->>'notes',
      0,
      public.current_app_user_id()
    );
  end if;

  -- 5. Delete and replace line items atomically (ownership verified)
  delete from public.purchase_items 
  where purchase_id = v_purchase_id and organization_id = v_org_id;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    for v_item in select * from jsonb_to_recordset(p_items) as x(
      item_name text,
      description text,
      quantity numeric,
      unit text,
      rate numeric
    )
    loop
      v_quantity := coalesce(v_item.quantity, 1);
      v_rate := coalesce(v_item.rate, 0);

      if v_quantity <= 0 or v_rate < 0 then
        raise exception 'Validation error: Line item quantity must be strictly > 0 and rate >= 0.';
      end if;

      v_item_total := round(v_quantity * v_rate, 2);
      v_calculated_total := v_calculated_total + v_item_total;

      insert into public.purchase_items (
        organization_id,
        purchase_id,
        item_name,
        description,
        quantity,
        unit,
        rate,
        total
      ) values (
        v_org_id,
        v_purchase_id,
        coalesce(v_item.item_name, 'Material Item'),
        v_item.description,
        v_quantity,
        coalesce(v_item.unit, 'pcs'),
        v_rate,
        v_item_total
      );
    end loop;
  end if;

  -- 6. Update purchase header with authoritative server-calculated total
  update public.purchases
  set total_amount = v_calculated_total
  where id = v_purchase_id and organization_id = v_org_id;

  -- 7. Return composite result
  return json_build_object(
    'success', true,
    'purchase_id', v_purchase_id,
    'total_amount', v_calculated_total
  );
end;
$$;

-- Explicitly revoke from public/anon and grant execute solely to anon, authenticated users
revoke all on function public.save_purchase_order_atomic(jsonb, jsonb) from public;
grant execute on function public.save_purchase_order_atomic(jsonb, jsonb) to anon, authenticated;
-- <<< END MIGRATION: 20260906_p1_professional_expansion.sql

-- >>> BEGIN MIGRATION: 20260907_p2_enterprise_expansion.sql
-- ==============================================================================
-- APNI ESTATE INTERIORS - PHASE P2: ENTERPRISE EXPANSION MIGRATION
-- Non-destructive, additive migration for Multi-Branch, Approval Workflows,
-- Custom Roles & Permissions, and Company Configuration & Limit Foundations.
-- ==============================================================================

-- ==============================================================================
-- 1. EXTEND ORGANIZATIONS FOR COMPANY CONFIGURATION & CONFIGURABLE LIMITS
-- Non-destructive additive columns with safe nullability
-- ==============================================================================
alter table if exists public.organizations
  add column if not exists company_email text,
  add column if not exists company_phone text,
  add column if not exists website text,
  add column if not exists currency text not null default 'INR',
  add column if not exists financial_year_start text not null default 'April',
  add column if not exists max_users integer check (max_users is null or max_users > 0),
  add column if not exists max_active_projects integer check (max_active_projects is null or max_active_projects > 0),
  add column if not exists max_branches integer check (max_branches is null or max_branches > 0);

-- ==============================================================================
-- 2. BRANCHES TABLE (MULTI-BRANCH MANAGEMENT)
-- ==============================================================================
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  code text,
  address text,
  city text,
  state text,
  phone text,
  email text,
  manager_id uuid references public.profiles(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Branches
drop trigger if exists trg_branches_updated_at on public.branches;
create trigger trg_branches_updated_at 
  before update on public.branches 
  for each row execute function public.set_updated_at();

create index if not exists ifs_branches_org on public.branches(organization_id);
create index if not exists ifs_branches_manager on public.branches(manager_id);
create index if not exists ifs_branches_active on public.branches(is_active);
create unique index if not exists uq_branches_org_name on public.branches(organization_id, name);

-- Branches RLS
alter table public.branches enable row level security;

drop policy if exists "Tenant access on branches" on public.branches;
create policy "Tenant access on branches"
  on public.branches for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- Database-enforced validation trigger: Ensure branch manager belongs to the same organization
create or replace function public.validate_branch_manager_tenant_integrity()
returns trigger as $$
declare
  v_manager_org uuid;
begin
  if new.manager_id is not null then
    select organization_id into v_manager_org from public.profiles where id = new.manager_id;
    if v_manager_org is null or v_manager_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Branch manager must belong to your organization.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_branch_manager on public.branches;
create trigger trg_validate_branch_manager
  before insert or update on public.branches
  for each row execute function public.validate_branch_manager_tenant_integrity();

-- ==============================================================================
-- 3. ADDITIVE BRANCH_ID ON PROFILES & PROJECTS (NULLABLE)
-- Preserves 100% compatibility with existing production data
-- ==============================================================================
alter table if exists public.profiles
  add column if not exists branch_id uuid references public.branches(id) on delete set null;

create index if not exists ifs_profiles_branch on public.profiles(branch_id);

alter table if exists public.projects
  add column if not exists branch_id uuid references public.branches(id) on delete set null;

create index if not exists ifs_projects_branch on public.projects(branch_id);

-- Database-enforced validation trigger: Ensure profile branch belongs to same organization
create or replace function public.validate_profile_branch_tenant_integrity()
returns trigger as $$
declare
  v_branch_org uuid;
begin
  if new.branch_id is not null then
    select organization_id into v_branch_org from public.branches where id = new.branch_id;
    if v_branch_org is null or v_branch_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Assigned branch does not belong to your organization.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_profile_branch on public.profiles;
create trigger trg_validate_profile_branch
  before insert or update on public.profiles
  for each row execute function public.validate_profile_branch_tenant_integrity();

-- Database-enforced validation trigger: Ensure project branch belongs to same organization
create or replace function public.validate_project_branch_tenant_integrity()
returns trigger as $$
declare
  v_branch_org uuid;
begin
  if new.branch_id is not null then
    select organization_id into v_branch_org from public.branches where id = new.branch_id;
    if v_branch_org is null or v_branch_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Assigned branch does not belong to project organization.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_project_branch on public.projects;
create trigger trg_validate_project_branch
  before insert or update on public.projects
  for each row execute function public.validate_project_branch_tenant_integrity();

-- ==============================================================================
-- 4. CUSTOM ROLES & PERMISSIONS TABLES
-- Additive structure preserving standard roles (owner, admin, designer, supervisor, member)
-- ==============================================================================
create table if not exists public.custom_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Custom Roles
drop trigger if exists trg_custom_roles_updated_at on public.custom_roles;
create trigger trg_custom_roles_updated_at 
  before update on public.custom_roles 
  for each row execute function public.set_updated_at();

create index if not exists ifs_custom_roles_org on public.custom_roles(organization_id);
create unique index if not exists uq_custom_roles_org_name on public.custom_roles(organization_id, name);

-- Custom Roles RLS
alter table public.custom_roles enable row level security;

drop policy if exists "Tenant access on custom_roles" on public.custom_roles;
create policy "Tenant access on custom_roles"
  on public.custom_roles for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- Custom Role Permissions Table
create table if not exists public.custom_role_permissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  custom_role_id uuid not null references public.custom_roles(id) on delete cascade,
  permission_key text not null,
  created_at timestamptz not null default now()
);

create index if not exists ifs_crp_org on public.custom_role_permissions(organization_id);
create index if not exists ifs_crp_role on public.custom_role_permissions(custom_role_id);
create unique index if not exists uq_crp_role_perm on public.custom_role_permissions(custom_role_id, permission_key);

-- Custom Role Permissions RLS
alter table public.custom_role_permissions enable row level security;

drop policy if exists "Tenant access on custom_role_permissions" on public.custom_role_permissions;
create policy "Tenant access on custom_role_permissions"
  on public.custom_role_permissions for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- Cross-tenant validation trigger on custom_role_permissions: Ensure custom_role belongs to same organization
create or replace function public.validate_crp_tenant_integrity()
returns trigger as $$
declare
  v_role_org uuid;
begin
  select organization_id into v_role_org from public.custom_roles where id = new.custom_role_id;
  if v_role_org is null or v_role_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Custom role does not belong to your organization.';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_crp_tenant on public.custom_role_permissions;
create trigger trg_validate_crp_tenant
  before insert or update on public.custom_role_permissions
  for each row execute function public.validate_crp_tenant_integrity();

-- Add custom_role_id to profiles (nullable)
alter table if exists public.profiles
  add column if not exists custom_role_id uuid references public.custom_roles(id) on delete set null;

create index if not exists ifs_profiles_custom_role on public.profiles(custom_role_id);

-- Database-enforced validation trigger: Ensure profile's custom_role belongs to same organization
create or replace function public.validate_profile_custom_role_tenant_integrity()
returns trigger as $$
declare
  v_role_org uuid;
begin
  if new.custom_role_id is not null then
    select organization_id into v_role_org from public.custom_roles where id = new.custom_role_id;
    if v_role_org is null or v_role_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Assigned custom role does not belong to your organization.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_profile_custom_role on public.profiles;
create trigger trg_validate_profile_custom_role
  before insert or update on public.profiles
  for each row execute function public.validate_profile_custom_role_tenant_integrity();

-- Database-enforced privilege escalation protection for custom roles
create or replace function public.protect_custom_role_escalation()
returns trigger as $$
declare
  v_caller_role text;
begin
  select role into v_caller_role from public.profiles where id = public.current_app_user_id();
  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Unauthorized: Only studio owners and admins can configure custom roles and permissions.';
  end if;
  if TG_OP = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_protect_custom_role_admin on public.custom_roles;
create trigger trg_protect_custom_role_admin
  before insert or update or delete on public.custom_roles
  for each row execute function public.protect_custom_role_escalation();

drop trigger if exists trg_protect_crp_admin on public.custom_role_permissions;
create trigger trg_protect_crp_admin
  before insert or update or delete on public.custom_role_permissions
  for each row execute function public.protect_custom_role_escalation();

-- ==============================================================================
-- 5. APPROVAL WORKFLOWS TABLE
-- Practical governance layer for Purchase Orders, Expenses, and Financial Commitments
-- ==============================================================================
create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  entity_type text not null check (entity_type in ('purchase_order', 'expense')),
  entity_id uuid not null,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  assigned_to uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  title text not null,
  description text,
  amount numeric check (amount is null or amount >= 0),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Triggers & Indexes for Approval Requests
drop trigger if exists trg_approvals_updated_at on public.approval_requests;
create trigger trg_approvals_updated_at 
  before update on public.approval_requests 
  for each row execute function public.set_updated_at();

create index if not exists ifs_approvals_org on public.approval_requests(organization_id);
create index if not exists ifs_approvals_status on public.approval_requests(status);
create index if not exists ifs_approvals_entity on public.approval_requests(entity_type, entity_id);
create index if not exists ifs_approvals_requester on public.approval_requests(requested_by);
create index if not exists ifs_approvals_assigned on public.approval_requests(assigned_to);

-- Approval Requests RLS
alter table public.approval_requests enable row level security;

drop policy if exists "Tenant access on approval_requests" on public.approval_requests;
create policy "Tenant access on approval_requests"
  on public.approval_requests for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

-- Database-enforced validation trigger: Complete cross-tenant, entity ownership, and authorization protection
create or replace function public.check_approval_request_org_integrity()
returns trigger as $$
declare
  v_requester_org uuid;
  v_assigned_org uuid;
  v_reviewed_org uuid;
  v_entity_org uuid;
  v_caller_role text;
  v_caller_id uuid;
begin
  v_caller_id := public.current_app_user_id();

  -- 1. Immutability & tenant protection on update
  if TG_OP = 'UPDATE' then
    if new.organization_id <> old.organization_id then
      raise exception 'Cross-tenant violation: Cannot change organization of an approval request.';
    end if;

    if old.status in ('approved', 'rejected', 'cancelled') and (
      new.entity_id <> old.entity_id or
      new.entity_type <> old.entity_type or
      new.amount is distinct from old.amount or
      new.requested_by <> old.requested_by
    ) then
      raise exception 'Invalid operation: Cannot modify entity, requester, or amount on an approval request that is already %.', old.status;
    end if;
  end if;

  -- 2. Requester must belong to same organization
  select organization_id into v_requester_org from public.profiles where id = new.requested_by;
  if not found or v_requester_org is null then
    raise exception 'Requester not found: Profile % does not exist.', new.requested_by;
  end if;
  if v_requester_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Requester does not belong to your organization.';
  end if;

  -- 3. Assigned user (if present) must belong to same organization
  if new.assigned_to is not null then
    select organization_id into v_assigned_org from public.profiles where id = new.assigned_to;
    if not found or v_assigned_org is null then
      raise exception 'Assignee not found: Profile % does not exist.', new.assigned_to;
    end if;
    if v_assigned_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Assigned reviewer does not belong to your organization.';
    end if;
  end if;

  -- 4. Reviewer (if present) must belong to same organization
  if new.reviewed_by is not null then
    select organization_id into v_reviewed_org from public.profiles where id = new.reviewed_by;
    if not found or v_reviewed_org is null then
      raise exception 'Reviewer not found: Profile % does not exist.', new.reviewed_by;
    end if;
    if v_reviewed_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Reviewer does not belong to your organization.';
    end if;
  end if;

  -- 5. Entity existence, type validation, and database-level cross-tenant ownership enforcement
  if new.entity_type = 'expense' then
    v_entity_org := null;
    select organization_id into v_entity_org from public.expenses where id = new.entity_id;
    if not found or v_entity_org is null then
      raise exception 'Entity not found: Referenced expense % does not exist.', new.entity_id;
    end if;
    if v_entity_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Referenced expense % does not belong to your organization.', new.entity_id;
    end if;

  elsif new.entity_type = 'purchase_order' then
    v_entity_org := null;
    select organization_id into v_entity_org from public.purchases where id = new.entity_id;
    if not found or v_entity_org is null then
      raise exception 'Entity not found: Referenced purchase order % does not exist.', new.entity_id;
    end if;
    if v_entity_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Referenced purchase order % does not belong to your organization.', new.entity_id;
    end if;

  else
    raise exception 'Unsupported entity type: %. Approval requests only support "expense" and "purchase_order".', new.entity_type;
  end if;

  -- 6. Decision Authorization Protection:
  -- If updating status to approved or rejected, only authorized callers (owner, admin, or assigned_to) can make the decision
  if TG_OP = 'UPDATE' and (new.status in ('approved', 'rejected') and old.status = 'pending') then
    select role into v_caller_role from public.profiles where id = v_caller_id;
    if v_caller_role is null or (v_caller_role not in ('owner', 'admin') and old.assigned_to is distinct from v_caller_id) then
      raise exception 'Unauthorized: Only studio owners, admins, or designated reviewers can approve or reject requests.';
    end if;

    -- Automatically stamp reviewer and timestamp if not already provided
    if new.reviewed_by is null then
      new.reviewed_by := v_caller_id;
    end if;
    if new.reviewed_at is null then
      new.reviewed_at := now();
    end if;
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Maintain validate_approval_request_integrity as a compatible trigger wrapper
create or replace function public.validate_approval_request_integrity()
returns trigger as $$
begin
  return public.check_approval_request_org_integrity();
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop trigger if exists trg_validate_approval_request on public.approval_requests;
create trigger trg_validate_approval_request
  before insert or update on public.approval_requests
  for each row execute function public.check_approval_request_org_integrity();

-- ==============================================================================
-- 6. SECURE RPC: review_approval_request
-- Atomic decision execution with database authorization and auditing
-- ==============================================================================
create or replace function public.review_approval_request(
  p_request_id uuid,
  p_decision text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid;
  v_caller_id uuid;
  v_caller_role text;
  v_req record;
begin
  -- 1. Verify caller
  v_caller_id := public.current_app_user_id();
  if v_caller_id is null then
    raise exception 'Unauthorized: Authentication required.';
  end if;

  v_org_id := public.current_user_org_id();
  if v_org_id is null then
    raise exception 'Unauthorized: No active organization found.';
  end if;

  -- 2. Validate decision input
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Validation error: Decision must be either "approved" or "rejected".';
  end if;

  -- 3. Retrieve request
  select * into v_req from public.approval_requests 
  where id = p_request_id and organization_id = v_org_id;

  if v_req.id is null then
    raise exception 'Not found: Approval request does not exist in your organization.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Invalid operation: Approval request is already %.', v_req.status;
  end if;

  -- 4. Check reviewer role authorization
  select role into v_caller_role from public.profiles where id = v_caller_id;
  if v_caller_role is null or (v_caller_role not in ('owner', 'admin') and v_req.assigned_to is distinct from v_caller_id) then
    raise exception 'Unauthorized: Only studio owners, admins, or designated reviewers can decide on approvals.';
  end if;

  -- 5. Update approval request record
  update public.approval_requests
  set
    status = p_decision,
    reviewed_at = now(),
    reviewed_by = v_caller_id,
    review_notes = p_notes,
    updated_at = now()
  where id = p_request_id and organization_id = v_org_id;

  return json_build_object(
    'success', true,
    'id', p_request_id,
    'status', p_decision,
    'reviewed_by', v_caller_id,
    'reviewed_at', now()
  );
end;
$$;

-- Revoke all permissions from public/anon and grant execute solely to anon, authenticated users
revoke all on function public.review_approval_request(uuid, text, text) from public;
grant execute on function public.review_approval_request(uuid, text, text) to anon, authenticated;
-- <<< END MIGRATION: 20260907_p2_enterprise_expansion.sql

-- >>> BEGIN MIGRATION: 20261004_change_requests.sql
-- Auditable change-request workflow with client approval and atomic project updates.

create table if not exists public.change_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  related_boq_item_id uuid references public.boq_items(id) on delete set null,
  title text not null,
  description text not null default '',
  requested_by text not null,
  additional_quantity numeric not null check (additional_quantity > 0),
  unit text not null default 'Nos',
  additional_material_cost numeric not null check (additional_material_cost >= 0),
  additional_labour_cost numeric not null check (additional_labour_cost >= 0),
  selling_price numeric not null check (selling_price >= 0),
  gst_percent numeric not null default 0 check (gst_percent >= 0 and gst_percent <= 100),
  valid_until date,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'internal_review', 'client_approval', 'approved', 'rejected')),
  share_token_hash text unique,
  decision_at timestamptz,
  decision_comment text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_change_requests_org_project
  on public.change_requests (organization_id, project_id, created_at desc);
create index if not exists idx_change_requests_status
  on public.change_requests (organization_id, status);

drop trigger if exists trg_change_requests_updated_at on public.change_requests;
create trigger trg_change_requests_updated_at
  before update on public.change_requests
  for each row execute function public.set_updated_at();

alter table public.change_requests enable row level security;
drop policy if exists "Tenant read change_requests" on public.change_requests;
create policy "Tenant read change_requests"
  on public.change_requests for select
  using (organization_id = public.current_user_org_id());
drop policy if exists "Tenant create change_requests" on public.change_requests;
create policy "Tenant create change_requests"
  on public.change_requests for insert
  with check (
    organization_id = public.current_user_org_id()
    and status = 'draft'
    and created_by = public.current_app_user_id()
  );

create table if not exists public.change_request_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  change_request_id uuid not null references public.change_requests(id) on delete cascade,
  action text not null,
  previous_status text,
  new_status text,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default 'Team member',
  comment text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_change_request_events_parent
  on public.change_request_events (change_request_id, created_at desc);
alter table public.change_request_events enable row level security;
drop policy if exists "Tenant read change_request_events" on public.change_request_events;
create policy "Tenant read change_request_events"
  on public.change_request_events for select
  using (organization_id = public.current_user_org_id());

create or replace function public.audit_change_request_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  select full_name into v_actor_name from public.profiles where id = public.current_app_user_id();
  insert into public.change_request_events (
    organization_id, change_request_id, action, previous_status, new_status,
    actor_id, actor_name, comment
  ) values (
    new.organization_id, new.id,
    case when tg_op = 'INSERT' then 'created' else new.status end,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status, public.current_app_user_id(),
    coalesce(v_actor_name, case when public.current_app_user_id() is null then 'Client' else 'Team member' end),
    case when tg_op = 'UPDATE' and new.decision_comment is distinct from old.decision_comment
      then new.decision_comment else null end
  );
  return new;
end;
$$;

drop trigger if exists trg_audit_change_request_change on public.change_requests;
create trigger trg_audit_change_request_change
  after insert or update on public.change_requests
  for each row execute function public.audit_change_request_change();

create or replace function public.guard_change_request_transition()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status
     and current_setting('app.change_request_transition', true) is distinct from 'yes' then
    raise exception 'Change request status must be updated through the workflow.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_change_request_transition on public.change_requests;
create trigger trg_guard_change_request_transition
  before update on public.change_requests
  for each row execute function public.guard_change_request_transition();

create or replace function public.transition_change_request(
  p_change_request_id uuid,
  p_new_status text,
  p_share_token_hash text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.change_requests%rowtype;
begin
  select * into v_request
  from public.change_requests
  where id = p_change_request_id
    and organization_id = public.current_user_org_id()
  for update;
  if not found then raise exception 'Change request not found.'; end if;

  if not exists (
    select 1 from public.profiles
    where id = public.current_app_user_id()
      and organization_id = v_request.organization_id
      and role in ('owner', 'admin')
  ) then
    raise exception 'Only an owner or admin can move a change request through internal review.';
  end if;
  if not (
    (v_request.status = 'draft' and p_new_status = 'submitted')
    or (v_request.status = 'submitted' and p_new_status = 'internal_review')
    or (v_request.status = 'internal_review' and p_new_status = 'client_approval')
    or (v_request.status = 'client_approval' and p_new_status = 'client_approval')
  ) then
    raise exception 'This change request cannot move from % to %.', v_request.status, p_new_status;
  end if;
  if p_new_status = 'client_approval' and
     (p_share_token_hash is null or length(p_share_token_hash) <> 64) then
    raise exception 'A valid secure client approval link is required.';
  end if;
  if p_new_status = 'client_approval' and v_request.valid_until is not null
     and v_request.valid_until < current_date then
    raise exception 'This change request has expired. Create a new request with a future validity date.';
  end if;

  perform set_config('app.change_request_transition', 'yes', true);
  update public.change_requests
  set status = p_new_status,
      share_token_hash = case when p_new_status = 'client_approval' then p_share_token_hash else share_token_hash end
  where id = v_request.id;

  if v_request.status = 'client_approval' then
    insert into public.change_request_events (
      organization_id, change_request_id, action, previous_status, new_status,
      actor_id, actor_name
    ) values (
      v_request.organization_id, v_request.id, 'link_renewed',
      v_request.status, v_request.status, public.current_app_user_id(),
      coalesce((select full_name from public.profiles where id = public.current_app_user_id()), 'Team member')
    );
  end if;
end;
$$;

create or replace function public.get_shared_change_request(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_request public.change_requests%rowtype;
  v_events jsonb;
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Invalid change-request link.'; end if;
  select * into v_request
  from public.change_requests
  where share_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and status in ('client_approval', 'approved', 'rejected', 'internal_review');
  if not found then raise exception 'Change-request link is invalid or no longer available.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'action', e.action, 'actor_name', e.actor_name, 'comment', e.comment,
    'details', e.details,
    'created_at', e.created_at
  ) order by e.created_at), '[]'::jsonb)
  into v_events
  from public.change_request_events e
  where e.change_request_id = v_request.id;

  return jsonb_build_object(
    'id', v_request.id,
    'project_name', (select name from public.projects where id = v_request.project_id),
    'title', v_request.title,
    'description', v_request.description,
    'requested_by', v_request.requested_by,
    'additional_quantity', v_request.additional_quantity,
    'unit', v_request.unit,
    'additional_material_cost', v_request.additional_material_cost,
    'additional_labour_cost', v_request.additional_labour_cost,
    'selling_price', v_request.selling_price,
    'gst_percent', v_request.gst_percent,
    'status', v_request.status,
    'valid_until', v_request.valid_until,
    'decision_at', v_request.decision_at,
    'decision_comment', v_request.decision_comment,
    'events', v_events
  );
end;
$$;

create or replace function public.respond_to_shared_change_request(
  p_token text,
  p_action text,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_request public.change_requests%rowtype;
  v_new_status text;
  v_project public.projects%rowtype;
  v_material_rate numeric;
  v_labour_rate numeric;
  v_selling_rate numeric;
  v_gst_amount numeric;
  v_total_cost numeric;
  v_new_contract numeric;
  v_new_budget numeric;
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Invalid change-request link.'; end if;
  if p_action not in ('approved', 'rejected', 'changes_requested') then
    raise exception 'Unsupported change-request decision.';
  end if;
  if p_action = 'changes_requested' and nullif(trim(p_comment), '') is null then
    raise exception 'Add a comment describing the requested changes.';
  end if;

  select * into v_request
  from public.change_requests
  where share_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  for update;
  if not found or v_request.status <> 'client_approval' then
    raise exception 'This change request is no longer awaiting client approval.';
  end if;
  if v_request.valid_until is not null and v_request.valid_until < current_date then
    raise exception 'This change request has expired.';
  end if;

  v_new_status := case when p_action = 'changes_requested' then 'internal_review' else p_action end;
  perform set_config('app.change_request_transition', 'yes', true);
  update public.change_requests
  set status = v_new_status,
      decision_at = now(),
      decision_comment = nullif(trim(p_comment), '')
  where id = v_request.id;

  if p_action = 'approved' then
    select * into v_project
    from public.projects
    where id = v_request.project_id
      and organization_id = v_request.organization_id
    for update;
    if not found then raise exception 'Project not found for this change request.'; end if;

    v_material_rate := v_request.additional_material_cost / v_request.additional_quantity;
    v_labour_rate := v_request.additional_labour_cost / v_request.additional_quantity;
    v_selling_rate := v_request.selling_price / v_request.additional_quantity;
    v_gst_amount := v_request.selling_price * v_request.gst_percent / 100;
    v_total_cost := v_request.additional_material_cost + v_request.additional_labour_cost;
    v_new_contract := coalesce(v_project.contract_value, v_project.budget, 0) +
      v_request.selling_price + v_gst_amount;
    v_new_budget := coalesce(v_project.budget, 0) + v_total_cost;

    insert into public.boq_items (
      organization_id, project_id, room_id, item_name, description, category,
      quantity, unit, rate, estimated_cost, material_rate, labour_rate,
      selling_rate, gst_percent, approved_at
    ) values (
      v_request.organization_id, v_request.project_id,
      (select room_id from public.boq_items where id = v_request.related_boq_item_id),
      'Change: ' || v_request.title, v_request.description, 'Change Work',
      v_request.additional_quantity, v_request.unit,
      v_total_cost / v_request.additional_quantity,
      v_total_cost,
      v_material_rate, v_labour_rate, v_selling_rate, v_request.gst_percent, now()
    );

    update public.projects
    set contract_value = v_new_contract,
        budget = v_new_budget
    where id = v_project.id;

    insert into public.change_request_events (
      organization_id, change_request_id, action, previous_status, new_status,
      actor_name, comment, details
    ) values (
      v_request.organization_id, v_request.id, 'project_financials_updated',
      'client_approval', 'approved', 'Client', nullif(trim(p_comment), ''),
      jsonb_build_object(
        'previous_contract_value', coalesce(v_project.contract_value, v_project.budget, 0),
        'new_contract_value', v_new_contract,
        'previous_budget', v_project.budget,
        'new_budget', v_new_budget,
        'boq_cost_added', v_total_cost,
        'revenue_added', v_request.selling_price + v_gst_amount
      )
    );
  end if;

  return public.get_shared_change_request(p_token);
end;
$$;

revoke all on function public.transition_change_request(uuid, text, text) from public;
revoke all on function public.get_shared_change_request(text) from public;
revoke all on function public.respond_to_shared_change_request(text, text, text) from public;
grant execute on function public.transition_change_request(uuid, text, text) to anon, authenticated;
grant execute on function public.get_shared_change_request(text) to anon, authenticated;
grant execute on function public.respond_to_shared_change_request(text, text, text) to anon, authenticated;
-- <<< END MIGRATION: 20261004_change_requests.sql

-- >>> BEGIN MIGRATION: 20261004_goods_receipts.sql
-- Transactional goods receipts tied to existing purchase order lines.

alter table public.purchase_items
  add column if not exists received_quantity numeric not null default 0
    check (received_quantity >= 0),
  add column if not exists rejected_quantity numeric not null default 0
    check (rejected_quantity >= 0);

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete restrict,
  grn_number text not null,
  received_on date not null default current_date,
  site_location text not null,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, grn_number)
);

create table if not exists public.goods_receipt_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  goods_receipt_id uuid not null references public.goods_receipts(id) on delete cascade,
  purchase_item_id uuid not null references public.purchase_items(id) on delete restrict,
  item_name text not null,
  unit text not null,
  ordered_quantity numeric not null check (ordered_quantity > 0),
  delivered_quantity numeric not null check (delivered_quantity > 0),
  accepted_quantity numeric not null check (accepted_quantity >= 0),
  rejected_quantity numeric not null check (rejected_quantity >= 0),
  actual_rate numeric check (actual_rate is null or actual_rate >= 0),
  created_at timestamptz not null default now(),
  check (accepted_quantity + rejected_quantity = delivered_quantity)
);

create index if not exists idx_goods_receipts_purchase
  on public.goods_receipts (purchase_id, received_on desc);
create index if not exists idx_goods_receipts_project
  on public.goods_receipts (organization_id, project_id, received_on desc);
create index if not exists idx_goods_receipt_items_receipt
  on public.goods_receipt_items (goods_receipt_id);

alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_items enable row level security;
drop policy if exists "Tenant read goods_receipts" on public.goods_receipts;
create policy "Tenant read goods_receipts"
  on public.goods_receipts for select
  using (organization_id = public.current_user_org_id());
drop policy if exists "Tenant read goods_receipt_items" on public.goods_receipt_items;
create policy "Tenant read goods_receipt_items"
  on public.goods_receipt_items for select
  using (organization_id = public.current_user_org_id());

create or replace function public.prevent_received_purchase_line_edit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.goods_receipt_items
    where purchase_item_id = old.id
  ) and current_setting('app.recording_goods_receipt', true) is distinct from 'yes' then
    raise exception 'A purchase order line with a goods receipt is immutable.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_received_purchase_line_edit on public.purchase_items;
create trigger trg_prevent_received_purchase_line_edit
  before update or delete on public.purchase_items
  for each row execute function public.prevent_received_purchase_line_edit();

create or replace function public.prevent_received_purchase_header_edit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.goods_receipts where purchase_id = old.id) then
    if (new.project_id, new.vendor_id, new.po_number, new.order_date, new.total_amount)
       is distinct from
       (old.project_id, old.vendor_id, old.po_number, old.order_date, old.total_amount) then
      raise exception 'Core purchase order details cannot change after a goods receipt.';
    end if;
    if new.status is distinct from old.status
       and (current_setting('app.recording_goods_receipt', true) is distinct from 'yes'
            or new.status not in ('partially_received', 'received')) then
      raise exception 'Purchase receipt status is maintained by the goods receipt workflow.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_received_purchase_header_edit on public.purchases;
create trigger trg_prevent_received_purchase_header_edit
  before update on public.purchases
  for each row execute function public.prevent_received_purchase_header_edit();

create or replace function public.record_goods_receipt(
  p_purchase_id uuid,
  p_received_on date,
  p_site_location text,
  p_notes text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid := public.current_user_org_id();
  v_purchase public.purchases%rowtype;
  v_line public.purchase_items%rowtype;
  v_input record;
  v_receipt_id uuid;
  v_grn_number text;
  v_has_line boolean := false;
  v_all_received boolean := true;
  v_has_received boolean := false;
  v_delivered numeric;
  v_rejected numeric;
  v_accepted numeric;
  v_remaining numeric;
begin
  if public.current_app_user_id() is null or v_org_id is null then
    raise exception 'Authentication is required to record a goods receipt.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = public.current_app_user_id() and organization_id = v_org_id
      and role in ('owner', 'admin', 'supervisor')
  ) then
    raise exception 'Only an owner, admin, or site supervisor can record a goods receipt.';
  end if;
  if nullif(trim(p_site_location), '') is null then
    raise exception 'Site or delivery location is required.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one purchase order line to the receipt.';
  end if;

  select * into v_purchase
  from public.purchases
  where id = p_purchase_id and organization_id = v_org_id
  for update;
  if not found then
    raise exception 'Purchase order not found in your organization.';
  end if;
  if v_purchase.status not in ('ordered', 'partially_received') then
    raise exception 'Only ordered or partially received purchase orders can receive goods.';
  end if;

  v_grn_number := 'GRN-' || to_char(coalesce(p_received_on, current_date), 'YYYYMMDD') ||
    '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.goods_receipts (
    organization_id, project_id, purchase_id, grn_number, received_on,
    site_location, notes, created_by
  ) values (
    v_org_id, v_purchase.project_id, v_purchase.id, v_grn_number,
    coalesce(p_received_on, current_date), trim(p_site_location),
    nullif(trim(p_notes), ''), public.current_app_user_id()
  ) returning id into v_receipt_id;

  perform set_config('app.recording_goods_receipt', 'yes', true);
  for v_input in
    select * from jsonb_to_recordset(p_items) as x(
      purchase_item_id uuid,
      delivered_quantity numeric,
      rejected_quantity numeric,
      actual_rate numeric
    )
  loop
    v_has_line := true;
    v_delivered := coalesce(v_input.delivered_quantity, 0);
    v_rejected := coalesce(v_input.rejected_quantity, 0);
    if v_delivered <= 0 or v_rejected < 0 or v_rejected > v_delivered then
      raise exception 'Delivered quantity must be positive and rejected quantity cannot exceed delivered quantity.';
    end if;
    if v_input.actual_rate is not null and v_input.actual_rate < 0 then
      raise exception 'Actual unit rate cannot be negative.';
    end if;

    select * into v_line
    from public.purchase_items
    where id = v_input.purchase_item_id
      and purchase_id = v_purchase.id
      and organization_id = v_org_id
    for update;
    if not found then
      raise exception 'A selected line does not belong to this purchase order.';
    end if;

    v_accepted := v_delivered - v_rejected;
    v_remaining := v_line.quantity - v_line.received_quantity;
    if v_accepted > v_remaining then
      raise exception 'Accepted quantity for "%" exceeds the remaining ordered quantity (% %).',
        v_line.item_name, v_remaining, v_line.unit;
    end if;

    insert into public.goods_receipt_items (
      organization_id, goods_receipt_id, purchase_item_id, item_name, unit,
      ordered_quantity, delivered_quantity, accepted_quantity, rejected_quantity, actual_rate
    ) values (
      v_org_id, v_receipt_id, v_line.id, v_line.item_name, v_line.unit,
      v_line.quantity, v_delivered, v_accepted, v_rejected, v_input.actual_rate
    );

    update public.purchase_items
    set received_quantity = received_quantity + v_accepted,
        rejected_quantity = rejected_quantity + v_rejected
    where id = v_line.id;
  end loop;

  if not v_has_line then
    raise exception 'Add at least one purchase order line to the receipt.';
  end if;

  select bool_and(pi.received_quantity >= pi.quantity),
         bool_or(pi.received_quantity > 0)
  into v_all_received, v_has_received
  from public.purchase_items pi
  where pi.purchase_id = v_purchase.id;

  update public.purchases
  set status = case
    when coalesce(v_all_received, false) then 'received'
    when coalesce(v_has_received, false) then 'partially_received'
    else status
  end
  where id = v_purchase.id;

  return v_receipt_id;
end;
$$;

revoke all on function public.record_goods_receipt(uuid, date, text, text, jsonb) from public;
grant execute on function public.record_goods_receipt(uuid, date, text, text, jsonb) to anon, authenticated;

create or replace function public.get_vendor_scorecards()
returns table (
  vendor_id uuid,
  order_count bigint,
  project_count bigint,
  total_purchase_value numeric,
  average_unit_price numeric,
  comparable_price_score numeric,
  quality_score numeric,
  average_delivery_delay_days numeric,
  delivery_score numeric,
  rejected_quantity numeric,
  overall_score numeric
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with scoped_vendors as (
    select v.id, v.rating
    from public.vendors v
    where v.organization_id = public.current_user_org_id()
  ),
  vendor_items as (
    select p.vendor_id,
           lower(trim(pi.item_name)) as item_key,
           lower(trim(pi.unit)) as unit_key,
           avg(pi.rate) as average_rate
    from public.purchases p
    join public.purchase_items pi on pi.purchase_id = p.id
    where p.organization_id = public.current_user_org_id()
      and p.status in ('ordered', 'partially_received', 'received')
    group by p.vendor_id, lower(trim(pi.item_name)), lower(trim(pi.unit))
  ),
  comparable_items as (
    select own.vendor_id,
           own.average_rate,
           avg(other.average_rate) as competitor_average
    from vendor_items own
    join vendor_items other
      on other.item_key = own.item_key
     and other.unit_key = own.unit_key
     and other.vendor_id <> own.vendor_id
    group by own.vendor_id, own.item_key, own.unit_key, own.average_rate
  ),
  price_scores as (
    select vendor_id,
           avg(least(100, competitor_average / nullif(average_rate, 0) * 100)) as score,
           avg(average_rate) as average_unit_price
    from comparable_items
    group by vendor_id
  ),
  all_prices as (
    select vendor_id, avg(average_rate) as average_unit_price
    from vendor_items
    group by vendor_id
  ),
  orders as (
    select p.vendor_id,
           count(*) as order_count,
           count(distinct p.project_id) as project_count,
           sum(p.total_amount) as total_purchase_value
    from public.purchases p
    where p.organization_id = public.current_user_org_id()
      and p.status <> 'cancelled'
    group by p.vendor_id
  ),
  delivery as (
    select p.vendor_id,
           avg(greatest(0, last_receipt.received_on - p.expected_delivery)) as average_delay
    from public.purchases p
    join lateral (
      select max(gr.received_on) as received_on
      from public.goods_receipts gr
      where gr.purchase_id = p.id
        and gr.organization_id = public.current_user_org_id()
    ) last_receipt on last_receipt.received_on is not null
    where p.organization_id = public.current_user_org_id()
      and p.status = 'received'
      and p.expected_delivery is not null
    group by p.vendor_id
  ),
  rejects as (
    select p.vendor_id,
           coalesce(sum(gri.rejected_quantity), 0) as rejected_quantity,
           coalesce(sum(gri.delivered_quantity), 0) as delivered_quantity
    from public.purchases p
    join public.goods_receipts gr on gr.purchase_id = p.id
    join public.goods_receipt_items gri on gri.goods_receipt_id = gr.id
    where p.organization_id = public.current_user_org_id()
    group by p.vendor_id
  ),
  score_parts as (
    select v.id as vendor_id,
           coalesce(ps.score, 50)::numeric as price_score,
           greatest(0, least(100,
             coalesce(v.rating, 2.5) * 20 -
             coalesce(r.rejected_quantity / nullif(r.delivered_quantity, 0) * 100, 0)
           ))::numeric as quality_score,
           coalesce(d.average_delay, 0)::numeric as average_delay,
           case when d.average_delay is null then 50::numeric
                else greatest(0, 100 - d.average_delay * 5)::numeric
           end as delivery_score
    from scoped_vendors v
    left join price_scores ps on ps.vendor_id = v.id
    left join delivery d on d.vendor_id = v.id
    left join rejects r on r.vendor_id = v.id
  )
  select v.id,
         coalesce(o.order_count, 0),
         coalesce(o.project_count, 0),
         coalesce(o.total_purchase_value, 0)::numeric,
         coalesce(ap.average_unit_price, 0)::numeric,
         round(sp.price_score, 1),
         round(sp.quality_score, 1),
         round(sp.average_delay, 1),
         round(sp.delivery_score, 1),
         coalesce(r.rejected_quantity, 0)::numeric,
         round(sp.price_score * 0.4 + sp.quality_score * 0.3 + sp.delivery_score * 0.3, 1)
  from scoped_vendors v
  join score_parts sp on sp.vendor_id = v.id
  left join orders o on o.vendor_id = v.id
  left join all_prices ap on ap.vendor_id = v.id
  left join rejects r on r.vendor_id = v.id
  order by v.id;
$$;

revoke all on function public.get_vendor_scorecards() from public;
grant execute on function public.get_vendor_scorecards() to anon, authenticated;
-- <<< END MIGRATION: 20261004_goods_receipts.sql

-- >>> BEGIN MIGRATION: 20261004_quotation_workflow.sql
-- Additive quotation workflow with auditable client decisions.

create extension if not exists pgcrypto with schema extensions;

alter table public.boq_items
  add column if not exists material_rate numeric check (material_rate is null or material_rate >= 0),
  add column if not exists labour_rate numeric check (labour_rate is null or labour_rate >= 0),
  add column if not exists selling_rate numeric check (selling_rate is null or selling_rate >= 0),
  add column if not exists gst_percent numeric not null default 0
    check (gst_percent >= 0 and gst_percent <= 100),
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references public.profiles(id) on delete set null;

create table if not exists public.boq_approval_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  item_id uuid references public.boq_items(id) on delete set null,
  action text not null check (action in ('approved', 'reopened')),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default 'Team member',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_boq_approval_events_project
  on public.boq_approval_events (project_id, created_at desc);
alter table public.boq_approval_events enable row level security;
drop policy if exists "Tenant read boq_approval_events" on public.boq_approval_events;
create policy "Tenant read boq_approval_events"
  on public.boq_approval_events for select
  using (organization_id = public.current_user_org_id());

create or replace function public.audit_boq_approval_changes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text;
begin
  if old.approved_at is not null
     and (new.item_name, new.description, new.category, new.quantity, new.unit,
          new.rate, new.estimated_cost, new.material_rate, new.labour_rate,
          new.selling_rate, new.gst_percent)
         is distinct from
         (old.item_name, old.description, old.category, old.quantity, old.unit,
          old.rate, old.estimated_cost, old.material_rate, old.labour_rate,
          old.selling_rate, old.gst_percent) then
    new.approved_at := null;
    new.approved_by := null;

    select full_name into v_actor_name from public.profiles where id = public.current_app_user_id();
    insert into public.boq_approval_events (
      organization_id, project_id, item_id, action, actor_id, actor_name, details
    ) values (
      old.organization_id, old.project_id, old.id, 'reopened', public.current_app_user_id(),
      coalesce(v_actor_name, 'Team member'),
      jsonb_build_object('previous_quantity', old.quantity, 'new_quantity', new.quantity,
                         'previous_rate', old.rate, 'new_rate', new.rate)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_boq_approval_changes on public.boq_items;
create trigger trg_audit_boq_approval_changes
  before update on public.boq_items
  for each row execute function public.audit_boq_approval_changes();

create or replace function public.approve_project_boq(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid := public.current_user_org_id();
  v_actor_name text;
  v_count integer;
  v_total numeric;
begin
  if public.current_app_user_id() is null or v_org_id is null then
    raise exception 'Authentication is required to approve a BOQ.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = public.current_app_user_id() and organization_id = v_org_id and role in ('owner', 'admin')
  ) then
    raise exception 'Only an owner or admin can approve the project BOQ.';
  end if;
  if not exists (
    select 1 from public.projects
    where id = p_project_id and organization_id = v_org_id
  ) then
    raise exception 'Project not found in your organization.';
  end if;

  update public.boq_items
  set approved_at = now(), approved_by = public.current_app_user_id()
  where project_id = p_project_id and organization_id = v_org_id;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Add at least one BOQ item before approval.';
  end if;

  select coalesce(sum(estimated_cost), 0) into v_total
  from public.boq_items
  where project_id = p_project_id and organization_id = v_org_id;
  select full_name into v_actor_name from public.profiles where id = public.current_app_user_id();

  insert into public.boq_approval_events (
    organization_id, project_id, action, actor_id, actor_name, details
  ) values (
    v_org_id, p_project_id, 'approved', public.current_app_user_id(),
    coalesce(v_actor_name, 'Team member'),
    jsonb_build_object('item_count', v_count, 'estimated_cost', v_total)
  );

  return jsonb_build_object('item_count', v_count, 'estimated_cost', v_total);
end;
$$;
revoke all on function public.approve_project_boq(uuid) from public;
grant execute on function public.approve_project_boq(uuid) to anon, authenticated;

create sequence if not exists public.quotation_number_seq;
grant usage, select on sequence public.quotation_number_seq to anon, authenticated;

create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  quote_number text not null default (
    'AE-' || to_char(current_date, 'YYYYMM') || '-' ||
    lpad(nextval('public.quotation_number_seq')::text, 5, '0')
  ),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'approved', 'rejected', 'changes_requested', 'expired')),
  currency text not null default 'INR',
  subtotal numeric not null check (subtotal >= 0),
  gst_amount numeric not null check (gst_amount >= 0),
  total numeric not null check (total >= 0),
  valid_until date,
  terms text not null default '',
  payment_terms text not null default '',
  items jsonb not null default '[]'::jsonb,
  company_snapshot jsonb not null default '{}'::jsonb,
  client_snapshot jsonb not null default '{}'::jsonb,
  project_snapshot jsonb not null default '{}'::jsonb,
  share_token_hash text unique,
  created_by uuid references public.profiles(id) on delete set null,
  sent_at timestamptz,
  decision_at timestamptz,
  decision_comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_quotations_org_project
  on public.quotations (organization_id, project_id, created_at desc);
create index if not exists idx_quotations_org_status
  on public.quotations (organization_id, status);

drop trigger if exists trg_quotations_updated_at on public.quotations;
create trigger trg_quotations_updated_at
  before update on public.quotations
  for each row execute function public.set_updated_at();

alter table public.quotations enable row level security;
drop policy if exists "Tenant access on quotations" on public.quotations;
create policy "Tenant access on quotations"
  on public.quotations for all
  using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

create table if not exists public.quotation_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  action text not null,
  previous_status text,
  new_status text,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default 'Team member',
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists idx_quotation_events_quotation
  on public.quotation_events (quotation_id, created_at desc);

alter table public.quotation_events enable row level security;
drop policy if exists "Tenant access on quotation_events" on public.quotation_events;
create policy "Tenant read quotation_events"
  on public.quotation_events for select
  using (organization_id = public.current_user_org_id());

create or replace function public.guard_quotation_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status = 'draft' and new.status = 'sent' and public.current_app_user_id() is not null then
    return new;
  end if;
  if old.status = 'sent'
     and new.status in ('approved', 'rejected', 'changes_requested')
     and current_setting('app.shared_quote_decision', true) = 'yes' then
    return new;
  end if;
  raise exception 'Quotation decisions must be submitted through the client approval link.';
end;
$$;

drop trigger if exists trg_guard_quotation_status_change on public.quotations;
create trigger trg_guard_quotation_status_change
  before update on public.quotations
  for each row execute function public.guard_quotation_status_change();

create or replace function public.audit_quotation_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  select full_name into v_actor_name
  from public.profiles
  where id = public.current_app_user_id();

  insert into public.quotation_events (
    organization_id, quotation_id, action, previous_status, new_status,
    actor_id, actor_name, comment
  ) values (
    new.organization_id, new.id,
    case when tg_op = 'INSERT' then 'created' else new.status end,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status, public.current_app_user_id(),
    coalesce(v_actor_name, case when public.current_app_user_id() is null then 'Client' else 'Team member' end),
    case when tg_op = 'UPDATE' and new.decision_comment is distinct from old.decision_comment
      then new.decision_comment else null end
  );
  return new;
end;
$$;

drop trigger if exists trg_audit_quotation_change on public.quotations;
create trigger trg_audit_quotation_change
  after insert or update on public.quotations
  for each row execute function public.audit_quotation_change();

create or replace function public.get_shared_quotation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_quote public.quotations%rowtype;
  v_events jsonb;
begin
  if p_token is null or length(p_token) < 32 then
    raise exception 'Invalid quotation link.';
  end if;

  select * into v_quote
  from public.quotations q
  where q.share_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and q.status in ('sent', 'approved', 'rejected', 'changes_requested', 'expired');

  if not found then
    raise exception 'Quotation link is invalid or no longer available.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'action', e.action,
    'actor_name', e.actor_name,
    'comment', e.comment,
    'created_at', e.created_at
  ) order by e.created_at), '[]'::jsonb)
  into v_events
  from public.quotation_events e
  where e.quotation_id = v_quote.id;

  return jsonb_build_object(
    'id', v_quote.id,
    'quote_number', v_quote.quote_number,
    'status', v_quote.status,
    'currency', v_quote.currency,
    'subtotal', v_quote.subtotal,
    'gst_amount', v_quote.gst_amount,
    'total', v_quote.total,
    'valid_until', v_quote.valid_until,
    'terms', v_quote.terms,
    'payment_terms', v_quote.payment_terms,
    'items', v_quote.items,
    'company_snapshot', v_quote.company_snapshot,
    'client_snapshot', v_quote.client_snapshot,
    'project_snapshot', v_quote.project_snapshot,
    'decision_at', v_quote.decision_at,
    'decision_comment', v_quote.decision_comment,
    'events', v_events
  );
end;
$$;

create or replace function public.respond_to_shared_quotation(
  p_token text,
  p_action text,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_quote public.quotations%rowtype;
  v_status text;
begin
  if p_token is null or length(p_token) < 32 then
    raise exception 'Invalid quotation link.';
  end if;
  if p_action not in ('approved', 'rejected', 'changes_requested') then
    raise exception 'Unsupported quotation decision.';
  end if;
  if p_action = 'changes_requested' and nullif(trim(p_comment), '') is null then
    raise exception 'Add a comment describing the requested changes.';
  end if;

  select * into v_quote
  from public.quotations q
  where q.share_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  for update;

  if not found or v_quote.status <> 'sent' then
    raise exception 'This quotation is no longer awaiting a response.';
  end if;
  if v_quote.valid_until is not null and v_quote.valid_until < current_date then
    raise exception 'This quotation has expired.';
  end if;

  v_status := p_action;
  perform set_config('app.shared_quote_decision', 'yes', true);
  update public.quotations
  set status = v_status,
      decision_at = now(),
      decision_comment = nullif(trim(p_comment), '')
  where id = v_quote.id;

  return public.get_shared_quotation(p_token);
end;
$$;

create or replace function public.renew_quotation_share_link(p_quotation_id uuid, p_token_hash text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quote public.quotations%rowtype;
  v_actor_name text;
begin
  select * into v_quote
  from public.quotations q
  where q.id = p_quotation_id
    and q.organization_id = public.current_user_org_id()
  for update;
  if not found or v_quote.status <> 'sent' then
    raise exception 'Only a quotation awaiting client response can get a new link.';
  end if;
  if p_token_hash is null or length(p_token_hash) <> 64 then
    raise exception 'Invalid secure link token.';
  end if;

  update public.quotations
  set share_token_hash = p_token_hash
  where id = v_quote.id;

  select full_name into v_actor_name from public.profiles where id = public.current_app_user_id();
  insert into public.quotation_events (
    organization_id, quotation_id, action, previous_status, new_status,
    actor_id, actor_name
  ) values (
    v_quote.organization_id, v_quote.id, 'link_renewed', v_quote.status,
    v_quote.status, public.current_app_user_id(), coalesce(v_actor_name, 'Team member')
  );
end;
$$;

revoke all on function public.get_shared_quotation(text) from public;
revoke all on function public.respond_to_shared_quotation(text, text, text) from public;
revoke all on function public.renew_quotation_share_link(uuid, text) from public;
grant execute on function public.get_shared_quotation(text) to anon, authenticated;
grant execute on function public.respond_to_shared_quotation(text, text, text) to anon, authenticated;
grant execute on function public.renew_quotation_share_link(uuid, text) to anon, authenticated;
-- <<< END MIGRATION: 20261004_quotation_workflow.sql

-- >>> BEGIN MIGRATION: 20261004_site_finance_portal.sql
-- Contractor bill controls, material wastage audit, and secure read-only client portal.

create table if not exists public.contractor_bills (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  boq_item_id uuid not null references public.boq_items(id) on delete restrict,
  invoice_number text not null,
  invoice_date date not null default current_date,
  billed_quantity numeric not null check (billed_quantity > 0),
  billed_rate numeric not null check (billed_rate > 0),
  amount numeric not null check (amount > 0),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'rejected', 'paid')),
  decision_comment text,
  expense_id uuid references public.expenses(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contractor_bill_amount_matches_qty check (
    abs(amount - billed_quantity * billed_rate) < 0.01
  )
);

create unique index if not exists idx_contractor_bills_unique_invoice
  on public.contractor_bills (organization_id, vendor_id, lower(trim(invoice_number)));
create index if not exists idx_contractor_bills_project
  on public.contractor_bills (organization_id, project_id, created_at desc);

drop trigger if exists trg_contractor_bills_updated_at on public.contractor_bills;
create trigger trg_contractor_bills_updated_at
  before update on public.contractor_bills
  for each row execute function public.set_updated_at();

alter table public.contractor_bills enable row level security;
drop policy if exists "Tenant read contractor bills" on public.contractor_bills;
create policy "Tenant read contractor bills" on public.contractor_bills
  for select using (organization_id = public.current_user_org_id());
drop policy if exists "Tenant create contractor bill drafts" on public.contractor_bills;
create policy "Tenant create contractor bill drafts" on public.contractor_bills
  for insert with check (
    organization_id = public.current_user_org_id()
    and status = 'draft'
    and created_by = public.current_app_user_id()
    and exists (
      select 1 from public.projects p
      where p.id = contractor_bills.project_id
        and p.organization_id = contractor_bills.organization_id
    )
    and exists (
      select 1 from public.vendors v
      where v.id = contractor_bills.vendor_id
        and v.organization_id = contractor_bills.organization_id
    )
    and exists (
      select 1 from public.boq_items b
      where b.id = contractor_bills.boq_item_id
        and b.project_id = contractor_bills.project_id
        and b.organization_id = contractor_bills.organization_id
        and b.approved_at is not null
    )
  );

create table if not exists public.contractor_bill_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  contractor_bill_id uuid not null references public.contractor_bills(id) on delete cascade,
  action text not null,
  previous_status text,
  new_status text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  comment text,
  created_at timestamptz not null default now()
);
create index if not exists idx_contractor_bill_events_parent
  on public.contractor_bill_events (contractor_bill_id, created_at);
alter table public.contractor_bill_events enable row level security;
drop policy if exists "Tenant read contractor bill events" on public.contractor_bill_events;
create policy "Tenant read contractor bill events" on public.contractor_bill_events
  for select using (organization_id = public.current_user_org_id());

create or replace function public.audit_contractor_bill_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  select full_name into v_actor_name from public.profiles where id = public.current_app_user_id();
  insert into public.contractor_bill_events (
    organization_id, contractor_bill_id, action, previous_status, new_status,
    actor_id, actor_name, comment
  ) values (
    new.organization_id, new.id,
    case when tg_op = 'INSERT' then 'created' else new.status end,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status, public.current_app_user_id(),
    coalesce(v_actor_name, 'Team member'),
    case when tg_op = 'UPDATE' and new.decision_comment is distinct from old.decision_comment
      then new.decision_comment else null end
  );
  return new;
end;
$$;
drop trigger if exists trg_audit_contractor_bill_change on public.contractor_bills;
create trigger trg_audit_contractor_bill_change
  after insert or update on public.contractor_bills
  for each row execute function public.audit_contractor_bill_change();

create or replace function public.transition_contractor_bill(
  p_bill_id uuid,
  p_action text,
  p_comment text default null
)
returns public.contractor_bills
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bill public.contractor_bills%rowtype;
  v_boq public.boq_items%rowtype;
  v_role text;
  v_baseline_rate numeric;
  v_prior_quantity numeric;
  v_expense_id uuid;
  v_new_status text;
begin
  select b.role into v_role
  from public.profiles b
  where b.id = public.current_app_user_id()
    and b.organization_id = public.current_user_org_id();

  select * into v_bill
  from public.contractor_bills
  where id = p_bill_id
    and organization_id = public.current_user_org_id()
  for update;
  if not found then raise exception 'Contractor bill not found.'; end if;

  if p_action = 'submit' and v_bill.status = 'draft' then
    if nullif(trim(v_bill.invoice_number), '') is null then
      raise exception 'An invoice number is required before submission.';
    end if;
    select * into v_boq
    from public.boq_items
    where id = v_bill.boq_item_id
      and project_id = v_bill.project_id
      and organization_id = v_bill.organization_id
    for update;
    if not found or v_boq.approved_at is null then
      raise exception 'The bill must reference an approved BOQ item in this project.';
    end if;
    v_baseline_rate := case
      when v_boq.material_rate is not null or v_boq.labour_rate is not null
        then coalesce(v_boq.material_rate, 0) + coalesce(v_boq.labour_rate, 0)
      else v_boq.rate
    end;
    if v_baseline_rate <= 0 or v_bill.billed_rate > v_baseline_rate * 1.10 then
      raise exception 'Billed rate exceeds the BOQ cost rate by more than the 10%% validation tolerance.';
    end if;
    select coalesce(sum(billed_quantity), 0) into v_prior_quantity
    from public.contractor_bills
    where boq_item_id = v_bill.boq_item_id
      and id <> v_bill.id
      and status in ('submitted', 'approved', 'paid');
    if v_prior_quantity + v_bill.billed_quantity > v_boq.quantity then
      raise exception 'Cumulative submitted and approved bills cannot exceed the approved BOQ quantity (%).',
        v_boq.quantity;
    end if;
    v_new_status := 'submitted';
  elsif p_action in ('approve', 'reject') and v_bill.status = 'submitted' then
    if v_role is null or v_role not in ('owner', 'admin', 'supervisor') then
      raise exception 'Only an owner, admin, or supervisor can review contractor bills.';
    end if;
    if p_action = 'reject' and nullif(trim(p_comment), '') is null then
      raise exception 'A reason is required when rejecting a contractor bill.';
    end if;
    if p_action = 'approve' then
      insert into public.expenses (
        organization_id, project_id, vendor_id, title, category, amount, vendor,
        expense_date, payment_status, notes
      ) values (
        v_bill.organization_id, v_bill.project_id, v_bill.vendor_id,
        'Contractor bill ' || v_bill.invoice_number, 'Labour', v_bill.amount,
        (select name from public.vendors where id = v_bill.vendor_id),
        v_bill.invoice_date, 'pending',
        'Approved contractor bill; bill id: ' || v_bill.id::text
      ) returning id into v_expense_id;
      v_new_status := 'approved';
    else
      v_new_status := 'rejected';
    end if;
  elsif p_action = 'mark_paid' and v_bill.status = 'approved' then
    if v_role is null or v_role not in ('owner', 'admin') then
      raise exception 'Only an owner or admin can mark a contractor bill as paid.';
    end if;
    if v_bill.expense_id is null then
      raise exception 'The approved contractor bill has no linked expense to mark as paid.';
    end if;
    update public.expenses
    set payment_status = 'paid'
    where id = v_bill.expense_id;
    v_new_status := 'paid';
  else
    raise exception 'Action % is not allowed for a bill in status %.', p_action, v_bill.status;
  end if;

  update public.contractor_bills
  set status = v_new_status,
      decision_comment = case when p_action in ('approve', 'reject') then nullif(trim(p_comment), '') else decision_comment end,
      expense_id = coalesce(v_expense_id, expense_id)
  where id = v_bill.id
  returning * into v_bill;
  return v_bill;
end;
$$;

revoke all on function public.transition_contractor_bill(uuid, text, text) from public;
grant execute on function public.transition_contractor_bill(uuid, text, text) to anon, authenticated;

create table if not exists public.material_wastage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete restrict,
  material_transaction_id uuid not null unique references public.material_transactions(id) on delete restrict,
  quantity numeric not null check (quantity > 0),
  reason text not null,
  wastage_date date not null default current_date,
  recorded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_material_wastage_project
  on public.material_wastage (organization_id, project_id, wastage_date desc);
alter table public.material_wastage enable row level security;
drop policy if exists "Tenant read material wastage" on public.material_wastage;
create policy "Tenant read material wastage" on public.material_wastage
  for select using (organization_id = public.current_user_org_id());

create or replace function public.record_material_wastage(
  p_material_id uuid,
  p_quantity numeric,
  p_reason text,
  p_wastage_date date default current_date
)
returns public.material_wastage
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_material public.materials%rowtype;
  v_available numeric;
  v_transaction_id uuid;
  v_wastage public.material_wastage%rowtype;
  v_role text;
begin
  select role into v_role from public.profiles
  where id = public.current_app_user_id() and organization_id = public.current_user_org_id();
  if v_role is null or v_role not in ('owner', 'admin', 'supervisor') then
    raise exception 'Only an owner, admin, or supervisor can record material wastage.';
  end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Wastage quantity must be greater than zero.'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'A reason is required to record material wastage.'; end if;

  select * into v_material from public.materials
  where id = p_material_id and organization_id = public.current_user_org_id()
  for update;
  if not found then raise exception 'Material not found in your organization.'; end if;

  select coalesce(sum(case when transaction_type = 'in' then quantity else -quantity end), 0)
    into v_available
  from public.material_transactions
  where material_id = v_material.id;
  if p_quantity > v_available then
    raise exception 'Only % % is available; wastage cannot exceed stock on hand.',
      v_available, coalesce(v_material.unit, 'units');
  end if;

  insert into public.material_transactions (
    organization_id, material_id, project_id, room_id, transaction_type,
    quantity, transaction_date, notes
  ) values (
    v_material.organization_id, v_material.id, v_material.project_id,
    v_material.room_id, 'out', p_quantity, coalesce(p_wastage_date, current_date),
    'Wastage: ' || trim(p_reason)
  ) returning id into v_transaction_id;

  insert into public.material_wastage (
    organization_id, project_id, material_id, material_transaction_id,
    quantity, reason, wastage_date, recorded_by
  ) values (
    v_material.organization_id, v_material.project_id, v_material.id,
    v_transaction_id, p_quantity, trim(p_reason), coalesce(p_wastage_date, current_date), public.current_app_user_id()
  ) returning * into v_wastage;
  return v_wastage;
end;
$$;
revoke all on function public.record_material_wastage(uuid, numeric, text, date) from public;
grant execute on function public.record_material_wastage(uuid, numeric, text, date) to anon, authenticated;

create table if not exists public.client_portal_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null unique references public.projects(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_client_portal_links_token
  on public.client_portal_links (token_hash) where revoked_at is null;
alter table public.client_portal_links enable row level security;
drop policy if exists "Tenant read client portal links" on public.client_portal_links;
create policy "Tenant read client portal links" on public.client_portal_links
  for select using (organization_id = public.current_user_org_id());

create table if not exists public.client_portal_media (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  storage_path text not null unique,
  caption text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_client_portal_media_project
  on public.client_portal_media (organization_id, project_id, created_at desc);
alter table public.client_portal_media enable row level security;
drop policy if exists "Tenant read client portal media" on public.client_portal_media;
create policy "Tenant read client portal media" on public.client_portal_media
  for select using (organization_id = public.current_user_org_id());
drop policy if exists "Tenant add client portal media" on public.client_portal_media;
create policy "Tenant add client portal media" on public.client_portal_media
  for insert with check (
    organization_id = public.current_user_org_id()
    and exists (
      select 1 from public.profiles profile
      where profile.id = public.current_app_user_id()
        and profile.organization_id = client_portal_media.organization_id
        and profile.role in ('owner', 'admin', 'supervisor')
    )
    and exists (
      select 1 from public.projects p
      where p.id = client_portal_media.project_id
        and p.organization_id = client_portal_media.organization_id
    )
    and storage_path like client_portal_media.organization_id::text || '/' ||
      client_portal_media.project_id::text || '/%'
  );
drop policy if exists "Tenant delete client portal media" on public.client_portal_media;
create policy "Tenant delete client portal media" on public.client_portal_media
  for delete using (
    organization_id = public.current_user_org_id()
    and exists (
      select 1 from public.profiles profile
      where profile.id = public.current_app_user_id()
        and profile.organization_id = client_portal_media.organization_id
        and profile.role in ('owner', 'admin', 'supervisor')
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-portal-media', 'client-portal-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Tenant upload client portal media" on storage.objects;
create policy "Tenant upload client portal media" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'client-portal-media'
    and (storage.foldername(name))[1] = public.current_user_org_id()::text
    and (storage.foldername(name))[2] is not null
    and exists (
      select 1 from public.projects project
      join public.profiles profile on profile.organization_id = project.organization_id
      where project.id::text = (storage.foldername(name))[2]
        and project.organization_id = public.current_user_org_id()
        and profile.id = public.current_app_user_id()
        and profile.role in ('owner', 'admin', 'supervisor')
    )
  );
drop policy if exists "Tenant delete client portal media objects" on storage.objects;
create policy "Tenant delete client portal media objects" on storage.objects
  for delete to anon, authenticated
  using (
    bucket_id = 'client-portal-media'
    and (storage.foldername(name))[1] = public.current_user_org_id()::text
    and exists (
      select 1 from public.profiles profile
      where profile.id = public.current_app_user_id()
        and profile.organization_id = public.current_user_org_id()
        and profile.role in ('owner', 'admin', 'supervisor')
    )
  );

create or replace function public.create_client_portal_link(
  p_project_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_project public.projects%rowtype;
  v_role text;
begin
  select role into v_role from public.profiles
  where id = public.current_app_user_id() and organization_id = public.current_user_org_id();
  if v_role is null or v_role not in ('owner', 'admin') then
    raise exception 'Only an owner or admin can create or rotate client portal access.';
  end if;
  if p_token_hash is null or length(p_token_hash) <> 64 then raise exception 'A valid secure portal token is required.'; end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '366 days' then
    raise exception 'Portal expiry must be in the future and within one year.';
  end if;
  select * into v_project from public.projects
  where id = p_project_id and organization_id = public.current_user_org_id();
  if not found then raise exception 'Project not found in your organization.'; end if;
  insert into public.client_portal_links (
    organization_id, project_id, token_hash, expires_at, revoked_at, created_by
  ) values (
    v_project.organization_id, v_project.id, p_token_hash, p_expires_at, null, public.current_app_user_id()
  )
  on conflict (project_id) do update set
    token_hash = excluded.token_hash,
    expires_at = excluded.expires_at,
    revoked_at = null,
    created_by = excluded.created_by,
    created_at = now();
end;
$$;

create or replace function public.revoke_client_portal_link(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
begin
  select role into v_role from public.profiles
  where id = public.current_app_user_id() and organization_id = public.current_user_org_id();
  if v_role is null or v_role not in ('owner', 'admin') then
    raise exception 'Only an owner or admin can revoke client portal access.';
  end if;
  update public.client_portal_links set revoked_at = now()
  where project_id = p_project_id and organization_id = public.current_user_org_id();
end;
$$;

create or replace function public.get_shared_client_portal(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_link public.client_portal_links%rowtype;
  v_result jsonb;
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Invalid client portal link.'; end if;
  select * into v_link from public.client_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and revoked_at is null and expires_at > now();
  if not found then raise exception 'This client portal link is invalid, expired, or revoked.'; end if;

  select jsonb_build_object(
    'project', jsonb_build_object(
      'name', p.name,
      'location', p.location,
      'project_type', p.project_type,
      'status', p.status,
      'start_date', p.start_date,
      'deadline', p.deadline,
      'contract_value', p.contract_value,
      'progress', coalesce((
        select round(avg(m.progress))
        from public.milestones m
        where m.project_id = p.id and m.organization_id = p.organization_id
      ), p.progress)
    ),
    'expires_at', v_link.expires_at,
    'milestones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', m.title, 'due_date', m.due_date,
        'status', m.status, 'progress', m.progress
      ) order by m.sort_order, m.due_date)
      from public.milestones m where m.project_id = p.id
        and m.organization_id = p.organization_id
    ), '[]'::jsonb),
    'updates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'update_date', d.update_date,
        'work_completed', d.work_completed,
        'next_day_tasks', d.next_day_tasks,
        'progress', d.progress
      ) order by d.update_date desc, d.created_at desc)
      from (
        select * from public.daily_updates
        where project_id = p.id and organization_id = p.organization_id
        order by update_date desc, created_at desc limit 20
      ) d
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', cp.title, 'amount', cp.amount,
        'paid_amount', cp.paid_amount, 'due_date', cp.due_date,
        'status', case
          when cp.amount > 0 and cp.paid_amount >= cp.amount then 'paid'
          when cp.due_date < current_date and cp.paid_amount < cp.amount then 'overdue'
          else cp.status
        end
      ) order by cp.due_date)
      from public.client_payments cp
      where cp.project_id = p.id and cp.organization_id = p.organization_id
    ), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(jsonb_build_object(
        'storage_path', cm.storage_path, 'caption', cm.caption, 'created_at', cm.created_at
      ) order by cm.created_at desc)
      from public.client_portal_media cm
      where cm.project_id = p.id and cm.organization_id = p.organization_id
    ), '[]'::jsonb)
  ) into v_result
  from public.projects p
  where p.id = v_link.project_id and p.organization_id = v_link.organization_id;
  if v_result is null then raise exception 'The client project is no longer available.'; end if;
  return v_result;
end;
$$;

revoke all on function public.create_client_portal_link(uuid, text, timestamptz) from public;
revoke all on function public.revoke_client_portal_link(uuid) from public;
revoke all on function public.get_shared_client_portal(text) from public;
grant execute on function public.create_client_portal_link(uuid, text, timestamptz) to anon, authenticated;
grant execute on function public.revoke_client_portal_link(uuid) to anon, authenticated;
grant execute on function public.get_shared_client_portal(text) to anon, authenticated;
-- <<< END MIGRATION: 20261004_site_finance_portal.sql

-- >>> BEGIN MIGRATION: 20261129_license_auth_system.sql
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
-- <<< END MIGRATION: 20261129_license_auth_system.sql

-- >>> BEGIN MIGRATION: 20261225_erp_crm_upgrade.sql
-- ==============================================================================
-- INTERIOR ERP + CRM UPGRADE MIGRATION (2026-12-25)
-- Non-destructive additive schema & RPC enhancements:
-- 1. Material pricing (estimated_unit_price, actual_unit_price, supplier,
--    quantity_required, quantity_received, delivery_status) & historical tx prices
-- 2. Calendar task scheduling (tasks.scheduled_date)
-- 3. Centralized Core Operations approvals (5 entity types + license-session RPCs)
-- 4. License-session compatibility on contractor_bills & material_wastage RPCs
-- Note: Preserves all existing purchases, contractor_bills, material_wastage,
--       expenses, client_payments, and approval_requests historical data.
-- ==============================================================================

-- 1. PROJECT-CENTRIC MATERIAL PRICING & PROCUREMENT TRACKING
alter table if exists public.materials
  add column if not exists quantity_required numeric not null default 0 check (quantity_required >= 0),
  add column if not exists quantity_received numeric not null default 0 check (quantity_received >= 0),
  add column if not exists estimated_unit_price numeric not null default 0 check (estimated_unit_price >= 0),
  add column if not exists actual_unit_price numeric check (actual_unit_price is null or actual_unit_price >= 0),
  add column if not exists supplier text,
  add column if not exists delivery_status text default 'pending'
    check (delivery_status in ('required', 'ordered', 'partially_received', 'received', 'pending')),
  add column if not exists approval_status text
    check (approval_status is null or approval_status in ('pending', 'approved', 'rejected'));

-- Backfill quantity_required safely from quantity_ordered when currently zero
update public.materials
set quantity_required = quantity_ordered
where coalesce(quantity_required, 0) = 0
  and coalesce(quantity_ordered, 0) > 0;

-- Historical unit price snapshot on material_transactions
alter table if exists public.material_transactions
  add column if not exists unit_price numeric check (unit_price is null or unit_price >= 0),
  add column if not exists total_cost numeric check (total_cost is null or total_cost >= 0);

-- Upgrade atomic stock transaction RPC to store historical price snapshot & use license-aware caller check
drop function if exists public.record_material_transaction_atomic(uuid, uuid, uuid, text, numeric, date, text);

create or replace function public.record_material_transaction_atomic(
  p_material_id uuid,
  p_project_id uuid,
  p_room_id uuid,
  p_transaction_type text,
  p_quantity numeric,
  p_transaction_date date default current_date,
  p_notes text default null,
  p_unit_price numeric default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_mat_org_id uuid;
  v_mat_est_price numeric := 0;
  v_mat_act_price numeric;
  v_effective_price numeric := 0;
  v_total_in numeric := 0;
  v_total_out numeric := 0;
  v_available numeric := 0;
  v_tx_id uuid;
  v_new_available numeric := 0;
begin
  v_org_id := public.current_user_org_id();
  if v_org_id is null then
    raise exception 'Unauthorized: No active organization found.';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero.';
  end if;

  if p_transaction_type not in ('in', 'out') then
    raise exception 'Invalid transaction type: must be in or out.';
  end if;

  if p_unit_price is not null and p_unit_price < 0 then
    raise exception 'Unit price cannot be negative.';
  end if;

  select organization_id, coalesce(estimated_unit_price, 0), actual_unit_price
  into v_mat_org_id, v_mat_est_price, v_mat_act_price
  from public.materials
  where id = p_material_id and project_id = p_project_id
  for update;

  if v_mat_org_id is null or v_mat_org_id <> v_org_id then
    raise exception 'Material not found or does not belong to your organization.';
  end if;

  select
    coalesce(sum(case when transaction_type = 'in' then quantity else 0 end), 0),
    coalesce(sum(case when transaction_type = 'out' then quantity else 0 end), 0)
  into v_total_in, v_total_out
  from public.material_transactions
  where material_id = p_material_id and organization_id = v_org_id;

  v_available := v_total_in - v_total_out;

  if p_transaction_type = 'out' and p_quantity > v_available then
    raise exception 'Only % available. Cannot stock out %.', v_available, p_quantity;
  end if;

  v_effective_price := coalesce(p_unit_price, v_mat_act_price, v_mat_est_price, 0);

  insert into public.material_transactions (
    organization_id,
    material_id,
    project_id,
    room_id,
    transaction_type,
    quantity,
    transaction_date,
    notes,
    unit_price,
    total_cost
  ) values (
    v_org_id,
    p_material_id,
    p_project_id,
    p_room_id,
    p_transaction_type,
    p_quantity,
    coalesce(p_transaction_date, current_date),
    p_notes,
    v_effective_price,
    round(v_effective_price * p_quantity, 2)
  ) returning id into v_tx_id;

  -- Track received quantity cumulatively on stock IN
  if p_transaction_type = 'in' then
    v_new_available := v_available + p_quantity;
    update public.materials
    set
      quantity_received = greatest(coalesce(quantity_received, 0), v_total_in + p_quantity),
      actual_unit_price = coalesce(p_unit_price, actual_unit_price)
    where id = p_material_id and organization_id = v_org_id;
  else
    v_new_available := v_available - p_quantity;
  end if;

  return json_build_object(
    'transaction_id', v_tx_id,
    'previous_available', v_available,
    'new_available', v_new_available,
    'unit_price', v_effective_price,
    'total_cost', round(v_effective_price * p_quantity, 2)
  );
end;
$$;

grant execute on function public.record_material_transaction_atomic(uuid, uuid, uuid, text, numeric, date, text, numeric) to anon, authenticated;

-- 2. CALENDAR-BASED TASK CREATION SUPPORT
alter table if exists public.tasks
  add column if not exists scheduled_date date;

update public.tasks
set scheduled_date = due_date
where scheduled_date is null and due_date is not null;

create index if not exists idx_tasks_scheduled_date
  on public.tasks(organization_id, scheduled_date);

-- 3. CENTRALIZED CORE OPERATIONS APPROVAL WORKFLOW
alter table if exists public.expenses
  add column if not exists approval_status text
    check (approval_status is null or approval_status in ('pending', 'approved', 'rejected'));

alter table if exists public.approval_requests
  add column if not exists project_id uuid references public.projects(id) on delete set null;

do $$
declare
  v_con_name text;
begin
  for v_con_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'approval_requests'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%entity_type%'
  loop
    execute format('alter table public.approval_requests drop constraint if exists %I', v_con_name);
  end loop;
end $$;

alter table if exists public.approval_requests
  add constraint approval_requests_entity_type_check
  check (entity_type in (
    'material_request',
    'expense',
    'purchase_request',
    'purchase_order',
    'quotation',
    'payment_request',
    'other'
  ));

create index if not exists idx_approvals_project
  on public.approval_requests(project_id);

-- Update trigger integrity validator for all 5+ entity types & license-session callers
create or replace function public.check_approval_request_org_integrity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_requester_org uuid;
  v_assigned_org uuid;
  v_reviewed_org uuid;
  v_entity_org uuid;
  v_caller_role text;
  v_caller_id uuid;
begin
  v_caller_id := public.current_app_user_id();

  if TG_OP = 'UPDATE' then
    if new.organization_id <> old.organization_id then
      raise exception 'Cross-tenant violation: Cannot change organization of an approval request.';
    end if;

    if old.status in ('approved', 'rejected', 'cancelled') and (
      new.entity_id <> old.entity_id or
      new.entity_type <> old.entity_type or
      new.amount is distinct from old.amount or
      new.requested_by <> old.requested_by
    ) then
      raise exception 'Invalid operation: Cannot modify entity, requester, or amount on an approval request that is already %.', old.status;
    end if;
  end if;

  -- Requester validation (app profile or license profile)
  select organization_id into v_requester_org from public.profiles where id = new.requested_by;
  if not found or v_requester_org is null then
    raise exception 'Requester not found: Profile % does not exist.', new.requested_by;
  end if;
  if v_requester_org <> new.organization_id then
    raise exception 'Cross-tenant violation: Requester does not belong to your organization.';
  end if;

  if new.assigned_to is not null then
    select organization_id into v_assigned_org from public.profiles where id = new.assigned_to;
    if not found or v_assigned_org is null then
      raise exception 'Assignee not found: Profile % does not exist.', new.assigned_to;
    end if;
    if v_assigned_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Assigned reviewer does not belong to your organization.';
    end if;
  end if;

  if new.reviewed_by is not null then
    select organization_id into v_reviewed_org from public.profiles where id = new.reviewed_by;
    if not found or v_reviewed_org is null then
      raise exception 'Reviewer not found: Profile % does not exist.', new.reviewed_by;
    end if;
    if v_reviewed_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Reviewer does not belong to your organization.';
    end if;
  end if;

  -- Validate project_id if supplied
  if new.project_id is not null then
    select organization_id into v_entity_org from public.projects where id = new.project_id;
    if not found or v_entity_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Referenced project does not belong to your organization.';
    end if;
  end if;

  -- Entity existence and org isolation checks by category
  if new.entity_type = 'expense' then
    select organization_id into v_entity_org from public.expenses where id = new.entity_id;
    if not found or v_entity_org <> new.organization_id then
      raise exception 'Referenced expense % not found in your organization.', new.entity_id;
    end if;

  elsif new.entity_type in ('purchase_order', 'purchase_request') then
    select organization_id into v_entity_org from public.purchases where id = new.entity_id;
    if not found then
      -- Fallback check against materials if a standalone purchase request isn't backed by a PO row
      select organization_id into v_entity_org from public.materials where id = new.entity_id;
    end if;
    if v_entity_org is not null and v_entity_org <> new.organization_id then
      raise exception 'Cross-tenant violation: Referenced purchase request does not belong to your organization.';
    end if;

  elsif new.entity_type = 'material_request' then
    select organization_id into v_entity_org from public.materials where id = new.entity_id;
    if not found or v_entity_org <> new.organization_id then
      raise exception 'Referenced material % not found in your organization.', new.entity_id;
    end if;

  elsif new.entity_type = 'quotation' then
    select organization_id into v_entity_org from public.quotations where id = new.entity_id;
    if not found or v_entity_org <> new.organization_id then
      raise exception 'Referenced quotation % not found in your organization.', new.entity_id;
    end if;

  elsif new.entity_type = 'payment_request' then
    select organization_id into v_entity_org from public.expenses where id = new.entity_id;
    if not found then
      select organization_id into v_entity_org from public.client_payments where id = new.entity_id;
    end if;
    if not found then
      select organization_id into v_entity_org from public.contractor_bills where id = new.entity_id;
    end if;
    if not found or v_entity_org <> new.organization_id then
      raise exception 'Referenced payment request record % not found in your organization.', new.entity_id;
    end if;

  elsif new.entity_type <> 'other' then
    raise exception 'Unsupported approval entity type: %.', new.entity_type;
  end if;

  -- Review authorization enforcement
  if TG_OP = 'UPDATE' and (new.status in ('approved', 'rejected') and old.status = 'pending') then
    select role into v_caller_role from public.profiles where id = v_caller_id and organization_id = new.organization_id;
    if v_caller_role is null then
      select role into v_caller_role from public.company_licenses
      where id = v_caller_id and organization_id = new.organization_id and status = 'active';
    end if;
    if v_caller_role is null or (v_caller_role not in ('owner', 'admin') and old.assigned_to is distinct from v_caller_id) then
      raise exception 'Unauthorized: Only studio owners, admins, or designated reviewers can approve or reject requests.';
    end if;

    if new.reviewed_by is null then
      new.reviewed_by := v_caller_id;
    end if;
    if new.reviewed_at is null then
      new.reviewed_at := now();
    end if;
  end if;

  return new;
end;
$$;

-- Upgrade review_approval_request RPC to support custom license sessions & safe state sync
create or replace function public.review_approval_request(
  p_request_id uuid,
  p_decision text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid;
  v_caller_id uuid;
  v_caller_role text;
  v_req public.approval_requests%rowtype;
begin
  v_caller_id := public.current_app_user_id();
  if v_caller_id is null then
    raise exception 'Unauthorized: Authentication required.';
  end if;

  v_org_id := public.current_user_org_id();
  if v_org_id is null then
    raise exception 'Unauthorized: No active organization found.';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Validation error: Decision must be either "approved" or "rejected".';
  end if;

  select * into v_req from public.approval_requests
  where id = p_request_id and organization_id = v_org_id
  for update;

  if v_req.id is null then
    raise exception 'Not found: Approval request does not exist in your organization.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Invalid operation: Approval request is already %.', v_req.status;
  end if;

  select role into v_caller_role from public.profiles where id = v_caller_id and organization_id = v_org_id;
  if v_caller_role is null then
    select role into v_caller_role from public.company_licenses
    where id = v_caller_id and organization_id = v_org_id and status = 'active';
  end if;

  if v_caller_role is null or (v_caller_role not in ('owner', 'admin') and v_req.assigned_to is distinct from v_caller_id) then
    raise exception 'Unauthorized: Only studio owners, admins, or designated reviewers can decide on approvals.';
  end if;

  update public.approval_requests
  set
    status = p_decision,
    reviewed_at = now(),
    reviewed_by = v_caller_id,
    review_notes = p_notes,
    updated_at = now()
  where id = p_request_id and organization_id = v_org_id;

  -- Synchronize linked operational entity approval metadata without generating duplicate financial records
  if v_req.entity_type = 'expense' then
    update public.expenses
    set approval_status = p_decision
    where id = v_req.entity_id and organization_id = v_org_id;

  elsif v_req.entity_type = 'material_request' then
    update public.materials
    set approval_status = p_decision
    where id = v_req.entity_id and organization_id = v_org_id;

  elsif v_req.entity_type in ('purchase_order', 'purchase_request') then
    if p_decision = 'approved' then
      update public.purchases
      set status = case when status = 'draft' then 'ordered' else status end
      where id = v_req.entity_id and organization_id = v_org_id;
    elsif p_decision = 'rejected' then
      update public.purchases
      set status = case when status = 'draft' then 'cancelled' else status end
      where id = v_req.entity_id and organization_id = v_org_id;
    end if;

  elsif v_req.entity_type = 'quotation' then
    update public.quotations
    set
      status = case
        when p_decision = 'approved' and status in ('draft', 'sent') then 'approved'
        when p_decision = 'rejected' then 'rejected'
        else status
      end,
      decision_at = now(),
      decision_comment = coalesce(nullif(trim(p_notes), ''), decision_comment)
    where id = v_req.entity_id and organization_id = v_org_id;

  elsif v_req.entity_type = 'payment_request' then
    update public.expenses
    set approval_status = p_decision
    where id = v_req.entity_id and organization_id = v_org_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'id', p_request_id,
    'entity_type', v_req.entity_type,
    'entity_id', v_req.entity_id,
    'status', p_decision,
    'reviewed_by', v_caller_id,
    'reviewed_at', now()
  );
end;
$$;

grant execute on function public.review_approval_request(uuid, text, text) to anon, authenticated;

-- 4. MAKE CONTRACTOR BILLS & MATERIAL WASTAGE RPCS COMPATIBLE WITH LICENSE SESSIONS
create or replace function public.transition_contractor_bill(
  p_bill_id uuid,
  p_action text,
  p_comment text default null
)
returns public.contractor_bills
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bill public.contractor_bills%rowtype;
  v_boq public.boq_items%rowtype;
  v_role text;
  v_caller_id uuid := public.current_app_user_id();
  v_baseline_rate numeric;
  v_prior_quantity numeric;
  v_expense_id uuid;
  v_new_status text;
begin
  select b.role into v_role
  from public.profiles b
  where b.id = v_caller_id
    and b.organization_id = public.current_user_org_id();

  if v_role is null then
    select l.role into v_role
    from public.company_licenses l
    where l.id = v_caller_id
      and l.organization_id = public.current_user_org_id()
      and l.status = 'active';
  end if;

  select * into v_bill
  from public.contractor_bills
  where id = p_bill_id
    and organization_id = public.current_user_org_id()
  for update;
  if not found then raise exception 'Contractor bill not found.'; end if;

  if p_action = 'submit' and v_bill.status = 'draft' then
    if nullif(trim(v_bill.invoice_number), '') is null then
      raise exception 'An invoice number is required before submission.';
    end if;
    select * into v_boq
    from public.boq_items
    where id = v_bill.boq_item_id
      and project_id = v_bill.project_id
      and organization_id = v_bill.organization_id
    for update;
    if not found or v_boq.approved_at is null then
      raise exception 'The bill must reference an approved BOQ item in this project.';
    end if;
    v_baseline_rate := case
      when v_boq.material_rate is not null or v_boq.labour_rate is not null
        then coalesce(v_boq.material_rate, 0) + coalesce(v_boq.labour_rate, 0)
      else v_boq.rate
    end;
    if v_baseline_rate <= 0 or v_bill.billed_rate > v_baseline_rate * 1.10 then
      raise exception 'Billed rate exceeds the BOQ cost rate by more than the 10%% validation tolerance.';
    end if;
    select coalesce(sum(billed_quantity), 0) into v_prior_quantity
    from public.contractor_bills
    where boq_item_id = v_bill.boq_item_id
      and id <> v_bill.id
      and status in ('submitted', 'approved', 'paid');
    if v_prior_quantity + v_bill.billed_quantity > v_boq.quantity then
      raise exception 'Cumulative submitted and approved bills cannot exceed the approved BOQ quantity (%).',
        v_boq.quantity;
    end if;
    v_new_status := 'submitted';
  elsif p_action in ('approve', 'reject') and v_bill.status = 'submitted' then
    if v_role is null or v_role not in ('owner', 'admin', 'supervisor') then
      raise exception 'Only an owner, admin, or supervisor can review contractor bills.';
    end if;
    if p_action = 'reject' and nullif(trim(p_comment), '') is null then
      raise exception 'A reason is required when rejecting a contractor bill.';
    end if;
    if p_action = 'approve' then
      insert into public.expenses (
        organization_id, project_id, vendor_id, title, category, amount, vendor,
        expense_date, payment_status, notes, approval_status
      ) values (
        v_bill.organization_id, v_bill.project_id, v_bill.vendor_id,
        'Contractor bill ' || v_bill.invoice_number, 'Labour', v_bill.amount,
        (select name from public.vendors where id = v_bill.vendor_id),
        v_bill.invoice_date, 'pending',
        'Approved contractor bill; bill id: ' || v_bill.id::text,
        'approved'
      ) returning id into v_expense_id;
      v_new_status := 'approved';
    else
      v_new_status := 'rejected';
    end if;
  elsif p_action = 'mark_paid' and v_bill.status = 'approved' then
    if v_role is null or v_role not in ('owner', 'admin') then
      raise exception 'Only an owner or admin can mark a contractor bill as paid.';
    end if;
    if v_bill.expense_id is null then
      raise exception 'The approved contractor bill has no linked expense to mark as paid.';
    end if;
    update public.expenses
    set payment_status = 'paid'
    where id = v_bill.expense_id;
    v_new_status := 'paid';
  else
    raise exception 'Action % is not allowed for a bill in status %.', p_action, v_bill.status;
  end if;

  update public.contractor_bills
  set
    status = v_new_status,
    expense_id = coalesce(v_expense_id, expense_id),
    submitted_at = case when v_new_status = 'submitted' then now() else submitted_at end,
    approved_at = case when v_new_status = 'approved' then now() else approved_at end,
    approved_by = case when v_new_status = 'approved' then v_caller_id else approved_by end,
    paid_at = case when v_new_status = 'paid' then now() else paid_at end,
    review_comment = coalesce(nullif(trim(p_comment), ''), review_comment)
  where id = v_bill.id
  returning * into v_bill;

  return v_bill;
end;
$$;

grant execute on function public.transition_contractor_bill(uuid, text, text) to anon, authenticated;

create or replace function public.record_material_wastage(
  p_material_id uuid,
  p_quantity numeric,
  p_reason text,
  p_wastage_date date default current_date
)
returns public.material_wastage
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_material public.materials%rowtype;
  v_available numeric;
  v_transaction_id uuid;
  v_wastage public.material_wastage%rowtype;
  v_role text;
  v_caller_id uuid := public.current_app_user_id();
  v_unit_price numeric;
begin
  select role into v_role from public.profiles
  where id = v_caller_id and organization_id = public.current_user_org_id();

  if v_role is null then
    select role into v_role from public.company_licenses
    where id = v_caller_id and organization_id = public.current_user_org_id() and status = 'active';
  end if;

  if v_role is null or v_role not in ('owner', 'admin', 'supervisor') then
    raise exception 'Only an owner, admin, or supervisor can record material wastage.';
  end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Wastage quantity must be greater than zero.'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'A reason is required to record material wastage.'; end if;

  select * into v_material from public.materials
  where id = p_material_id and organization_id = public.current_user_org_id()
  for update;
  if not found then raise exception 'Material not found in your organization.'; end if;

  select coalesce(sum(case when transaction_type = 'in' then quantity else -quantity end), 0)
    into v_available
  from public.material_transactions
  where material_id = v_material.id;
  if p_quantity > v_available then
    raise exception 'Only % % is available; wastage cannot exceed stock on hand.',
      v_available, coalesce(v_material.unit, 'units');
  end if;

  v_unit_price := coalesce(v_material.actual_unit_price, v_material.estimated_unit_price, 0);

  insert into public.material_transactions (
    organization_id, material_id, project_id, room_id, transaction_type,
    quantity, transaction_date, notes, unit_price, total_cost
  ) values (
    v_material.organization_id, v_material.id, v_material.project_id,
    v_material.room_id, 'out', p_quantity, coalesce(p_wastage_date, current_date),
    'Wastage: ' || trim(p_reason), v_unit_price, round(v_unit_price * p_quantity, 2)
  ) returning id into v_transaction_id;

  insert into public.material_wastage (
    organization_id, project_id, material_id, material_transaction_id,
    quantity, reason, wastage_date, recorded_by
  ) values (
    v_material.organization_id, v_material.project_id, v_material.id,
    v_transaction_id, p_quantity, trim(p_reason), coalesce(p_wastage_date, current_date), v_caller_id
  ) returning * into v_wastage;
  return v_wastage;
end;
$$;

grant execute on function public.record_material_wastage(uuid, numeric, text, date) to anon, authenticated;

NOTIFY pgrst, 'reload schema';
-- <<< END MIGRATION: 20261225_erp_crm_upgrade.sql

-- Refresh PostgREST schema cache automatically
NOTIFY pgrst, 'reload schema';
