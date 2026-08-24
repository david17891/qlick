/**
 * POST /api/staff/check-in/mark-paid
 *
 * Sprint 2026-07-15e (sesion David, "mucha gente pagara efectivo"):
 * cuando el staff escanea un QR de un asistente que NO ha pagado
 * en linea, el endpoint /api/check-in/[token] devuelve 403 con
 * `requires_action: 'collect_payment_door'`. El staff cobra en
 * puerta (efectivo, transferencia, etc.) y llama a este endpoint
 * para:
 *   1. Resolver el saldo real de la confirmación, promoción o grupo.
 *   2. Registrar un pago manual atómico e idempotente por alcance.
 *   3. Hacer el check-in del attendee solo cuando el saldo queda liquidado.
 *      (mismo path que el endpoint
 *      publico, pero saltando la validacion de pago).
 *
 * Auth (FIX 2026-07-16 sprint cobro-en-puerta):
 *   - `requireAdmin` si el caller está logueado como admin (path del
 *     panel admin del evento).
 *   - Validación por `qr_token` del cuerpo (path del scanner público
 *     del staff). El scanner ya tiene el `qr_token` en memoria
 *     (lo escaneó del QR del asistente). El backend valida que el
 *     `qr_token` existe en `event_qr_tokens`, no está expirado, y
 *     corresponde al `event_id` de la confirmation.
 *
 * Si NINGUNO de los dos paths está autenticado, retorna 401.
 * Loggeado en `admin_audit_log` con `actor_email` del admin si
 * está logueado, o "staff:qr:<token_prefix>" si viene del scanner.
 *
 * Idempotencia: el mismo intento no crea otro payment row; la clave se
 * resuelve dentro del alcance financiero compartido.
 *
 * Metodos aceptados: 'cash' (default), 'card_manual', 'transfer',
 * 'other'. NO aceptamos 'stripe' aca (ese lo hace el webhook).
 *
 * @server
 */

import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logAdminAction } from "@/lib/crm/audit-server";
import { errorLog, infoLog } from "@/lib/log";
import { getEventPaymentSummary } from "@/lib/payments/event-payment-summary";
import { registerEventCheckInPayment } from "@/lib/payments/event-checkin-payment";
import { resolveConfirmationIdForCheckIn } from "@/lib/events/check-in-match";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface MarkPaidRequest {
  /** UUID de la event_confirmation a marcar como pagada. */
  confirmation_id: string;
  /**
   * FIX 2026-07-16: token del QR escaneado por el staff. Requerido
   * si NO hay sesión admin (path del scanner público). El backend
   * valida que el `qr_token` existe en `event_qr_tokens`, no está
   * expirado, y corresponde al `event_id` de la confirmation.
   */
  qr_token?: string;
  /** Metodo de pago. Default: 'cash'. */
  payment_method?: "cash" | "card_manual" | "transfer" | "other";
  /** Monto cobrado en MXN. Default: el saldo real del alcance. */
  amount_mxn?: number;
  /** Notas del staff (opcional). */
  notes?: string;
  /**
   * Email opcional del operador (cacheado en localStorage del
   * scanner). Solo se usa como `actor_email` del audit log si
   * NO hay sesión admin. Si tampoco, queda "staff:qr:<token_prefix>".
   */
  staff_email?: string;
}

interface QrAuthorizationRow {
  id: string;
  event_id: string;
  confirmation_id: string | null;
  attendee_phone_normalized?: string | null;
  expires_at: string | null;
}

const VALID_METHODS = new Set([
  "cash",
  "card_manual",
  "transfer",
  "other",
] as const);

