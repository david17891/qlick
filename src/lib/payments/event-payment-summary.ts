import type { SupabaseClient } from '@supabase/supabase-js';

export type PaymentSummaryScope =
  | 'individual'
  | 'promotion'
  | 'group'
  | 'waived'
  | 'ambiguous';

export type PaymentSummaryStatus =
  | 'pending'
  | 'partial'
  | 'paid'
  | 'revoked'
  | 'not_required'
  | 'ambiguous';

export interface EventPaymentSummary {
  confirmationId: string;
  totalDueMxn: number;
  paidMxn: number;
  balanceDueMxn: number;
  status: PaymentSummaryStatus;
  scope: PaymentSummaryScope;
  scopeId: string | null;
  scopeLabel: string | null;
  memberCount: number;
  /** Agreed share for this confirmation when a group allocation exists. */
  memberShareMxn: number | null;
}

interface ConfirmationRow {
  id: string;
  payment_status: string | null;
}

interface PaymentRow {
  confirmation_id: string;
  amount_mxn: number | string | null;
  status: string | null;
  promo_order_id: string | null;
  payment_group_id: string | null;
}

interface GroupMemberRow {
  payment_group_id: string;
  confirmation_id: string;
  agreed_amount_mxn: number | string | null;
}

interface GroupRow {
  id: string;
  label: string;
  total_amount_mxn: number | string;
  status: string;
}

interface PromoParticipantRow {
  promo_order_id: string;
  confirmation_id: string;
}

interface PromoOrderRow {
  id: string;
  total_amount_mxn: number | string;
  status: string;
}

const ACCEPTED_PAYMENT_STATUSES = new Set(['approved', 'paid_manual', 'succeeded']);
const INACTIVE_SHARED_STATUSES = new Set(['cancelled', 'refunded', 'failed']);

