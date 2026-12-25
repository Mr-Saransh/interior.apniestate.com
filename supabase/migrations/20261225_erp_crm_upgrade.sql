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
