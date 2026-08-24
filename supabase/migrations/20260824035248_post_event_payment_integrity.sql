-- Post-event financial integrity hardening.
--
-- Production already contained event_payment_groups and
-- event_payment_group_members after the CANACO event, but that DDL was not
-- present in Supabase migration history or GitHub. This migration is
-- intentionally idempotent: it captures the live shape, adds invariants, and
-- provides one atomic service-role RPC for check-in payments.

create table if not exists public.event_payment_groups (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  label text not null,
  total_amount_mxn numeric(10,2) not null check (total_amount_mxn >= 0),
  amount_paid_mxn numeric(10,2) not null default 0 check (amount_paid_mxn >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'partial', 'paid', 'cancelled', 'refunded')),
  currency text not null default 'MXN',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.event_payment_group_members (
  id uuid primary key default gen_random_uuid(),
  payment_group_id uuid not null references public.event_payment_groups(id) on delete cascade,
  confirmation_id uuid not null references public.event_confirmations(id) on delete cascade,
  agreed_amount_mxn numeric(10,2) not null check (agreed_amount_mxn > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_payment_group_members_group_confirmation_unique
    unique (payment_group_id, confirmation_id)
);

alter table public.event_payments
  add column if not exists payment_group_id uuid
    references public.event_payment_groups(id) on delete set null;

create index if not exists event_payment_groups_event_status_idx
  on public.event_payment_groups(event_id, status, created_at desc);
create index if not exists event_payment_group_members_confirmation_idx
  on public.event_payment_group_members(confirmation_id);
create index if not exists event_payments_payment_group_idx
  on public.event_payments(payment_group_id)
  where payment_group_id is not null;
create unique index if not exists event_payments_group_idempotency_unique
  on public.event_payments(payment_group_id, idempotency_key)
  where payment_group_id is not null and idempotency_key is not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.event_payment_groups'::regclass
      and conname = 'event_payment_groups_paid_not_over_total'
  ) then
    alter table public.event_payment_groups
      add constraint event_payment_groups_paid_not_over_total
      check (amount_paid_mxn <= total_amount_mxn) not valid;
  end if;
end
$$;

alter table public.event_payment_groups
  validate constraint event_payment_groups_paid_not_over_total;

alter table public.event_payment_groups enable row level security;
alter table public.event_payment_group_members enable row level security;

revoke all on table public.event_payment_groups from anon, authenticated;
revoke all on table public.event_payment_group_members from anon, authenticated;
grant all on table public.event_payment_groups to service_role;
grant all on table public.event_payment_group_members to service_role;

drop policy if exists event_payment_groups_service_all on public.event_payment_groups;
create policy event_payment_groups_service_all
  on public.event_payment_groups
  for all to service_role using (true) with check (true);

drop policy if exists event_payment_group_members_service_all
  on public.event_payment_group_members;
create policy event_payment_group_members_service_all
  on public.event_payment_group_members
  for all to service_role using (true) with check (true);

create or replace function public.validate_event_payment_group_member()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_group_event_id uuid;
  v_confirmation_event_id uuid;
begin
  select event_id
    into v_group_event_id
  from public.event_payment_groups
  where id = new.payment_group_id;

  select event_id
    into v_confirmation_event_id
  from public.event_confirmations
  where id = new.confirmation_id;

  if v_group_event_id is null or v_confirmation_event_id is null then
    raise exception 'payment group or confirmation does not exist';
  end if;
  if v_group_event_id <> v_confirmation_event_id then
    raise exception 'payment group and confirmation must belong to the same event';
  end if;
  return new;
end;
$$;

drop trigger if exists event_payment_group_member_same_event
  on public.event_payment_group_members;
create trigger event_payment_group_member_same_event
before insert or update of payment_group_id, confirmation_id
on public.event_payment_group_members
for each row execute function public.validate_event_payment_group_member();

revoke all on function public.validate_event_payment_group_member()
  from public, anon, authenticated;

