-- Follow-up hardening for every check-in payment entry point.
-- The previous migration created the atomic RPC but the public scanner still
-- used a legacy direct INSERT. This migration makes method, scope-level
-- idempotency and partial-registration semantics explicit.

create unique index if not exists event_payments_promo_idempotency_unique
  on public.event_payments(promo_order_id, idempotency_key)
  where promo_order_id is not null and idempotency_key is not null;

create unique index if not exists event_payments_confirmation_idempotency_unique
  on public.event_payments(confirmation_id, idempotency_key)
  where confirmation_id is not null
    and promo_order_id is null
    and payment_group_id is null
    and idempotency_key is not null;

create or replace function public.register_event_checkin_payment(
  p_event_id uuid,
  p_confirmation_id uuid,
  p_amount_mxn numeric,
  p_actor_email text,
  p_idempotency_key text,
  p_method text,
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
  v_registration_status text;
  v_payment_id uuid;
  v_existing_payment_id uuid;
  v_scope text;
  v_scope_id uuid;
  v_key text;
begin
  v_key := btrim(coalesce(p_idempotency_key, ''));
  if p_amount_mxn is null or p_amount_mxn <= 0 or p_amount_mxn > 1000000 then
    raise exception 'payment amount must be greater than zero and within the allowed limit';
  end if;
  if p_actor_email is null or btrim(p_actor_email) = '' then
    raise exception 'actor email is required';
  end if;
  if length(v_key) < 16 then
    raise exception 'idempotency key is required';
  end if;
  if p_method is null or p_method not in ('cash', 'card_manual', 'transfer', 'other') then
    raise exception 'manual payment method is invalid';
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

  if v_group_count > 1 or v_promo_count > 1
     or (v_group_count > 0 and v_promo_count > 0) then
    raise exception 'confirmation has an ambiguous shared payment scope';
  end if;

  if v_group_count = 1 then
    v_scope := 'group';
    v_scope_id := v_group_id;
    select total_amount_mxn into v_total
    from public.event_payment_groups
    where id = v_group_id and event_id = p_event_id
    for update;
    select coalesce(sum(amount_mxn), 0) into v_paid
    from public.event_payments
    where payment_group_id = v_group_id
      and status in ('approved', 'paid_manual', 'succeeded');
    select id into v_existing_payment_id
    from public.event_payments
    where payment_group_id = v_group_id
      and idempotency_key = v_key
    limit 1;
  elsif v_promo_count = 1 then
    v_scope := 'promotion';
    v_scope_id := v_promo_order_id;
    select total_amount_mxn into v_total
    from public.event_promo_orders
    where id = v_promo_order_id and event_id = p_event_id
    for update;
    select coalesce(sum(amount_mxn), 0) into v_paid
    from public.event_payments
    where promo_order_id = v_promo_order_id
      and status in ('approved', 'paid_manual', 'succeeded');
    select id into v_existing_payment_id
    from public.event_payments
    where promo_order_id = v_promo_order_id
      and idempotency_key = v_key
    limit 1;
  else
    v_scope := 'individual';
    v_scope_id := null;
    v_total := coalesce(v_event_price, 0);
    select coalesce(sum(amount_mxn), 0) into v_paid
    from public.event_payments
    where confirmation_id = p_confirmation_id
      and promo_order_id is null
      and payment_group_id is null
      and status in ('approved', 'paid_manual', 'succeeded');
    select id into v_existing_payment_id
    from public.event_payments
    where confirmation_id = p_confirmation_id
      and promo_order_id is null
      and payment_group_id is null
      and idempotency_key = v_key
    limit 1;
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
    confirmation_id, promo_order_id, payment_group_id, method, status,
    amount_mxn, currency, external_reference, idempotency_key, notes, metadata
  ) values (
    p_confirmation_id,
    case when v_scope = 'promotion' then v_scope_id else null end,
    case when v_scope = 'group' then v_scope_id else null end,
    p_method,
    'paid_manual',
    p_amount_mxn,
    'MXN',
    'checkin:' || v_key,
    v_key,
    left(coalesce(p_notes, 'Cobro en check-in'), 1000),
    jsonb_build_object(
      'manual', true,
      'actor_email', lower(btrim(p_actor_email)),
      'payment_scope', v_scope,
      'scope_id', v_scope_id
    )
  ) returning id into v_payment_id;

  v_paid := v_paid + p_amount_mxn;
  v_balance := greatest(0, v_total - v_paid);
  v_next_status := case when v_balance = 0 then 'paid' else 'partial' end;
  v_registration_status := case when v_next_status = 'paid' then 'confirmed' else 'payment_pending' end;

  if v_scope = 'group' then
    update public.event_payment_groups
    set amount_paid_mxn = v_paid, status = v_next_status, updated_at = now()
    where id = v_scope_id;
    update public.event_confirmations c
    set payment_status = v_next_status,
        registration_status = v_registration_status,
        registration_confirmed_at = case when v_registration_status = 'confirmed'
          then coalesce(c.registration_confirmed_at, now()) else null end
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
        registration_status = v_registration_status,
        registration_confirmed_at = case when v_registration_status = 'confirmed'
          then coalesce(c.registration_confirmed_at, now()) else null end
    where c.id in (
      select pp.confirmation_id
      from public.event_promo_order_participants pp
      where pp.promo_order_id = v_scope_id
        and pp.confirmation_id is not null
    );
  else
    update public.event_confirmations
    set payment_status = v_next_status,
        registration_status = v_registration_status,
        registration_confirmed_at = case when v_registration_status = 'confirmed'
          then coalesce(registration_confirmed_at, now()) else null end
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
  uuid, uuid, numeric, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.register_event_checkin_payment(
  uuid, uuid, numeric, text, text, text, text
) to service_role;

notify pgrst, 'reload schema';
