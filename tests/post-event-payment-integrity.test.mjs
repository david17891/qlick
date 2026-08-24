import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL(
  '../supabase/migrations/20260824035248_post_event_payment_integrity.sql',
  import.meta.url,
);

test('la migración registra cobro y saldo compartido de forma atómica', async () => {
  const sql = await readFile(migrationPath, 'utf8');

  assert.match(sql, /create or replace function public\.register_event_checkin_payment/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /p_idempotency_key/i);
  assert.match(sql, /amount_paid_mxn <= total_amount_mxn/i);
  assert.match(sql, /revoke all on function public\.register_event_checkin_payment/i);
  assert.match(sql, /grant execute on function public\.register_event_checkin_payment[\s\S]*service_role/i);
});

test('revocar un pago limita event_access a la confirmación afectada', async () => {
  const source = await readFile(
    new URL('../src/lib/payments/manual-payment.ts', import.meta.url),
    'utf8',
  );
  const revokeSection = source.slice(source.indexOf('export async function revokeManualPayment'));

  assert.match(revokeSection, /\.eq\("event_id", params\.eventId\)/);
  assert.match(revokeSection, /\.eq\("confirmation_id", params\.confirmationId\)/);
  assert.match(revokeSection, /\.eq\("access_status", "active"\)/);
});

test('el scanner de puerta delega al ledger atómico y no inserta pagos directos', async () => {
  const source = await readFile(
    new URL('../src/app/api/staff/check-in/mark-paid/route.ts', import.meta.url),
    'utf8',
  );

  assert.match(source, /registerEventCheckInPayment/);
  assert.match(source, /getEventPaymentSummary/);
  assert.doesNotMatch(source, /\.from\("event_payments"[\s\S]*\.insert\(/);
  assert.match(source, /El QR no autoriza cobrar esta confirmación/);
});

test('el walk-in público no puede omitir el pago de un evento con costo', async () => {
  const source = await readFile(
    new URL('../src/app/api/staff/register-walk-in/route.ts', import.meta.url),
    'utf8',
  );

  assert.match(source, /requires_action:\s*["']create_confirmation_and_collect_payment/);
  assert.match(source, /price_mxn/);
});

test('la migración nueva soporta métodos manuales e idempotencia por alcance', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20260824060000_checkin_payment_scope_hardening.sql', import.meta.url),
    'utf8',
  );

  assert.match(sql, /p_method\s+text/);
  assert.match(sql, /promo_order_id, idempotency_key/);
  assert.match(sql, /v_registration_status/);
  assert.match(sql, /payment_pending/);
});