create or replace function public.register_event_checkin_payment(
  p_event_id uuid,
  p_confirmation_id uuid,
  p_amount_mxn numeric,
  p_actor_email text,
  p_idempotency_key text,
  p_notes text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_confirmation_status text;
  v_event_price numeric(10,2);
  v_group_id uuid;
  v_group_count integer;
  v_promo_order_id uuid;
  v_promo_count integer;
  v_total numeric(10,2);
  v_paid numeric(10,2);
  v_balance numeric(10,2);
  v_next_status text;
  v_payment_id uuid;
  v_existing_payment_id uuid;
  v_scope text;
  v_scope_id uuid;
begin
  if p_amount_mxn is null or p_amount_mxn <= 0 or p_amount_mxn > 1000000 then
    raise exception 'payment amount must be greater than zero and within the allowed limit';
  end if;
  if p_actor_email is null or btrim(p_actor_email) = '' then
    raise exception 'actor email is required';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 16 then
    raise exception 'idempotency key is required';
  end if;

  select c.payment_status, e.price_mxn
    into v_confirmation_status, v_event_price
  from public.event_confirmations c
  join public.events e on e.id = c.event_id
  where c.id = p_confirmation_id
    and c.event_id = p_event_id
  for update of c;

  if not found then
    raise exception 'confirmation does not belong to the event';
  end if;
  if v_confirmation_status in ('revoked', 'not_required') then
    raise exception 'confirmation does not accept a payment in its current state';
  end if;

  select count(*), (array_agg(g.id order by g.id))[1]
    into v_group_count, v_group_id
  from public.event_payment_group_members m
  join public.event_payment_groups g on g.id = m.payment_group_id
  where m.confirmation_id = p_confirmation_id
    and g.event_id = p_event_id
    and g.status not in ('cancelled', 'refunded');

  select count(*), (array_agg(o.id order by o.id))[1]
    into v_promo_count, v_promo_order_id
  from public.event_promo_order_participants pp
  join public.event_promo_orders o on o.id = pp.promo_order_id
  where pp.confirmation_id = p_confirmation_id
    and o.event_id = p_event_id
    and o.status not in ('cancelled', 'refunded', 'failed');

  if v_group_count > 1 or v_promo_count > 1 or (v_group_count > 0 and v_promo_count > 0) then
    raise exception 'confirmation has an ambiguous shared payment scope';
  end if;

  select id
    into v_existing_payment_id
  from public.event_payments
  where confirmation_id = p_confirmation_id
    and method = 'cash'
    and idempotency_key = btrim(p_idempotency_key)
  limit 1;

  if v_group_count = 1 then
    v_scope := 'group';
    v_scope_id := v_group_id;

    select total_amount_mxn
      into v_total
    from public.event_payment_groups
    where id = v_group_id
      and event_id = p_event_id
    for update;

    select coalesce(sum(amount_mxn), 0)
      into v_paid
    from public.event_payments
    where payment_group_id = v_group_id
      and status in ('approved', 'paid_manual', 'succeeded');
  elsif v_promo_count = 1 then
    v_scope := 'promotion';
    v_scope_id := v_promo_order_id;

    select total_amount_mxn
      into v_total
    from public.event_promo_orders
    where id = v_promo_order_id
      and event_id = p_event_id
    for update;

    select coalesce(sum(amount_mxn), 0)
      into v_paid
    from public.event_payments
    where promo_order_id = v_promo_order_id
      and status in ('approved', 'paid_manual', 'succeeded');
  else
    v_scope := 'individual';
    v_scope_id := null;
    v_total := coalesce(v_event_price, 0);

    select coalesce(sum(amount_mxn), 0)
      into v_paid
    from public.event_payments
    where confirmation_id = p_confirmation_id
      and promo_order_id is null
      and payment_group_id is null
      and status in ('approved', 'paid_manual', 'succeeded');
  end if;

  if v_existing_payment_id is not null then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'payment_id', v_existing_payment_id,
      'scope', v_scope,
      'scope_id', v_scope_id,
      'status', case when v_paid >= v_total then 'paid' when v_paid > 0 then 'partial' else 'pending' end,
      'paid_mxn', v_paid,
      'balance_due_mxn', greatest(0, v_total - v_paid)
    );
  end if;

  if v_total <= 0 then
    raise exception 'payment scope has no amount due';
  end if;
  v_balance := greatest(0, v_total - v_paid);
  if p_amount_mxn > v_balance then
    raise exception 'payment amount exceeds the remaining balance';
  end if;

  insert into public.event_payments (
    confirmation_id,
    promo_order_id,
    payment_group_id,
    method,
    status,
    amount_mxn,
    currency,
    external_reference,
    idempotency_key,
    notes,
    metadata
  ) values (
    p_confirmation_id,
    case when v_scope = 'promotion' then v_scope_id else null end,
    case when v_scope = 'group' then v_scope_id else null end,
    'cash',
    'paid_manual',
    p_amount_mxn,
    'MXN',
    'checkin:' || btrim(p_idempotency_key),
    btrim(p_idempotency_key),
    left(coalesce(p_notes, 'Cobro en check-in'), 1000),
    jsonb_build_object(
      'manual', true,
      'actor_email', lower(btrim(p_actor_email)),
      'payment_scope', v_scope,
      'scope_id', v_scope_id
    )
  )
  returning id into v_payment_id;

  v_paid := v_paid + p_amount_mxn;
  v_balance := greatest(0, v_total - v_paid);
  v_next_status := case when v_balance = 0 then 'paid' else 'partial' end;

  if v_scope = 'group' then
    update public.event_payment_groups
    set amount_paid_mxn = v_paid,
        status = v_next_status,
        updated_at = now()
    where id = v_scope_id;

    update public.event_confirmations c
    set payment_status = v_next_status,
        registration_status = 'confirmed',
        registration_confirmed_at = coalesce(c.registration_confirmed_at, now())
    where c.id in (
      select m.confirmation_id
      from public.event_payment_group_members m
      where m.payment_group_id = v_scope_id
    );
  elsif v_scope = 'promotion' then
    update public.event_promo_orders
    set amount_paid_mxn = v_paid,
        status = v_next_status,
        payment_option = case when v_next_status = 'paid' then 'full' else payment_option end,
        updated_at = now()
    where id = v_scope_id;

    update public.event_confirmations c
    set payment_status = v_next_status,
        registration_status = 'confirmed',
        registration_confirmed_at = coalesce(c.registration_confirmed_at, now())
    where c.id in (
      select pp.confirmation_id
      from public.event_promo_order_participants pp
      where pp.promo_order_id = v_scope_id
        and pp.confirmation_id is not null
    );
  else
    update public.event_confirmations
    set payment_status = v_next_status,
        registration_status = 'confirmed',
        registration_confirmed_at = coalesce(registration_confirmed_at, now())
    where id = p_confirmation_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'payment_id', v_payment_id,
    'scope', v_scope,
    'scope_id', v_scope_id,
    'status', v_next_status,
    'paid_mxn', v_paid,
    'balance_due_mxn', v_balance
  );
end;
$$;

revoke all on function public.register_event_checkin_payment(
  uuid, uuid, numeric, text, text, text
) from public, anon, authenticated;
grant execute on function public.register_event_checkin_payment(
  uuid, uuid, numeric, text, text, text
) to service_role;

comment on function public.register_event_checkin_payment(
  uuid, uuid, numeric, text, text, text
) is 'Atomic service-role-only cash payment for individual, promotion, or shared-group check-in balances.';

notify pgrst, 'reload schema';
