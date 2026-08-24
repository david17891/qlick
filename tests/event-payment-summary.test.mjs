import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculatePaymentSummary,
  getEventPaymentSummaries,
} from '../src/lib/payments/event-payment-summary.ts';

function createSupabaseMock(rowsByTable) {
  return {
    from(table) {
      const rows = rowsByTable[table] ?? [];
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        in() {
          return builder;
        },
        maybeSingle() {
          return Promise.resolve({ data: rows[0] ?? null, error: null });
        },
        then(resolve, reject) {
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

test('calcula el saldo de una promoción compartida desde su total', () => {
  const summary = calculatePaymentSummary({
    confirmationId: 'confirmation-1',
    totalDueMxn: 2250,
    paidMxn: 1500,
    scope: 'promotion',
    scopeId: 'promo-1',
    memberCount: 3,
  });

  assert.equal(summary.status, 'partial');
  assert.equal(summary.balanceDueMxn, 750);
  assert.equal(summary.totalDueMxn, 2250);
  assert.equal(summary.scope, 'promotion');
  assert.equal(summary.memberCount, 3);
});

test('un pago individual completo no conserva saldo', () => {
  const summary = calculatePaymentSummary({
    confirmationId: 'confirmation-2',
    totalDueMxn: 1000,
    paidMxn: 1000,
  });

  assert.equal(summary.status, 'paid');
  assert.equal(summary.balanceDueMxn, 0);
});

test('una cortesía explícita queda sin monto exigible', () => {
  const summary = calculatePaymentSummary({
    confirmationId: 'confirmation-3',
    totalDueMxn: 0,
    paidMxn: 0,
    scope: 'waived',
    forcedStatus: 'not_required',
  });

  assert.equal(summary.status, 'not_required');
  assert.equal(summary.totalDueMxn, 0);
  assert.equal(summary.balanceDueMxn, 0);
});

test('un sobrepago conserva el total cobrado y nunca produce saldo negativo', () => {
  const summary = calculatePaymentSummary({
    confirmationId: 'confirmation-4',
    totalDueMxn: 1000,
    paidMxn: 1100,
  });

  assert.equal(summary.status, 'paid');
  assert.equal(summary.paidMxn, 1100);
  assert.equal(summary.balanceDueMxn, 0);
});

test('una promoción pagada prevalece sobre la proyección individual pendiente', async () => {
  const supabase = createSupabaseMock({
    events: [{ price_mxn: 1000 }],
    event_confirmations: [{ id: 'confirmation-5', payment_status: 'pending' }],
    event_payment_group_members: [],
    event_promo_order_participants: [
      { promo_order_id: 'promo-5', confirmation_id: 'confirmation-5' },
      { promo_order_id: 'promo-5', confirmation_id: 'confirmation-6' },
    ],
    event_payment_groups: [],
    event_promo_orders: [
      { id: 'promo-5', total_amount_mxn: 1500, status: 'paid' },
    ],
    event_payments: [
      {
        confirmation_id: 'confirmation-5',
        amount_mxn: 1500,
        status: 'approved',
        promo_order_id: 'promo-5',
        payment_group_id: null,
      },
    ],
  });

  const summaries = await getEventPaymentSummaries(
    supabase,
    'event-5',
    ['confirmation-5'],
  );
  const summary = summaries.get('confirmation-5');

  assert.equal(summary?.scope, 'promotion');
  assert.equal(summary?.status, 'paid');
  assert.equal(summary?.totalDueMxn, 1500);
  assert.equal(summary?.paidMxn, 1500);
  assert.equal(summary?.balanceDueMxn, 0);
});

test('un registro en promoción y grupo se bloquea como ambiguo', async () => {
  const supabase = createSupabaseMock({
    events: [{ price_mxn: 1000 }],
    event_confirmations: [{ id: 'confirmation-7', payment_status: 'partial' }],
    event_payment_group_members: [
      { payment_group_id: 'group-7', confirmation_id: 'confirmation-7' },
    ],
    event_promo_order_participants: [
      { promo_order_id: 'promo-7', confirmation_id: 'confirmation-7' },
    ],
    event_payment_groups: [
      { id: 'group-7', label: 'Grupo 7', total_amount_mxn: 2000, status: 'partial' },
    ],
    event_promo_orders: [
      { id: 'promo-7', total_amount_mxn: 1500, status: 'partial' },
    ],
    event_payments: [],
  });

  const summaries = await getEventPaymentSummaries(
    supabase,
    'event-7',
    ['confirmation-7'],
  );
  const summary = summaries.get('confirmation-7');

  assert.equal(summary?.scope, 'ambiguous');
  assert.equal(summary?.status, 'ambiguous');
});

test('un grupo expone la aportación acordada sin confundirla con el saldo compartido', async () => {
  const supabase = createSupabaseMock({
    events: [{ price_mxn: 1000 }],
    event_confirmations: [{ id: 'confirmation-8', payment_status: 'partial' }],
    event_payment_group_members: [
      { payment_group_id: 'group-8', confirmation_id: 'confirmation-8', agreed_amount_mxn: 750 },
    ],
    event_promo_order_participants: [],
    event_payment_groups: [
      { id: 'group-8', label: 'Grupo 8', total_amount_mxn: 2250, status: 'partial' },
    ],
    event_promo_orders: [],
    event_payments: [
      { confirmation_id: 'confirmation-8', amount_mxn: 1500, status: 'paid_manual', payment_group_id: 'group-8', promo_order_id: null },
    ],
  });

  const summaries = await getEventPaymentSummaries(
    supabase,
    'event-8',
    ['confirmation-8'],
  );
  const summary = summaries.get('confirmation-8');

  assert.equal(summary?.totalDueMxn, 2250);
  assert.equal(summary?.balanceDueMxn, 750);
  assert.equal(summary?.memberShareMxn, 750);
});