export async function POST(req: NextRequest) {
  // 1. Parse body primero (necesitamos `qr_token` antes de decidir auth).
  let body: MarkPaidRequest;
  try {
    body = (await req.json()) as MarkPaidRequest;
  } catch {
    return NextResponse.json({ error: "Body JSON inválido" }, { status: 400 });
  }
  if (!body.confirmation_id || typeof body.confirmation_id !== "string") {
    return NextResponse.json(
      { error: "Falta `confirmation_id` (UUID de la confirmation)." },
      { status: 400 },
    );
  }
  const paymentMethod = body.payment_method ?? "cash";
  if (!VALID_METHODS.has(paymentMethod)) {
    return NextResponse.json(
      {
        error: `payment_method inválido. Usar uno de: ${Array.from(
          VALID_METHODS,
        ).join(", ")}.`,
      },
      { status: 400 },
    );
  }

  // 2. Auth: admin OR qr_token. El scanner público usa qr_token
  // (sin login); el panel admin usa sesión admin. Si ninguno, 401.
  const admin = await requireAdmin();
  let actorEmail: string;
  let authSource: "admin" | "qr_token";
  if (admin) {
    actorEmail = admin.email ?? "unknown_admin";
    authSource = "admin";
  } else {
    // Path del scanner público: validar qr_token.
    if (!body.qr_token || typeof body.qr_token !== "string") {
      return NextResponse.json(
        {
          error:
            "Falta `qr_token`. El scanner público debe mandar el token del QR escaneado. O inicia sesión como admin.",
        },
        { status: 401 },
      );
    }
    actorEmail = body.staff_email
      ? `staff:${body.staff_email}`
      : `staff:qr:${body.qr_token.slice(0, 8)}`;
    authSource = "qr_token";
  }
  // Después del `if (!body.qr_token)` que retorna en el path qr_token,
  // TypeScript no estrecha `body.qr_token` a `string`. Reasignamos a
  // una const local para que las queries abajo no necesiten `!`.
  const qrTokenForLookup: string = body.qr_token ?? "";

  const supabase = createSupabaseAdminClient();

  // 3. Si auth=qr_token, validar el token contra event_qr_tokens.
  let validatedQrEventId: string | null = null;
  let validatedQrConfirmationId: string | null = null;
  if (authSource === "qr_token") {
    const { data: qrRow, error: qrErr } = await supabase
      .from("event_qr_tokens")
      .select("id, event_id, confirmation_id, attendee_phone_normalized, expires_at")
      .eq("token", qrTokenForLookup)
      .maybeSingle();
    if (qrErr) {
      return NextResponse.json(
        { error: `Error validando qr_token: ${qrErr.message}` },
        { status: 500 },
      );
    }
    if (!qrRow) {
      return NextResponse.json(
        { error: "qr_token inválido o no existe." },
        { status: 403 },
      );
    }
    const tokenExpires = (qrRow as { expires_at?: string | null })
      .expires_at;
    if (tokenExpires && new Date(tokenExpires) < new Date()) {
      return NextResponse.json(
        { error: "qr_token expirado. Pedí al asistente un nuevo pase." },
        { status: 403 },
      );
    }
    const validatedQr = qrRow as unknown as QrAuthorizationRow;
    validatedQrEventId = validatedQr.event_id;
    validatedQrConfirmationId = validatedQr.confirmation_id ?? await resolveConfirmationIdForCheckIn(
      supabase,
      validatedQr.event_id,
      validatedQr.attendee_phone_normalized ?? null,
    ).catch(() => null);
  }

  try {
    // 4. Buscar la confirmation.
    // FIX 2026-07-16 (sesion David, scanner cobro-en-puerta "Error
    // buscando confirmation: column event_confirmations.lead_id does
    // not exist"): event_confirmations NO tiene columna lead_id. La
    // columna lead_id se agrego a event_attendees (migration
    // 20260714120000) y a event_access (migration 20260715131000),
    // pero NO a event_confirmations (que se identifica por
    // phone_normalized o email, no por lead).
    const { data: confRow, error: confErr } = await supabase
      .from("event_confirmations")
      .select("id, event_id, name, email, phone_normalized, payment_status")
      .eq("id", body.confirmation_id)
      .maybeSingle();
    if (confErr) {
      return NextResponse.json(
        { error: `Error buscando confirmation: ${confErr.message}` },
        { status: 500 },
      );
    }
    if (!confRow) {
      return NextResponse.json(
        { error: `Confirmation ${body.confirmation_id} no existe.` },
        { status: 404 },
      );
    }

    // 5. FIX 2026-07-16: si auth=qr_token, validar que la confirmation
    // corresponde al event_id del qr_token (defense in depth — un
    // staff con un QR de un evento no puede marcar como pagado el
    // confirmation de OTRO evento).
    if (
      authSource === "qr_token" &&
      validatedQrEventId &&
      (confRow as unknown as { event_id: string }).event_id !==
        validatedQrEventId
    ) {
      return NextResponse.json(
        {
          error:
            "El qr_token y la confirmation son de eventos distintos. Esto no debería pasar.",
        },
        { status: 403 },
      );
    }

    if (
      authSource === "qr_token" &&
      validatedQrConfirmationId !== body.confirmation_id
    ) {
      return NextResponse.json(
        { error: "El QR no autoriza cobrar esta confirmación." },
        { status: 403 },
      );
    }

    // 4. Resolve the real ledger balance, then register the payment through
    // the same atomic RPC used by the admin Check-in panel.
    const summary = await getEventPaymentSummary(
      supabase,
      (confRow as unknown as { event_id: string }).event_id,
      body.confirmation_id,
    );
    if (!summary) {
      return NextResponse.json(
        { error: "No se pudo resolver el ledger de esta confirmación." },
        { status: 409 },
      );
    }
    if (summary.status === "ambiguous" || summary.scope === "ambiguous") {
      return NextResponse.json(
        { error: "El registro tiene más de un saldo compartido y requiere conciliación." },
        { status: 409 },
      );
    }
    if (summary.status === "revoked" || summary.status === "not_required") {
      return NextResponse.json(
        { error: "La confirmación no admite un cobro en su estado actual." },
        { status: 409 },
      );
    }
    const amountMXN =
      typeof body.amount_mxn === "number" && Number.isFinite(body.amount_mxn)
        ? body.amount_mxn
        : summary.balanceDueMxn;
    if (amountMXN <= 0 || amountMXN > summary.balanceDueMxn) {
      return NextResponse.json(
        { error: `El monto debe estar entre 0 y el saldo pendiente de ${summary.balanceDueMxn} MXN.` },
        { status: 400 },
      );
    }

    const idempotencyKey = `staff:${body.confirmation_id}:${paymentMethod}`;
    const paymentResult = await registerEventCheckInPayment({
      supabase,
      eventId: (confRow as unknown as { event_id: string }).event_id,
      confirmationId: body.confirmation_id,
      amountMxn: amountMXN,
      method: paymentMethod,
      actorEmail,
      idempotencyKey,
      notes: body.notes ?? "Cobro registrado desde scanner de staff",
    });
    if (!paymentResult.ok) {
      return NextResponse.json(
        { error: paymentResult.error ?? "No se pudo registrar el pago de forma atómica." },
        { status: 409 },
      );
    }
    const paymentId = paymentResult.paymentId;
    const paymentStatus = paymentResult.status;
    const prevStatus = (confRow as { payment_status?: string | null }).payment_status;

    // A partial payment is valid ledger history, but it does not grant access
    // or create attendance. The staff must collect the remaining balance.
    if (paymentStatus !== "paid") {
      return NextResponse.json({
        ok: true,
        duplicate: paymentResult.duplicate,
        confirmation_id: body.confirmation_id,
        payment_id: paymentId,
        payment_status: paymentStatus,
        amount_mxn: amountMXN,
        balance_due_mxn: paymentResult.balanceDueMxn,
        checked_in_at: null,
        note: "Pago parcial registrado; no se realizó el check-in porque queda saldo pendiente.",
      }, { status: 200 });
    }

    // 6.5 FIX 2026-07-16 (auditoria scanner cobro-en-puerta): ademas del
    // payment, crear/actualizar el event_access para que el asistente
    // tenga acceso al evento (post-recordings, LMS, etc). Mismo patron
    // que `manual-payment.ts` (admin flow): grantEventAccess es
    // idempotente. Si ya hay uno active del mismo (userId o
    // confirmationId, eventId), refresca source y reason. Como aca NO
    // tenemos userId (guest checkout), usamos confirmationId como key
    // de idempotencia.
    //
    // Best-effort: si falla, no abortamos el flow. El staff ya cobro,
    // el payment ya esta creado, el check-in se hace igual. El
    // event_access se puede reconciliar despues.
    try {
      const { grantEventAccess } = await import(
        "@/lib/lms/event-entitlements"
      );
      const access = await grantEventAccess({
        userId: null,
        confirmationId: body.confirmation_id,
        eventId: (confRow as unknown as { event_id: string }).event_id,
        source: "manual_event_admin",
        paymentId,
        grantedReason: `staff_pay_at_door_${paymentMethod}_${new Date()
          .toISOString()
          .slice(0, 16)}`,
      });
      infoLog("[staff/mark-paid] event_access grant OK", {
        confirmationId: body.confirmation_id,
        accessId: access.id,
        source: "manual_event_admin",
      });
    } catch (accessErr) {
      // No fatal: el payment ya esta creado. El grant se puede
      // reconciliar despues via admin manual o via bot-engine.
      errorLog("[staff/mark-paid] grantEventAccess fallo (no fatal)", {
        confirmationId: body.confirmation_id,
        error:
          accessErr instanceof Error ? accessErr.message : String(accessErr),
      });
    }

    // 7. Hacer el check-in del attendee (buscar por phone o crear walk-in).
    //    El path publico /api/check-in/[token] ya tiene la logica
    //    completa, pero aca queremos hacerlo inline sin re-validar
    //    el pago (que ya validamos). Para no duplicar logica,
    //    reusamos el helper que ya existe: hacemos un SELECT del
    //    event_qr_token por phone+event, y si existe, marcamos
    //    checked_in_at. Si no existe, no creamos walk-in (eso
    //    es responsabilidad del scanner que ya escaneo el QR).
    const phone = (confRow as { phone_normalized?: string | null })
      .phone_normalized;
    let checkedInAt: string | null = null;
    let checkedInAttendeeId: string | null = null;
    if (phone) {
      const { data: qrRow, error: qrErr } = await supabase
        .from("event_qr_tokens")
        .select("id, checked_in_at, attendee_name, attendee_email, attendee_phone_normalized")
        .eq("event_id", (confRow as unknown as { event_id: string }).event_id)
        .eq("attendee_phone_normalized", phone)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!qrErr && qrRow) {
        const token = qrRow as {
          id: string;
          checked_in_at: string | null;
        };
        const nowIso = new Date().toISOString();
        if (!token.checked_in_at) {
          const { error: checkInErr } = await supabase
            .from("event_qr_tokens" as never)
            .update({
              checked_in_at: nowIso,
              checked_in_by: actorEmail,
            } as never)
            .eq("id" as never, token.id as never);
          if (!checkInErr) {
            checkedInAt = nowIso;
          }
        } else {
          checkedInAt = token.checked_in_at;
        }
        // Tambien crear/actualizar el event_attendees (path del check-in publico).
        // FIX 2026-07-16: antes buscabamos el attendee por lead_id,
        // pero event_confirmations NO tiene lead_id. Ahora usamos
        // confirmation_id (FK existente desde migration 20260627000000)
        // o phone_normalized como fallback. El attendee puede tener
        // lead_id=null si todavia no se promovio a lead; eso es OK
        // (la columna es nullable).
        const { data: existingAtt } = await supabase
          .from("event_attendees")
          .select("id, checked_in_at")
          .eq("confirmation_id", body.confirmation_id)
          .eq("event_id", (confRow as unknown as { event_id: string }).event_id)
          .limit(1)
          .maybeSingle();
        if (existingAtt) {
          const { data: updAtt } = await supabase
            .from("event_attendees" as never)
            .update({
              checked_in_at: nowIso,
              checked_in_by: actorEmail,
            } as never)
            .eq("id" as never, (existingAtt as { id: string }).id as never)
            .select("id")
            .maybeSingle();
          if (updAtt) {
            checkedInAttendeeId = (updAtt as { id: string }).id;
          }
        } else {
          // No hay attendee previo. Crear uno nuevo linkeado a la
          // confirmation. lead_id queda null (se setea en otro flow
          // cuando el scanner publico promueve a lead).
          const { data: insAtt } = await supabase
            .from("event_attendees" as never)
            .insert({
              event_id: (confRow as unknown as { event_id: string }).event_id,
              confirmation_id: body.confirmation_id,
              name: (confRow as { name?: string | null }).name ?? "Asistente",
              email: (confRow as { email?: string | null }).email ?? null,
              phone_normalized: phone,
              source: "manual",
              checked_in_at: nowIso,
              checked_in_by: actorEmail,
            } as never)
            .select("id")
            .maybeSingle();
          if (insAtt) {
            checkedInAttendeeId = (insAtt as { id: string }).id;
          }
        }
      }
    }

    // 8. Audit log.
    try {
      await logAdminAction({
        action: "manual_payment_door",
        entity_type: "event_confirmation",
        entity_id: body.confirmation_id,
        actor_email: actorEmail,
        metadata: {
          payment_method: paymentMethod,
          amount_mxn: amountMXN,
          notes: body.notes ?? null,
          previous_payment_status: prevStatus,
          new_payment_status: "paid_manual",
          payment_id: paymentId,
          checked_in_at: checkedInAt,
          checked_in_attendee_id: checkedInAttendeeId,
        },
      });
    } catch {
      /* swallow */
    }

    infoLog("[staff/mark-paid] pago en puerta registrado", {
      confirmationId: body.confirmation_id,
      paymentId,
      paymentMethod,
      amountMXN,
      actorEmail,
      authSource,
    });

    // FIX auditoria 2026-07-15f v2 (refactor): el codigo inline de
    // email + WhatsApp se movio a
    // `@/lib/payments/notify-lead-payment-confirmed` (mismo helper que
    // el webhook de Stripe y el simulator dev usan). El mark-paid pasa
    // paymentStatusOverride="paid_manual" para que el badge del email
    // diga "pago fue registrado en puerta" (no "pago en línea se
    // confirmó").
    //
    // FIX 2026-07-16 (auditoria scanner cobro-en-puerta): antes
    // pasabamos `leadId: attendeePhone ?? eventId` (workaround del
    // bug de que event_confirmations.lead_id no existe). Eso
    // ROMPIA la notificacion: el helper hacia SELECT leads WHERE
    // id="+52..." (no UUID), no encontraba nada, y el asistente NO
    // recibia email ni WhatsApp. Ahora pasamos confirmationId
    // directo (que SI existe) y el helper hace SELECT por PK.
    const eventId = (confRow as unknown as { event_id: string }).event_id;
    try {
      const { notifyLeadPaymentConfirmed } = await import(
        "@/lib/payments/notify-lead-payment-confirmed"
      );
      await notifyLeadPaymentConfirmed({
        confirmationId: body.confirmation_id,
        eventId,
        amountTotalMXN: amountMXN,
        paymentStatusOverride: "paid_manual",
        logSource: "staff-mark-paid",
      });
    } catch (notifErr) {
      errorLog("[staff/mark-paid] notifyLead fallo (no fatal)", {
        error:
          notifErr instanceof Error
            ? notifErr.message
            : String(notifErr),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        confirmation_id: body.confirmation_id,
        payment_id: paymentId,
        payment_status: "paid_manual",
        payment_method: paymentMethod,
        amount_mxn: amountMXN,
        checked_in_at: checkedInAt,
        attendee_id: checkedInAttendeeId,
        note:
          "Pago en puerta registrado y check-in realizado. El staff NO necesita escanear el QR otra vez.",
      },
      { status: 200 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errorLog("[staff/mark-paid] error fatal", {
      error: msg,
      confirmationId: body.confirmation_id,
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
