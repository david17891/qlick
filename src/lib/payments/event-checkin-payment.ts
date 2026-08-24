import type { SupabaseClient } from '@supabase/supabase-js';

export interface CheckInPaymentResult {
  ok: boolean;
  duplicate: boolean;
  paymentId: string | null;
  scope: 'individual' | 'promotion' | 'group';
  scopeId: string | null;
  status: 'pending' | 'partial' | 'paid';
  paidMxn: number;
  balanceDueMxn: number;
  error?: string;
}

interface RpcPayload {
  ok?: boolean;
  duplicate?: boolean;
  payment_id?: string | null;
  scope?: CheckInPaymentResult['scope'];
  scope_id?: string | null;
  status?: CheckInPaymentResult['status'];
  paid_mxn?: number | string;
  balance_due_mxn?: number | string;
}

export async function registerEventCheckInPayment(input: {
  supabase: SupabaseClient;
  eventId: string;
  confirmationId: string;
  amountMxn: number;
  method?: 'cash' | 'card_manual' | 'transfer' | 'other';
  actorEmail: string;
  idempotencyKey: string;
  notes?: string | null;
}): Promise<CheckInPaymentResult> {
  const { data, error } = await input.supabase.rpc(
    'register_event_checkin_payment' as never,
    {
      p_event_id: input.eventId,
      p_confirmation_id: input.confirmationId,
      p_amount_mxn: input.amountMxn,
      p_actor_email: input.actorEmail,
      p_idempotency_key: input.idempotencyKey,
      p_method: input.method ?? 'cash',
      p_notes: input.notes ?? null,
    } as never,
  );

  if (error) {
    return {
      ok: false,
      duplicate: false,
      paymentId: null,
      scope: 'individual',
      scopeId: null,
      status: 'pending',
      paidMxn: 0,
      balanceDueMxn: 0,
      error: error.message,
    };
  }

  const payload = data as unknown as RpcPayload | null;
  if (!payload?.ok || !payload.scope || !payload.status) {
    return {
      ok: false,
      duplicate: false,
      paymentId: null,
      scope: 'individual',
      scopeId: null,
      status: 'pending',
      paidMxn: 0,
      balanceDueMxn: 0,
      error: 'La base no devolvió un resultado financiero válido.',
    };
  }

  return {
    ok: true,
    duplicate: payload.duplicate === true,
    paymentId: payload.payment_id ?? null,
    scope: payload.scope,
    scopeId: payload.scope_id ?? null,
    status: payload.status,
    paidMxn: Number(payload.paid_mxn ?? 0),
    balanceDueMxn: Number(payload.balance_due_mxn ?? 0),
  };
}