function money(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function statusFor(totalDueMxn: number, paidMxn: number): PaymentSummaryStatus {
  if (totalDueMxn === 0) return 'not_required';
  if (paidMxn >= totalDueMxn) return 'paid';
  if (paidMxn > 0) return 'partial';
  return 'pending';
}

export function calculatePaymentSummary(input: {
  confirmationId: string;
  totalDueMxn: number;
  paidMxn: number;
  scope?: PaymentSummaryScope;
  scopeId?: string | null;
  scopeLabel?: string | null;
  memberCount?: number;
  memberShareMxn?: number | null;
  forcedStatus?: PaymentSummaryStatus;
}): EventPaymentSummary {
  const totalDueMxn = money(input.totalDueMxn);
  const paidMxn = money(input.paidMxn);
  return {
    confirmationId: input.confirmationId,
    totalDueMxn,
    paidMxn,
    balanceDueMxn: Math.max(0, totalDueMxn - paidMxn),
    status: input.forcedStatus ?? statusFor(totalDueMxn, paidMxn),
    scope: input.scope ?? 'individual',
    scopeId: input.scopeId ?? null,
    scopeLabel: input.scopeLabel ?? null,
    memberCount: input.memberCount ?? 1,
    memberShareMxn: input.memberShareMxn ?? null,
  };
}

function sumAccepted(payments: PaymentRow[]): number {
  return payments
    .filter((payment) => ACCEPTED_PAYMENT_STATUSES.has(payment.status ?? ''))
    .reduce((sum, payment) => sum + money(payment.amount_mxn), 0);
}

function rowsFor<T>(rows: T[] | null | undefined): T[] {
  return rows ?? [];
}

/**
 * Builds the financial view used at check-in from the real ledgers.
 * Confirmation.payment_status remains an operational projection; promotion
 * and group balances are never inferred from an individual participant.
 */
export async function getEventPaymentSummaries(
  supabase: SupabaseClient,
  eventId: string,
  confirmationIds: string[],
): Promise<Map<string, EventPaymentSummary>> {
  const result = new Map<string, EventPaymentSummary>();
  const uniqueIds = Array.from(new Set(confirmationIds.filter(Boolean)));
  if (!eventId || uniqueIds.length === 0) return result;

  const [eventResult, confirmationResult, groupMemberResult, promoParticipantResult] =
    await Promise.all([
      supabase.from('events').select('price_mxn').eq('id', eventId).maybeSingle(),
      supabase
        .from('event_confirmations')
        .select('id, payment_status')
        .eq('event_id', eventId)
        .in('id', uniqueIds),
      supabase
        .from('event_payment_group_members' as never)
        .select('payment_group_id, confirmation_id, agreed_amount_mxn')
        .in('confirmation_id' as never, uniqueIds as never),
      supabase
        .from('event_promo_order_participants' as never)
        .select('promo_order_id, confirmation_id')
        .in('confirmation_id' as never, uniqueIds as never),
    ]);

  if (
    eventResult.error ||
    confirmationResult.error ||
    groupMemberResult.error ||
    promoParticipantResult.error
  ) {
    throw new Error('No se pudo construir el resumen financiero del evento.');
  }

  const confirmations = rowsFor(confirmationResult.data) as unknown as ConfirmationRow[];
  const confirmationById = new Map(confirmations.map((row) => [row.id, row]));
  const groupMembers = rowsFor(groupMemberResult.data) as unknown as GroupMemberRow[];
  const promoParticipants = rowsFor(promoParticipantResult.data) as unknown as PromoParticipantRow[];
  const groupIds = Array.from(new Set(groupMembers.map((row) => row.payment_group_id)));
  const promoOrderIds = Array.from(new Set(promoParticipants.map((row) => row.promo_order_id)));

  const [groupsResult, promoOrdersResult, directPaymentsResult, groupPaymentsResult, promoPaymentsResult] =
    await Promise.all([
      groupIds.length
        ? supabase
            .from('event_payment_groups' as never)
            .select('id, label, total_amount_mxn, status')
            .eq('event_id' as never, eventId as never)
            .in('id' as never, groupIds as never)
        : Promise.resolve({ data: [], error: null }),
      promoOrderIds.length
        ? supabase
            .from('event_promo_orders' as never)
            .select('id, total_amount_mxn, status')
            .eq('event_id' as never, eventId as never)
            .in('id' as never, promoOrderIds as never)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('event_payments' as never)
        .select(
          'confirmation_id, amount_mxn, status, promo_order_id, payment_group_id',
        )
        .in('confirmation_id' as never, uniqueIds as never),
      groupIds.length
        ? supabase
            .from('event_payments' as never)
            .select(
              'confirmation_id, amount_mxn, status, promo_order_id, payment_group_id',
            )
            .in('payment_group_id' as never, groupIds as never)
        : Promise.resolve({ data: [], error: null }),
      promoOrderIds.length
        ? supabase
            .from('event_payments' as never)
            .select(
              'confirmation_id, amount_mxn, status, promo_order_id, payment_group_id',
            )
            .in('promo_order_id' as never, promoOrderIds as never)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (
    groupsResult.error ||
    promoOrdersResult.error ||
    directPaymentsResult.error ||
    groupPaymentsResult.error ||
    promoPaymentsResult.error
  ) {
    throw new Error('No se pudo leer el ledger financiero del evento.');
  }

  const groups = new Map(
    (rowsFor(groupsResult.data) as unknown as GroupRow[])
      .filter((row) => !INACTIVE_SHARED_STATUSES.has(row.status))
      .map((row) => [row.id, row]),
  );
  const promoOrders = new Map(
    (rowsFor(promoOrdersResult.data) as unknown as PromoOrderRow[])
      .filter((row) => !INACTIVE_SHARED_STATUSES.has(row.status))
      .map((row) => [row.id, row]),
  );
  const directPayments = rowsFor(directPaymentsResult.data) as unknown as PaymentRow[];
  const groupPayments = rowsFor(groupPaymentsResult.data) as unknown as PaymentRow[];
  const promoPayments = rowsFor(promoPaymentsResult.data) as unknown as PaymentRow[];
  const eventPriceMxn = money(
    (eventResult.data as { price_mxn?: number | string | null } | null)?.price_mxn,
  );

  const groupMemberCounts = new Map<string, number>();
  for (const member of groupMembers) {
    if (!groups.has(member.payment_group_id)) continue;
    groupMemberCounts.set(
      member.payment_group_id,
      (groupMemberCounts.get(member.payment_group_id) ?? 0) + 1,
    );
  }
  const promoMemberCounts = new Map<string, number>();
  for (const participant of promoParticipants) {
    if (!promoOrders.has(participant.promo_order_id)) continue;
    promoMemberCounts.set(
      participant.promo_order_id,
      (promoMemberCounts.get(participant.promo_order_id) ?? 0) + 1,
    );
  }

  for (const confirmationId of uniqueIds) {
    const confirmation = confirmationById.get(confirmationId);
    if (!confirmation) continue;
    const groupScopes = groupMembers
      .filter((row) => row.confirmation_id === confirmationId)
      .map((row) => groups.get(row.payment_group_id))
      .filter((row): row is GroupRow => Boolean(row));
    const promoScopes = promoParticipants
      .filter((row) => row.confirmation_id === confirmationId)
      .map((row) => promoOrders.get(row.promo_order_id))
      .filter((row): row is PromoOrderRow => Boolean(row));
    const activeScopeCount = groupScopes.length + promoScopes.length;

    if (
      activeScopeCount > 1 ||
      (confirmation.payment_status === 'not_required' && activeScopeCount > 0)
    ) {
      result.set(
        confirmationId,
        calculatePaymentSummary({
          confirmationId,
          totalDueMxn: eventPriceMxn,
          paidMxn: 0,
          scope: 'ambiguous',
          forcedStatus: 'ambiguous',
          scopeLabel: 'Requiere conciliación',
        }),
      );
      continue;
    }

    if (confirmation.payment_status === 'revoked') {
      result.set(
        confirmationId,
        calculatePaymentSummary({
          confirmationId,
          totalDueMxn: eventPriceMxn,
          paidMxn: 0,
          forcedStatus: 'revoked',
        }),
      );
      continue;
    }

    if (confirmation.payment_status === 'not_required') {
      result.set(
        confirmationId,
        calculatePaymentSummary({
          confirmationId,
          totalDueMxn: 0,
          paidMxn: 0,
          scope: 'waived',
          scopeLabel: 'Beca / cortesía',
          forcedStatus: 'not_required',
        }),
      );
      continue;
    }

    const group = groupScopes[0];
    if (group) {
      const member = groupMembers.find(
        (row) =>
          row.payment_group_id === group.id &&
          row.confirmation_id === confirmationId,
      );
      result.set(
        confirmationId,
        calculatePaymentSummary({
          confirmationId,
          totalDueMxn: money(group.total_amount_mxn),
          paidMxn: sumAccepted(
            groupPayments.filter((payment) => payment.payment_group_id === group.id),
          ),
          scope: 'group',
          scopeId: group.id,
          scopeLabel: group.label,
          memberCount: groupMemberCounts.get(group.id) ?? 1,
          memberShareMxn: member ? money(member.agreed_amount_mxn) : null,
        }),
      );
      continue;
    }

    const promoOrder = promoScopes[0];
    if (promoOrder) {
      result.set(
        confirmationId,
        calculatePaymentSummary({
          confirmationId,
          totalDueMxn: money(promoOrder.total_amount_mxn),
          paidMxn: sumAccepted(
            promoPayments.filter((payment) => payment.promo_order_id === promoOrder.id),
          ),
          scope: 'promotion',
          scopeId: promoOrder.id,
          scopeLabel: 'Promoción compartida',
          memberCount: promoMemberCounts.get(promoOrder.id) ?? 1,
        }),
      );
      continue;
    }

    result.set(
      confirmationId,
      calculatePaymentSummary({
        confirmationId,
        totalDueMxn: eventPriceMxn,
        paidMxn: sumAccepted(
          directPayments.filter(
            (payment) =>
              payment.confirmation_id === confirmationId &&
              !payment.promo_order_id &&
              !payment.payment_group_id,
          ),
        ),
      }),
    );
  }

  return result;
}

export async function getEventPaymentSummary(
  supabase: SupabaseClient,
  eventId: string,
  confirmationId: string,
): Promise<EventPaymentSummary | null> {
  const summaries = await getEventPaymentSummaries(supabase, eventId, [confirmationId]);
  return summaries.get(confirmationId) ?? null;
}
