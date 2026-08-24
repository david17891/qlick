"use server";

/**
 * Server actions del admin de eventos (Fase 4).
 *
 * Capa 3 (match manual) + Capa 4 (marcar/des-marcar revisada) viven
 * acá. Usados directamente desde `<form action={...}>` en el page.tsx
 * del admin. Recargan la página automáticamente (revalidatePath).
 *
 * Validación: cada action valida su input y devuelve un objeto
 * con `ok: boolean` y `note` para feedback al usuario.
 *
 * FIX 2026-07-03 (sesion David, admin cleanup): se agregaron
 * `deleteConfirmationAction` y `deleteAttendeeAction` para que David
 * pueda limpiar registros de prueba desde el admin (antes no habia
 * forma de hacerlo).
 */

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { markSurveyReviewed, deleteEventSurvey } from "@/lib/events/surveys-server";
import { linkAttendeeToConfirmation, deleteAttendee } from "@/lib/events/attendees-server";
import {
  deleteConfirmation,
  updateConfirmationFields,
  type ConfirmationFieldUpdate,
} from "@/lib/events/confirmations-server";
import { markWhatsAppStatus, isValidWhatsAppStatus, type WhatsAppStatus } from "@/lib/leads/whatsapp-status";
import { generateEventQrTokens, getEventQrTokens } from "@/lib/qr/event-tokens";
import { logAdminAction } from "@/lib/crm/audit-server";
import { promoteSurveyToLead } from "@/lib/events/promotion";
import { createConfirmation } from "@/lib/events/confirmations-server";
import { setEventConfirmationPaymentState } from "@/lib/events/event-registration-state";
import { registerEventCheckInPayment } from "@/lib/payments/event-checkin-payment";
import { getEventPaymentSummary } from "@/lib/payments/event-payment-summary";
import { getSignatoriesForEvent } from "@/lib/certificates/signatories";
import type { Json } from "@/types/supabase";

export interface FormState {
  ok: boolean;
  note: string;
  /** True cuando la operacion tuvo exito parcial (ej. cambio aplicado pero audit log fallo). */
  partial?: boolean;
  /** Mensaje tecnico del partial-success. UI-toast friendly. */
  warning?: string;
}

/**
 * Marca una encuesta como revisada.
 *
 * Recibe FormData con: `surveyId` (UUID), `eventId` (UUID para
 * revalidar la página).
 */
export async function markSurveyReviewedAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }

  const surveyId = formData.get("surveyId");
  const eventId = formData.get("eventId");
  if (typeof surveyId !== "string" || typeof eventId !== "string") {
    return { ok: false, note: "Faltan parámetros." };
  }

  const result = await markSurveyReviewed(surveyId, admin.email ?? null);
  revalidatePath(`/admin/eventos/${eventId}`);
  return { ok: result.ok, note: result.note };
}

/**
 * Des-marcar una encuesta (revierte el reviewed_at a NULL).
 *
 * Usado cuando el admin reviso por error o el contenido cambio.
 */
export async function unmarkSurveyReviewedAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }

  const surveyId = formData.get("surveyId");
  const eventId = formData.get("eventId");
  if (typeof surveyId !== "string" || typeof eventId !== "string") {
    return { ok: false, note: "Faltan parámetros." };
  }

  // Reutilizamos markSurveyReviewed con reviewedEmail = "" para distinguir
  // "nunca revisada" de "des-revisada". Pero necesitamos una forma de
  // distinguir. Para simplificar, llamamos una variante inline.
  // (Mejor: agregar unmarkSurveyReviewed al server lib. Lo hacemos
  //  ahora.)
  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("event_surveys")
    .update({ reviewed_at: null, reviewed_by: null })
    .eq("id", surveyId);
  if (error) {
    // eslint-disable-next-line no-console
    console.error("[_actions] unmarkSurveyReviewed falló", {
      code: error.code,
      surveyId,
    });
    return { ok: false, note: `No se pudo des-marcar (${error.code ?? "unknown"}).` };
  }
  revalidatePath(`/admin/eventos/${eventId}`);
  return { ok: true, note: "Encuesta des-marcada como revisada." };
}

/**
 * FIX 2026-07-05 (Fase 7d.1 cleanup): elimina una encuesta por ID. Solo
 * para uso admin — limpia registros duplicados que pasaron antes del
 * dedupe. NO es para uso normal; el flujo principal es "Marcar
 * revisada" o "Promover a lead".
 *
 * FormData: surveyId, eventId.
 */
export async function deleteSurveyAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const surveyId = formData.get("surveyId");
  const eventId = formData.get("eventId");
  if (typeof surveyId !== "string" || typeof eventId !== "string") {
    return { ok: false, note: "Faltan parámetros." };
  }
  if (!surveyId || !eventId) {
    return { ok: false, note: "surveyId o eventId vacíos." };
  }
  const result = await deleteEventSurvey(surveyId);
  if (result.ok) {
    revalidatePath(`/admin/eventos/${eventId}`);
  }
  return result;
}

/**
 * FIX 2026-07-05 (Fase 7d.1 cleanup): promoción manual de una encuesta a
 * lead. Reemplaza el flujo auto-promote del wizard — ahora el admin
 * decide desde esta tab Encuestas cuando una encuesta con
 * `consentToContact=true` debe promoverse.
 *
 * Reusa `promoteSurveyToLead` (Fase 4 funnel-survey) que aplica las 3
 * reglas del concept §5: lead_id existente, score, qualification.
 * Idempotente: si ya estaba promovida, devuelve ok:true con nota.
 *
 * FormData: surveyId, eventId.
 */
export async function promoteSurveyAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const surveyId = formData.get("surveyId");
  const eventId = formData.get("eventId");
  if (typeof surveyId !== "string" || typeof eventId !== "string") {
    return { ok: false, note: "Faltan parámetros." };
  }
  if (!surveyId || !eventId) {
    return { ok: false, note: "surveyId o eventId vacíos." };
  }
  const result = await promoteSurveyToLead(surveyId, {
    actorEmail: admin.email
  });
  if (result.ok) {
    revalidatePath(`/admin/eventos/${eventId}`);
    revalidatePath("/admin");
  }
  return {
    ok: result.ok,
    note: result.note
  };
}

/**
 * Match manual de un attendee con una confirmation existente.
 *
 * Caso de uso: la persona llego al evento sin haber confirmado antes
 * (walk-in). El admin la checkeo como attendee y DESPUES confirma
 * que efectivamente habia confirmado. La matchea aca.
 */
export async function linkAttendeeToConfirmationAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }

  const attendeeId = formData.get("attendeeId");
  const confirmationId = formData.get("confirmationId");
  const eventId = formData.get("eventId");
  if (
    typeof attendeeId !== "string" ||
    typeof confirmationId !== "string" ||
    typeof eventId !== "string"
  ) {
    return { ok: false, note: "Faltan parámetros." };
  }

  const result = await linkAttendeeToConfirmation(attendeeId, confirmationId);
  revalidatePath(`/admin/eventos/${eventId}`);
  return { ok: result.ok, note: result.note };
}

/**
 * Cambia el estado de WhatsApp de un lead. Loggea el cambio en
 * `lead_whatsapp_log` (audit append-only).
 *
 * FormData: leadId, newStatus, eventId (opcional, para trazabilidad),
 * messagePreview (opcional, primeros 200 chars del mensaje enviado).
 */
export async function markWhatsAppStatusAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }

  const leadId = formData.get("leadId");
  const newStatus = formData.get("newStatus");
  const eventId = formData.get("eventId");
  const messagePreview = formData.get("messagePreview");
  if (typeof leadId !== "string" || typeof newStatus !== "string") {
    return { ok: false, note: "Faltan leadId o newStatus." };
  }
  if (!isValidWhatsAppStatus(newStatus)) {
    return { ok: false, note: `Estado invalido: ${newStatus}.` };
  }

  const result = await markWhatsAppStatus({
    leadId,
    newStatus: newStatus as WhatsAppStatus,
    actorEmail: admin.email ?? null,
    eventId: typeof eventId === "string" && eventId ? eventId : null,
    messagePreview:
      typeof messagePreview === "string" && messagePreview
        ? messagePreview.slice(0, 200)
        : null,
  });
  if (typeof eventId === "string" && eventId) {
    revalidatePath(`/admin/eventos/${eventId}`);
  }
  return {
    ok: result.ok,
    note: result.note,
    // FIX 2026-07-07 (audit fase revision 2): surface partial-success al admin
    // cuando el cambio de estado persistio pero el audit log fallo.
    partial: result.partial,
    warning: result.warning,
  };
}

// ─────────────────────────────────────────────────────────────
// QR tokens para check-in en puerta (Sub-bloque D / Fase 6 Hito C)
// ─────────────────────────────────────────────────────────────

/**
 * Genera (o reutiliza) tokens QR para todos los confirmados del evento.
 *
 * Devuelve un payload con la lista de tokens + QRs en data URL. La
 * server action devuelve `{ok, note, csv}` — el `csv` se usa para que
 * el admin descargue un CSV imprimible con las URLs (cada QR se imprime
 * físicamente y se pega en la acreditación del asistente).
 *
 * FormData esperado:
 *   - eventId: string (UUID)
 *
 * Re-llamar la action es idempotente: si ya hay tokens activos (no
 * expirados, no checkeados) para el (event_id, phone), los reutiliza.
 */
export async function generateQrTokensAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState & { csv?: string; count?: number; created?: number }> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const eventId = formData.get("eventId");
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }

  const result = await generateEventQrTokens({ eventId });
  if (!result.ok) {
    return { ok: false, note: result.note };
  }

  // Audit log del admin action.
  await logAdminAction({
    actor_email: admin.email ?? "system@qlick",
    action: "event_qr_tokens_generate",
    entity_type: "event",
    entity_id: eventId,
    metadata: {
      total: result.totalAttempted,
      created: result.newlyCreated,
      alreadyCheckedIn: result.alreadyCheckedIn,
    },
  });

  // CSV descargable: nombre, telefono, email, url, qr_data_url.
  const header = "name,phone,email,url,qr_data_url";
  const rows = result.tokens.map((t) => {
    const escapeCsv = (s: string): string => {
      // CSV simple: si contiene coma, comilla o salto de línea, encerrar en comillas.
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    return [
      escapeCsv(t.attendeeName),
      escapeCsv(t.attendeePhone ?? ""),
      escapeCsv(t.attendeeEmail ?? ""),
      escapeCsv(t.url),
      escapeCsv(t.qrDataUrl),
    ].join(",");
  });
  const csv = [header, ...rows].join("\n");

  revalidatePath(`/admin/eventos/${eventId}`);
  return {
    ok: true,
    note: result.note,
    csv,
    count: result.tokens.length,
    created: result.newlyCreated,
  };
}

/**
 * Lista los tokens QR ya emitidos para el evento (sin generar nuevos).
 * Útil para re-imprimir QRs después.
 */
export async function listEventQrTokensAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState & { csv?: string; count?: number }> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const eventId = formData.get("eventId");
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }
  const result = await getEventQrTokens(eventId);
  if (!result.ok) {
    return { ok: false, note: result.note };
  }
  const header = "name,phone,email,url,qr_data_url,checked_in_at";
  const rows = result.tokens.map((t) => {
    const escapeCsv = (s: string): string =>
      /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    return [
      escapeCsv(t.attendeeName),
      escapeCsv(t.attendeePhone ?? ""),
      escapeCsv(t.attendeeEmail ?? ""),
      escapeCsv(t.url),
      escapeCsv(t.qrDataUrl),
      escapeCsv(t.checkedInAt ?? ""),
    ].join(",");
  });
  const csv = [header, ...rows].join("\n");
  return {
    ok: true,
    note: result.note,
    csv,
    count: result.tokens.length,
  };
}

/**
 * Check-in manual de un asistente (búsqueda por nombre/email/phone).
 *
 * Si el asistente ya existe en `event_attendees` para este evento,
 * solo marcamos `checked_in_at`. Si NO existe, lo creamos al vuelo
 * (walk-in).
 *
 * FormData esperado:
 *   - eventId: string (UUID)
 *   - q: string (nombre/email/phone a buscar)
 *   - attendeeId?: string (opcional: si ya lo eligió del dropdown)
 */
export async function manualCheckInAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const eventId = formData.get("eventId");
  const query = formData.get("q");
  const attendeeId = formData.get("attendeeId");
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { data: eventForManualCheckIn } = await supabase
    .from("events")
    .select("price_mxn")
    .eq("id", eventId)
    .maybeSingle();
  if (Number((eventForManualCheckIn as { price_mxn?: number | string | null } | null)?.price_mxn ?? 0) > 0) {
    return {
      ok: false,
      note: "Para eventos de pago usa Check-in rápido: permite cobrar el saldo, registrar una cortesía o usar un pago liquidado.",
    };
  }

  // Caso 1: el admin ya eligió el attendeeId del dropdown.
  if (typeof attendeeId === "string" && attendeeId) {
    const { error } = await supabase
      .from("event_attendees")
      .update({
        checked_in_at: nowIso,
        checked_in_by: admin.email ?? null,
      })
      .eq("id", attendeeId);
    if (error) {
      return { ok: false, note: `No se pudo checkear (${error.code ?? "?"}).` };
    }
    await logAdminAction({
      actor_email: admin.email ?? "system@qlick",
      action: "check_in_manual",
      entity_type: "event_attendee",
      entity_id: attendeeId,
      metadata: { eventId },
    });
    revalidatePath(`/admin/eventos/${eventId}`);
    return { ok: true, note: "Check-in manual registrado." };
  }

  // Caso 2: el admin tipeó nombre/email/phone. Buscamos primero.
  if (typeof query !== "string" || !query.trim()) {
    return { ok: false, note: "Falta query de búsqueda." };
  }
  const q = query.trim();
  const { findConfirmationByEmailOrPhone } = await import(
    "@/lib/events/confirmations-server"
  );
  // 1. Buscar confirmation primero.
  const confirmation = await findConfirmationByEmailOrPhone(eventId, q, q);
  if (confirmation) {
    // Upsert attendee con confirmationId + check-in.
    const { createAttendee } = await import(
      "@/lib/events/attendees-server"
    );
    const result = await createAttendee({
      eventId,
      confirmationId: confirmation.id,
      name: confirmation.name,
      email: confirmation.email ?? null,
      phoneNormalized: confirmation.phoneNormalized ?? null,
      source: "check_in",
      checkedInBy: admin.email ?? null,
    });
    if (!result.ok && !result.persisted) {
      return { ok: false, note: result.note };
    }
    // Si el upsert no creó (ya existía), forzamos el UPDATE de check-in.
    if (!result.created && result.attendee) {
      await supabase
        .from("event_attendees")
        .update({
          checked_in_at: nowIso,
          checked_in_by: admin.email ?? null,
        })
        .eq("id", result.attendee.id);
    }
    await logAdminAction({
      actor_email: admin.email ?? "system@qlick",
      action: "check_in_manual",
      entity_type: "event_confirmation",
      entity_id: confirmation.id,
      metadata: { eventId, query: q },
    });
    revalidatePath(`/admin/eventos/${eventId}`);
    return {
      ok: true,
      note: `Check-in de ${confirmation.name} registrado.`,
    };
  }

  // 2. Walk-in: no hay confirmation. Creamos attendee crudo.
  const { createAttendee } = await import("@/lib/events/attendees-server");
  const result = await createAttendee({
    eventId,
    confirmationId: null,
    name: q, // usamos el query como name (el admin lo corrige después si quiere)
    email: null,
    phoneNormalized: null,
    source: "check_in",
    checkedInBy: admin.email ?? null,
  });
  if (!result.ok && !result.persisted) {
    return { ok: false, note: result.note };
  }
  await logAdminAction({
    actor_email: admin.email ?? "system@qlick",
    action: "check_in_manual",
    entity_type: "event_attendee",
    entity_id: result.attendee?.id ?? null,
    metadata: { eventId, walkIn: true, query: q },
  });
  revalidatePath(`/admin/eventos/${eventId}`);
  return { ok: true, note: `Walk-in "${q}" registrado como asistente.` };
}

/**
 * Check-in rapido de puerta: busca un confirmado por nombre/email/telefono,
 * permite cobrarlo como efectivo en puerta y deja el attendee listo para la
 * pestaña Asistentes en una sola operacion de staff/admin.
 *
 * A diferencia del action historico `manualCheckInAction`, este flujo tambien
 * acepta un walk-in solo con nombre. En eventos de pago no permite registrar
 * la entrada si el pago sigue pendiente; marcar "pagado" crea el registro
 * financiero en `event_payments` y actualiza la confirmation antes de crear
 * el attendee.
 */
export async function quickManualCheckInAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<
  FormState & {
    attendeeId?: string;
    confirmationId?: string;
    paymentStatus?: string;
  }
> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, note: "No autenticado como admin." };

  const eventId = formData.get("eventId");
  const nameInput = formData.get("name");
  const confirmationIdInput = formData.get("confirmationId");
  const paymentModeInput = formData.get("paymentMode");
  const legacyPaid = formData.get("paid") === "on" || formData.get("paid") === "true";
  const paymentMode =
    paymentModeInput === "cash" ||
    paymentModeInput === "waive" ||
    paymentModeInput === "existing"
      ? paymentModeInput
      : legacyPaid
        ? "cash"
        : "existing";
  const paymentAmountInput = formData.get("paymentAmount");
  const requestedPaymentAmount =
    typeof paymentAmountInput === "string" && paymentAmountInput.trim()
      ? Number(paymentAmountInput)
      : Number.NaN;
  const waiverReason =
    typeof formData.get("waiverReason") === "string"
      ? String(formData.get("waiverReason")).trim()
      : "";
  const idempotencyKey =
    typeof formData.get("idempotencyKey") === "string"
      ? String(formData.get("idempotencyKey")).trim()
      : "";
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }
  if (typeof nameInput !== "string" || nameInput.trim().length < 2) {
    return { ok: false, note: "Escribe un nombre de al menos 2 caracteres." };
  }

  const cleanName = nameInput.trim().replace(/\s+/g, " ");
  const selectedConfirmationId =
    typeof confirmationIdInput === "string" && confirmationIdInput
      ? confirmationIdInput
      : null;
  const supabase = (await import("@/lib/supabase/admin")).createSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { data: eventRow, error: eventError } = await supabase
    .from("events")
    .select("price_mxn")
    .eq("id", eventId)
    .maybeSingle();
  if (eventError || !eventRow) {
    return { ok: false, note: "No se encontró el evento." };
  }
  const eventPriceMXN = Number(
    (eventRow as { price_mxn?: number | string | null }).price_mxn ?? 0,
  );
  const isPaidEvent = eventPriceMXN > 0;

  type ConfirmationRow = {
    id: string;
    event_id: string;
    name: string;
    email: string | null;
    phone_normalized: string | null;
    payment_status?: string | null;
  };
  let confirmation: ConfirmationRow | null = null;

  if (selectedConfirmationId) {
    const { data, error } = await supabase
      .from("event_confirmations")
      .select("id, event_id, name, email, phone_normalized, payment_status")
      .eq("id", selectedConfirmationId)
      .eq("event_id", eventId)
      .maybeSingle();
    if (error || !data) {
      return { ok: false, note: "El registrado seleccionado ya no está disponible." };
    }
    confirmation = data as unknown as ConfirmationRow;
  } else {
    // Búsqueda server-side para no confiar solo en la lista que recibió el
    // navegador. Se combinan los tres campos y se prioriza el nombre exacto.
    const pattern = `%${cleanName}%`;
    const [byName, byEmail, byPhone] = await Promise.all([
      supabase
        .from("event_confirmations")
        .select("id, event_id, name, email, phone_normalized, payment_status")
        .eq("event_id", eventId)
        .ilike("name", pattern)
        .limit(10),
      supabase
        .from("event_confirmations")
        .select("id, event_id, name, email, phone_normalized, payment_status")
        .eq("event_id", eventId)
        .ilike("email", pattern)
        .limit(10),
      supabase
        .from("event_confirmations")
        .select("id, event_id, name, email, phone_normalized, payment_status")
        .eq("event_id", eventId)
        .ilike("phone_normalized", pattern)
        .limit(10),
    ]);
    const candidates = new Map<string, ConfirmationRow>();
    for (const row of [
      ...(byName.data ?? []),
      ...(byEmail.data ?? []),
      ...(byPhone.data ?? []),
    ]) {
      candidates.set(row.id, row as unknown as ConfirmationRow);
    }
    const normalizedName = cleanName.toLocaleLowerCase();
    confirmation =
      Array.from(candidates.values()).find(
        (row) => row.name.trim().toLocaleLowerCase() === normalizedName,
      ) ?? Array.from(candidates.values())[0] ?? null;
  }

  if (confirmation?.payment_status === "revoked") {
    return { ok: false, note: "Este registro tiene el pago revocado y no puede entrar." };
  }

  // Un pago o una cortesía de un evento con costo siempre quedan ligados a
  // una confirmación exacta. Un evento gratuito conserva el walk-in simple.
  if (!confirmation && isPaidEvent && (paymentMode === "cash" || paymentMode === "waive")) {
    const created = await createConfirmation({
      eventId,
      name: cleanName,
      source: "manual",
    });
    if (!created.ok || !created.confirmation) {
      return { ok: false, note: created.note || "No se pudo registrar la persona." };
    }
    confirmation = {
      id: created.confirmation.id,
      event_id: eventId,
      name: created.confirmation.name,
      email: created.confirmation.email ?? null,
      phone_normalized: created.confirmation.phoneNormalized ?? null,
      payment_status: created.confirmation.paymentStatus ?? "pending",
    };
  }

  let paymentSummary = confirmation
    ? await getEventPaymentSummary(supabase, eventId, confirmation.id)
    : null;
  let paymentStatus = paymentSummary?.status ?? (isPaidEvent ? "pending" : "not_required");
  let paymentScope = paymentSummary?.scope ?? "individual";
  let registeredPaymentAmount = 0;

  if (isPaidEvent && paymentMode === "existing") {
    const canEnter =
        paymentSummary?.status === "paid" ||
        paymentSummary?.status === "not_required";
    if (!confirmation || !canEnter) {
      return {
        ok: false,
        note: "El registro sigue pendiente. Cobra el saldo o marca una cortesía con motivo.",
      };
    }
  }

  if (isPaidEvent && paymentMode === "waive") {
    if (!confirmation) {
      return { ok: false, note: "No se pudo crear la confirmación para la cortesía." };
    }
    if (waiverReason.length < 5) {
      return { ok: false, note: "Escribe el motivo de la beca o cortesía." };
    }
    if (
      !paymentSummary ||
      paymentSummary.scope === "promotion" ||
      paymentSummary.scope === "group" ||
      paymentSummary.scope === "ambiguous" ||
      paymentSummary.paidMxn > 0
    ) {
      return {
        ok: false,
        note: "No se puede convertir en cortesía un registro con pago o saldo compartido.",
      };
    }
    const stateResult = await setEventConfirmationPaymentState(supabase, {
      confirmationId: confirmation.id,
      paymentStatus: "not_required",
    });
    if (!stateResult.ok) {
      return { ok: false, note: stateResult.error ?? "No se pudo registrar la cortesía." };
    }
    try {
      await logAdminAction({
        actor_email: admin.email ?? "admin@qlick",
        action: "event_payment_waived_at_check_in",
        entity_type: "event_confirmation",
        entity_id: confirmation.id,
        metadata: { eventId, reason: waiverReason },
        before: { payment_status: confirmation.payment_status ?? null },
        after: { payment_status: "not_required" },
      });
    } catch {
      // La cortesía ya fue persistida; un fallo del log no debe duplicar el intento.
    }
    paymentSummary = await getEventPaymentSummary(supabase, eventId, confirmation.id);
    paymentStatus = "not_required";
    paymentScope = "waived";
  }

  if (isPaidEvent && paymentMode === "cash") {
    if (!confirmation || !paymentSummary) {
      return { ok: false, note: "No se pudo resolver el saldo del registro." };
    }
    if (paymentSummary.status === "ambiguous" || paymentSummary.scope === "ambiguous") {
      return {
        ok: false,
        note: "Este registro pertenece a más de un saldo. Concílialo antes de cobrar.",
      };
    }
    if (paymentSummary.status === "revoked" || paymentSummary.status === "not_required") {
      return { ok: false, note: "Este registro no admite un cobro en su estado actual." };
    }
    if (!Number.isFinite(requestedPaymentAmount) || requestedPaymentAmount <= 0) {
      return { ok: false, note: "Indica un monto recibido mayor que cero." };
    }
    if (requestedPaymentAmount > paymentSummary.balanceDueMxn) {
      return {
        ok: false,
        note: `El saldo pendiente es de ${paymentSummary.balanceDueMxn.toLocaleString("es-MX")} MXN.`,
      };
    }
    if (idempotencyKey.length < 16) {
      return { ok: false, note: "No se pudo identificar el intento de cobro. Recarga e intenta de nuevo." };
    }

    const paymentResult = await registerEventCheckInPayment({
      supabase,
      eventId,
      confirmationId: confirmation.id,
      amountMxn: requestedPaymentAmount,
      actorEmail: admin.email ?? "admin@qlick",
      idempotencyKey,
      notes: "Cobro en check-in rápido manual",
    });
    if (!paymentResult.ok) {
      const note = paymentResult.error?.includes("exceeds the remaining balance")
        ? "El monto supera el saldo pendiente. Recarga la vista y verifica el ledger."
        : paymentResult.error?.includes("ambiguous shared payment scope")
          ? "El registro tiene más de un saldo compartido y requiere conciliación."
          : "No se pudo registrar el cobro de forma atómica.";
      return { ok: false, note };
    }

    registeredPaymentAmount = requestedPaymentAmount;
    // The RPC response is the authoritative result of the committed payment.
    // A post-write read may fail transiently; never turn a successful ledger
    // mutation into an unhandled action error or reinterpret it as unpaid.
    paymentStatus = paymentResult.status;
    paymentScope = paymentResult.scope;
    try {
      paymentSummary = await getEventPaymentSummary(supabase, eventId, confirmation.id);
    } catch {
      paymentSummary = null;
    }

    // A partial payment is recorded, but it does not create attendance or
    // access. The remaining balance must be collected before entry.
    if (paymentStatus !== "paid") {
      revalidatePath(`/admin/eventos/${eventId}`);
      return {
        ok: true,
        confirmationId: confirmation.id,
        paymentStatus,
        note: `Pago parcial de ${requestedPaymentAmount.toLocaleString("es-MX")} MXN registrado. Saldo pendiente: ${(paymentSummary?.balanceDueMxn ?? paymentResult.balanceDueMxn).toLocaleString("es-MX")} MXN. No se registró el check-in.`,
      };
    }

    // Mantiene el comportamiento previo de entrega de pase sin hacer que un
    // fallo de correo revierta el pago financiero ya confirmado.
    try {
      if (paymentResult.scope === "promotion" && paymentResult.scopeId) {
        const { data: promoOrder } = await supabase
          .from("event_promo_orders" as never)
          .select("primary_confirmation_id")
          .eq("id" as never, paymentResult.scopeId as never)
          .maybeSingle();
        const primaryConfirmationId = (promoOrder as { primary_confirmation_id?: string } | null)
          ?.primary_confirmation_id;
        if (primaryConfirmationId) {
          const { createSharedPromoQr } = await import("@/lib/events/promo-orders-server");
          await createSharedPromoQr({
            orderId: paymentResult.scopeId,
            eventId,
            primaryConfirmationId,
          });
        }
      } else {
        const [{ getEventById }, { sendQrPassForConfirmation }] = await Promise.all([
          import("@/lib/events/events-server"),
          import("@/lib/email/event-qr-pass"),
        ]);
        const event = await getEventById(eventId);
        if (event) {
          await sendQrPassForConfirmation({
            confirmationId: confirmation.id,
            event,
            skipIfAlreadySent: true,
          });
        }
      }
    } catch {
      // Pago y saldo son la fuente de verdad. La entrega queda reintentable.
    }
  }

  const attendeeBase = {
    event_id: eventId,
    confirmation_id: confirmation?.id ?? null,
    name: confirmation?.name?.trim() || cleanName,
    email: confirmation?.email ?? null,
    phone_normalized: confirmation?.phone_normalized ?? null,
    checked_in_at: nowIso,
    checked_in_by: admin.email ?? null,
    source: "manual" as const,
  };

  // Reutilizamos un attendee linkeado, o un walk-in manual del mismo nombre,
  // para que un doble click no genere dos filas cuando no hay contacto.
  const existingQueries = confirmation
    ? [
        supabase
          .from("event_attendees")
          .select("id")
          .eq("event_id", eventId)
          .eq("confirmation_id", confirmation.id)
          .limit(1),
        confirmation.phone_normalized
          ? supabase
              .from("event_attendees")
              .select("id, confirmation_id")
              .eq("event_id", eventId)
              .eq("phone_normalized", confirmation.phone_normalized)
              .is("confirmation_id", null)
              .limit(1)
          : Promise.resolve({ data: [], error: null }),
      ]
    : [
        supabase
          .from("event_attendees")
          .select("id")
          .eq("event_id", eventId)
          .is("confirmation_id", null)
          .ilike("name", cleanName)
          .limit(1),
      ];
  const existingResults = await Promise.all(existingQueries);
  const existingId = (existingResults.flatMap((result) => result.data ?? [])[0] as { id?: string } | undefined)?.id;

  let attendeeId = existingId ?? null;
  if (attendeeId) {
    const { error } = await supabase
      .from("event_attendees")
      .update(attendeeBase)
      .eq("id", attendeeId);
    if (error) {
      return { ok: false, note: `No se pudo actualizar el asistente (${error.code ?? "?"}).` };
    }
  } else {
    const { data, error } = await supabase
      .from("event_attendees")
      .insert(attendeeBase)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      return { ok: false, note: `No se pudo crear el asistente (${error?.code ?? "?"}).` };
    }
    attendeeId = (data as { id: string }).id;
  }

  try {
    await logAdminAction({
      actor_email: admin.email ?? "admin@qlick",
      action: "check_in_quick_manual",
      entity_type: "event_attendee",
      entity_id: attendeeId,
      metadata: {
        eventId,
        confirmationId: confirmation?.id ?? null,
        name: attendeeBase.name,
        paymentMode,
        registeredPaymentAmount,
        paymentScope,
        paymentStatus,
      },
    });
  } catch {
    // El attendee y el pago ya son la fuente de verdad; el audit es secundario.
  }

  revalidatePath(`/admin/eventos/${eventId}`);
  return {
    ok: true,
    attendeeId: attendeeId ?? undefined,
    confirmationId: confirmation?.id,
    paymentStatus,
    note:
      paymentMode === "cash" && registeredPaymentAmount > 0
        ? `Check-in de ${attendeeBase.name} y cobro de ${registeredPaymentAmount.toLocaleString("es-MX")} MXN registrados. Saldo: ${(paymentSummary?.balanceDueMxn ?? 0).toLocaleString("es-MX")} MXN.`
        : paymentMode === "waive"
          ? `Check-in de ${attendeeBase.name} registrado como beca o cortesía.`
          : `Check-in rápido de ${attendeeBase.name} registrado en Asistentes.`,
  };
}

// ─────────────────────────────────────────────────────────────
// Delete (FIX 2026-07-03 admin cleanup)
// ─────────────────────────────────────────────────────────────

/**
 * Elimina un asistente (event_attendee) por ID.
 *
 * IMPORTANTE: NO elimina el event_qr_tokens asociado. El QR queda
 * huérfano (sin attendee matcheado). Si querés limpiar tambien el
 * QR, primero borra el confirmado asociado (que si cascade-elimina
 * los QR del mismo phone).
 *
 * FormData: attendeeId, eventId.
 */
export async function deleteAttendeeAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const attendeeId = formData.get("attendeeId");
  const eventId = formData.get("eventId");
  if (typeof attendeeId !== "string" || !attendeeId) {
    return { ok: false, note: "Falta attendeeId." };
  }
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }
  const result = await deleteAttendee(attendeeId);
  if (result.ok) {
    revalidatePath(`/admin/eventos/${eventId}`);
  }
  return result;
}

/**
 * Elimina una confirmación (event_confirmation) por ID.
 *
 * Side effects:
 *   - Cascade-delete: borra los event_qr_tokens del mismo
 *     (event_id, phone_normalized) — son los pases generados para
 *     esta persona via el bot de WhatsApp.
 *   - NO borra event_attendees (la constraint es ON DELETE SET NULL
 *     en confirmation_id, los asistentes quedan con confirmation_id=NULL).
 *
 * FormData: confirmationId, eventId.
 */
export async function deleteConfirmationAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const confirmationId = formData.get("confirmationId");
  const eventId = formData.get("eventId");
  if (typeof confirmationId !== "string" || !confirmationId) {
    return { ok: false, note: "Falta confirmationId." };
  }
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }
  const result = await deleteConfirmation(confirmationId);
  if (result.ok) {
    revalidatePath(`/admin/eventos/${eventId}`);
  }
  return { ok: result.ok, note: result.note };
}

/**
 * FIX 2026-07-08 (sesión David "registrados sin nombre/correo/teléfono"):
 * Edita campos de un confirmado (name/email/phone) desde la vista
 * `/admin/eventos/[id]?tab=confirmations`.
 *
 * Mismas reglas de validación que `updateLeadFields` del CRM global
 * (consistencia entre los dos puntos de entrada):
 *   - name: 1-100 chars.
 *   - email: formato RFC-lite, lowercase, embebido se extrae.
 *   - phone: normalizado a E.164 via `normalizePhone`.
 *
 * Side-effects automáticos (best-effort):
 *   - Si cambió email/phone, re-mapea el QR token asociado
 *     (event_qr_tokens) para que "Reenviar email" use los datos nuevos.
 *   - Audit log con before/after JSONB (action='event_confirmation_edit').
 *
 * FormData: confirmationId, eventId, name?, email?, phone?.
 * `revalidatePath` se llama SOLO si la operación tuvo éxito (no
 * re-fetcheamos la página si falló).
 */
export async function editConfirmationAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const confirmationId = formData.get("confirmationId");
  const eventId = formData.get("eventId");
  if (typeof confirmationId !== "string" || !confirmationId) {
    return { ok: false, note: "Falta confirmationId." };
  }
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }

  // Build patch solo con los campos que llegaron en el form.
  const fields: ConfirmationFieldUpdate = {};
  const nameRaw = formData.get("name");
  if (typeof nameRaw === "string" && nameRaw.length > 0) fields.name = nameRaw;
  const emailRaw = formData.get("email");
  if (typeof emailRaw === "string") fields.email = emailRaw;
  const phoneRaw = formData.get("phone");
  if (typeof phoneRaw === "string") fields.phone = phoneRaw;

  if (Object.keys(fields).length === 0) {
    return { ok: false, note: "Patch vacío." };
  }

  const result = await updateConfirmationFields(
    confirmationId,
    fields,
    admin.email ?? "admin@qlick",
  );
  if (result.ok) {
    revalidatePath(`/admin/eventos/${eventId}`);
  }
  return { ok: result.ok, note: result.note ?? "Sin nota del servidor." };
}

// ─────────────────────────────────────────────────────────────
// Sprint cierre-eventos-virtuales (2026-07-11)
// Disparar envío del link de encuesta post-evento a TODOS los
// confirmados de un evento. Server action invocada desde el botón
// "📨 Enviar link de encuesta" en el toolbar del tab Confirmados.
// ─────────────────────────────────────────────────────────────

/**
 * Dispara el envío del link de encuesta post-evento a todos los
 * confirmados del evento. La lógica de orquestación vive en
 * `src/lib/events/send-survey-link.ts`; esta action solo valida
 * auth + revalida la página.
 *
 * FormData: eventId.
 *
 * Idempotente a nivel de TOKEN (no duplica `event_survey_tokens`).
 * Re-enviar el email es esperado — el admin decide cuándo.
 */
export async function sendSurveyLinkToAllConfirmationsAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<
  FormState & {
    sent?: number;
    failed?: number;
    skipped?: number;
    total?: number;
    /**
     * FIX 2026-07-11 (Gap #3): desglose por confirmado. Solo se devuelve
     * si el orquestador lo expone — útil para que el admin vea los
     * `waLink` pre-armados (los que tiene que mandar manual) y los
     * errores individuales.
     */
    items?: Array<{
      confirmationId: string;
      attendeeName: string;
      email: string | null;
      phoneNormalized: string | null;
      channel: "email" | "whatsapp" | "none";
      sent: boolean;
      note: string;
      surveyUrl: string | null;
      waLink: string | null;
    }>;
  }
> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autenticado como admin." };
  }
  const eventId = formData.get("eventId");
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }

  // Import dinámico: el orquestador trae deps pesadas (Brevo client)
  // que no queremos en el bundle del route handler si nunca se usa.
  const { sendSurveyLinkToAllConfirmations } = await import(
    "@/lib/events/send-survey-link"
  );

  const result = await sendSurveyLinkToAllConfirmations({
    eventId,
    actorEmail: admin.email ?? "admin@qlick",
  });

  // Solo revalidamos si hubo al menos un envío o un cambio de estado.
  if (result.ok && (result.sent > 0 || result.failed > 0)) {
    revalidatePath(`/admin/eventos/${eventId}`);
  }

  return {
    ok: result.ok,
    note: result.note,
    sent: result.sent,
    failed: result.failed,
    skipped: result.skipped,
    total: result.total,
    // FIX 2026-07-11 (Gap #3): el orquestador ya devuelve items. Los
    // exponemos al cliente para que el admin vea los waLinks de los
    // confirmados con phone sin email (los que tiene que mandar manual).
    items: result.items,
  };
}

// ─────────────────────────────────────────────────────────────
// Certificados (Sprint Concept C 2026-07-08, Nivel 1: emision manual
// desde el panel admin). El admin hace click en "Emitir cert" al lado
// de cada asistente con check-in, y esta action crea la fila en
// `event_certificates` con folio auto-generado + metadata snapshot.
// ─────────────────────────────────────────────────────────────

/**
 * Emite un certificado de asistencia para un attendee.
 *
 * Sprint Concept C — Nivel 1.
 *
 * Validaciones:
 *   - Admin autenticado.
 *   - Attendee existe, pertenece al evento, tiene check-in, tiene nombre
 *     real (no placeholder).
 *   - No hay ya un cert emitido para este attendee (idempotencia: si ya
 *     existe, devuelve ok:true con `alreadyIssued: true` para que el
 *     admin pueda reusar el folio).
 *
 * Metadata snapshot guardado en `event_certificates.metadata`:
 *   - attendeeName, eventTitle, eventLocation, instructorName,
 *     instructorTitle, reason.
 *
 * FormData: attendeeId, eventId.
 *
 * Devuelve FormState extendido con `folio?: string` (para que la UI
 * pueda confirmar y refrescar la lista).
 */
export async function issueCertificateAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState & { folio?: string; alreadyIssued?: boolean }> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, note: "No autorizado." };
  }
  const attendeeId = formData.get("attendeeId");
  const eventId = formData.get("eventId");
  if (typeof attendeeId !== "string" || !attendeeId) {
    return { ok: false, note: "Falta attendeeId." };
  }
  if (typeof eventId !== "string" || !eventId) {
    return { ok: false, note: "Falta eventId." };
  }

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const { generateFolio } = await import("@/lib/certificates/folio");
  const supabase = createSupabaseAdminClient();

  // 1. Cargar attendee (con check-in y nombre real).
  const { data: att, error: attErr } = await supabase
    .from("event_attendees")
    .select("id, event_id, name, email, checked_in_at")
    .eq("id", attendeeId)
    .maybeSingle();
  if (attErr) {
    return { ok: false, note: `No se pudo cargar attendee (${attErr.code ?? "?"}).` };
  }
  if (!att) {
    return { ok: false, note: "Attendee no existe." };
  }
  if (att.event_id !== eventId) {
    return { ok: false, note: "Attendee no pertenece a este evento." };
  }
  if (!att.checked_in_at) {
    return { ok: false, note: "El attendee aun no hizo check-in." };
  }
  if (!att.name || att.name.trim().length < 2) {
    return { ok: false, note: "Attendee sin nombre real; no se puede emitir cert." };
  }

  // 2. Verificar si ya hay cert emitido (idempotencia).
  const { data: existing } = await (supabase as unknown as {
    from: (t: string) => {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          eq: (col: string, val: string) => {
            maybeSingle: () => Promise<{ data: { folio: string } | null; error: unknown }>;
          };
        };
      };
    };
  })
    .from("event_certificates")
    .select("folio")
    .eq("attendee_id", attendeeId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (existing) {
    revalidatePath(`/admin/eventos/${eventId}`);
    return {
      ok: true,
      note: `Cert ya emitido (folio ${existing.folio}).`,
      folio: existing.folio,
      alreadyIssued: true,
    };
  }

  // 3. Cargar evento para metadata snapshot.
  const { data: ev } = await supabase
    .from("events")
    .select("title, slug, location")
    .eq("id", eventId)
    .maybeSingle();
  const eventTitle = (ev as { title: string } | null)?.title ?? "Evento";
  const eventLocation =
    (ev as { location: string | null } | null)?.location ?? "Por confirmar";
  const eventSlug = (ev as { slug: string | null } | null)?.slug ?? null;

  // 4. Generar folio unico (hasta 5 intentos si colisiona con UNIQUE).
  let folio = "";
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    folio = generateFolio();
    const { error: insertErr } = await (supabase as unknown as {
      from: (t: string) => {
        insert: (row: Record<string, unknown>) => {
          select: (cols: string) => {
            maybeSingle: () => Promise<{ data: unknown; error: unknown }>;
          };
        };
      };
    })
      .from("event_certificates")
      .insert({
        folio,
        event_id: eventId,
        attendee_id: attendeeId,
        template_variant: "concept-c",
        issued_at: new Date().toISOString(),
        metadata: {
          attendeeName: att.name,
          eventTitle,
          eventLocation,
          instructorName: "Paul Velasquez",
          instructorTitle: "Ponente",
          signatories: getSignatoriesForEvent(eventSlug),
          reason:
            "por haber completado satisfactoriamente el programa de marketing digital e inteligencia artificial, demostrando dominio de estrategias, herramientas y metodologias de alto impacto.",
        },
      })
      .select("folio")
      .maybeSingle();
    if (!insertErr) break;
    lastErr = insertErr;
  }

  if (!folio || lastErr) {
    return { ok: false, note: "No se pudo generar folio unico." };
  }

  // 5. Audit log.
  await logAdminAction({
    actor_email: admin.email ?? "system@qlick",
    action: "issue_certificate",
    entity_type: "event_attendee",
    entity_id: attendeeId,
    metadata: { eventId, folio },
  });

  revalidatePath(`/admin/eventos/${eventId}`);
  return {
    ok: true,
    note: `Cert emitido: folio ${folio}.`,
    folio,
    alreadyIssued: false,
  };
}

// ---------------------------------------------------------------------------
// Sprint v0.9.2 Cert Email — batch "Mandar certs a todos"
// ---------------------------------------------------------------------------

/**
 * Tipos auxiliares para el batch de certs.
 */
export interface BatchCertificateRow {
  attendeeId: string;
  attendeeName: string;
  attendeeEmail: string | null;
  attendeePhone: string | null;
  folio: string | null;
  certStatus: "already_issued" | "needs_issue" | "skipped_no_name";
}

export interface BatchCertificatePreview {
  totalCheckedIn: number;
  toEmail: BatchCertificateRow[];
  toWhatsApp: BatchCertificateRow[];
  skipped: BatchCertificateRow[];
  emailSubjectTemplate: string;
}

/**
 * Preview del batch: lista de attendees que se procesarian en un envio
 * batch, agrupados por canal (email / WhatsApp / skipped).
 *
 * Sprint v0.9.2 Cert Email (2026-07-08): permite a David revisar antes
 * de confirmar el envio real.
 *
 * - `toEmail`: attendees con email → emiten cert (si falta) + mandan email.
 * - `toWhatsApp`: attendees sin email pero con telefono → David usa el
 *   fallback `wa.me` para mandar manualmente por web.whatsapp.com.
 * - `skipped`: attendees sin nombre real (placeholder) o sin contacto
 *   → no se procesan en este batch.
 */
export async function getCertificateBatchPreviewAction(
  eventId: string,
): Promise<{ ok: true; preview: BatchCertificatePreview } | { ok: false; note: string }> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, note: "No autorizado." };

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createSupabaseAdminClient();

  // 1. Attendees con check-in (mismo filtro que CheckInTab.tsx).
  const { data: attendees, error: attErr } = await supabase
    .from("event_attendees")
    .select("id, name, email, phone_normalized, checked_in_at")
    .eq("event_id", eventId)
    .not("checked_in_at", "is", null);
  if (attErr) {
    return { ok: false, note: `No se pudieron cargar attendees (${attErr.code ?? "?"}).` };
  }

  // 2. Event title para preview del subject.
  const { data: event } = await supabase
    .from("events")
    .select("title")
    .eq("id", eventId)
    .maybeSingle();
  const eventTitle = event?.title ?? "el evento";

  // 3. Folios existentes para este evento (mapa attendee_id → folio).
  const { data: certs } = await supabase
    .from("event_certificates")
    .select("folio, attendee_id")
    .eq("event_id", eventId);
  const folioByAttendee = new Map<string, string>();
  for (const c of (certs ?? []) as Array<{ folio: string; attendee_id: string }>) {
    folioByAttendee.set(c.attendee_id, c.folio);
  }

  // 4. Clasificar attendees (mismo PLACEHOLDER_NAMES que CheckInTab).
  const PLACEHOLDER_NAMES = new Set([
    "asistente", "por confirmar", "confirmar", "pendiente", "test",
    "n/a", "na", "anonimo", "anonymous", "sin nombre",
  ]);
  const isPlaceholder = (n: string | null | undefined): boolean => {
    if (!n) return true;
    const trimmed = n.trim();
    if (trimmed.length < 2) return true;
    return PLACEHOLDER_NAMES.has(trimmed.toLowerCase());
  };

  const toEmail: BatchCertificateRow[] = [];
  const toWhatsApp: BatchCertificateRow[] = [];
  const skipped: BatchCertificateRow[] = [];

  for (const a of (attendees ?? []) as Array<{
    id: string; name: string | null; email: string | null;
    phone_normalized: string | null;
  }>) {
    const folio = folioByAttendee.get(a.id) ?? null;
    if (isPlaceholder(a.name)) {
      skipped.push({
        attendeeId: a.id,
        attendeeName: a.name ?? "(sin nombre)",
        attendeeEmail: a.email ?? null,
        attendeePhone: a.phone_normalized ?? null,
        folio,
        certStatus: "skipped_no_name",
      });
      continue;
    }
    const row: BatchCertificateRow = {
      attendeeId: a.id,
      attendeeName: a.name!,
      attendeeEmail: a.email ?? null,
      attendeePhone: a.phone_normalized ?? null,
      folio,
      certStatus: folio ? "already_issued" : "needs_issue",
    };
    if (a.email) toEmail.push(row);
    else toWhatsApp.push(row);
  }

  return {
    ok: true,
    preview: {
      totalCheckedIn: (attendees ?? []).length,
      toEmail,
      toWhatsApp,
      skipped,
      emailSubjectTemplate: `¡Felicidades! Tu constancia de "${eventTitle}"`,
    },
  };
}

export interface BatchCertificateSendResult {
  ok: boolean;
  note: string;
  issuedCount: number;
  emailedCount: number;
  whatsappFallbackCount: number;
  errorCount: number;
  errors: Array<{ attendeeId: string; attendeeName: string; error: string }>;
}

/**
 * Envia certs en batch a todos los attendees con check-in del evento.
 *
 * Sprint v0.9.2 Cert Email (2026-07-08):
 *  1. Itera attendees con check-in.
 *  2. Por cada uno:
 *     - Emite cert (idempotente via RPC) si no tiene folio.
 *     - Si tiene email → sendEventCertificateEmail().
 *     - Si no tiene email pero tiene telefono → lo deja para fallback WA.
 *     - Si no tiene ni nombre real → skip.
 *  3. Devuelve resumen para que la UI muestre resultado inline.
 *
 * Best-effort por attendee: si uno falla, sigue con los demas. Los
 * errores se acumulan en `result.errors` para mostrar a David.
 */
export async function sendBatchCertificatesAction(
  eventId: string,
): Promise<BatchCertificateSendResult> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      note: "No autorizado.",
      issuedCount: 0,
      emailedCount: 0,
      whatsappFallbackCount: 0,
      errorCount: 0,
      errors: [],
    };
  }

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const { appBaseUrl } = await import("@/lib/utils");
  const { generateFolio } = await import("@/lib/certificates/folio");
  const { sendEventCertificateEmail } = await import("@/lib/email/event-certificate");
  const supabase = createSupabaseAdminClient();

  // 1. Evento.
  const { data: event } = await supabase
    .from("events")
    .select("title, slug, starts_at")
    .eq("id", eventId)
    .maybeSingle();
  if (!event) {
    return {
      ok: false, note: "Evento no encontrado.",
      issuedCount: 0, emailedCount: 0, whatsappFallbackCount: 0, errorCount: 0, errors: [],
    };
  }

  // 2. Preview (reusamos la logica de clasificacion).
  const previewResult = await getCertificateBatchPreviewAction(eventId);
  if (!previewResult.ok) {
    return {
      ok: false, note: previewResult.note,
      issuedCount: 0, emailedCount: 0, whatsappFallbackCount: 0, errorCount: 0, errors: [],
    };
  }
  const preview = previewResult.preview;
  const errors: BatchCertificateSendResult["errors"] = [];
  let issuedCount = 0;
  let emailedCount = 0;
  const whatsappFallbackCount = preview.toWhatsApp.length;

  // 3. Para cada attendee con email: emitir (si falta) + mandar.
  for (const row of preview.toEmail) {
    try {
      let folio = row.folio;
      let certId: string | null = null;

      if (!folio) {
        // Emitir cert via RPC.
        const candidate = generateFolio();
        const { data: rpcData, error: rpcErr } = await supabase.rpc(
          "issue_event_certificate",
          {
            p_event_id: eventId,
            p_attendee_id: row.attendeeId,
            p_folio: candidate,
            p_template_variant: "concept-c",
            p_metadata: {
              signatories: getSignatoriesForEvent(
                (event as { slug: string | null } | null)?.slug ?? null,
              ),
            } as unknown as Json,
            // p_admin_user_id omitido: AdminSession no expone `id` (solo
            // email). La RPC acepta NULL por default — no bloquea el flujo.
          },
        );
        if (rpcErr) throw new Error(`RPC fallo: ${rpcErr.message}`);
        const rpcRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        folio = (rpcRow as { folio: string } | null)?.folio ?? candidate;
        // La RPC NO devuelve el id (returns table no incluye la PK). Hacemos
        // un SELECT adicional para obtenerlo y poderlo loggear en event_email_log.
        const { data: idRow } = await supabase
          .from("event_certificates")
          .select("id")
          .eq("folio", folio)
          .maybeSingle();
        certId = (idRow as { id: string } | null)?.id ?? null;
        issuedCount++;
      } else {
        // Cert ya emitido. Obtenemos el ID para el log.
        const { data: existingCert } = await supabase
          .from("event_certificates")
          .select("id")
          .eq("folio", folio)
          .maybeSingle();
        certId = (existingCert as { id: string } | null)?.id ?? null;
      }

      // Mandar email.
      const certUrl = `${appBaseUrl()}/cert/${folio}`;
      const sendResult = await sendEventCertificateEmail(
        {
          attendeeName: row.attendeeName,
          attendeeEmail: row.attendeeEmail!,
          eventTitle: event.title,
          eventStartsAt: event.starts_at,
          folio,
          certUrl,
        },
        {
          eventId,
          eventCertificateId: certId,
          folio,
        },
      );
      if (sendResult.ok) {
        emailedCount++;
      } else {
        errors.push({
          attendeeId: row.attendeeId,
          attendeeName: row.attendeeName,
          error: `Email fallo: ${sendResult.error ?? "?"}`,
        });
      }
    } catch (err) {
      errors.push({
        attendeeId: row.attendeeId,
        attendeeName: row.attendeeName,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  revalidatePath(`/admin/eventos/${eventId}`);

  const errorCount = errors.length;
  return {
    ok: errorCount === 0,
    note:
      errorCount === 0
        ? `Listo. ${emailedCount} email${emailedCount === 1 ? "" : "s"} enviado${emailedCount === 1 ? "" : "s"}` +
          `, ${issuedCount} cert${issuedCount === 1 ? "" : "s"} emitido${issuedCount === 1 ? "" : "s"}` +
          `, ${whatsappFallbackCount} para fallback WhatsApp.`
        : `Enviado con ${errorCount} error${errorCount === 1 ? "" : "es"}. ` +
          `${emailedCount} OK, ${whatsappFallbackCount} fallback WhatsApp, ${issuedCount} certs emitidos.`,
    issuedCount,
    emailedCount,
    whatsappFallbackCount,
    errorCount,
    errors,
  };
}

// ---------------------------------------------------------------------------
// Sprint Cert-Individual 2026-07-15: envio individual de constancia.
//
// Mismo flujo que el batch (`sendBatchCertificatesAction`) pero para UN
// attendee. Reusa `sendEventCertificateEmail()` para que el resultado
// quede persistido en `event_email_log` con `email_type='certificate'`
// (migration 20260708170000_event_email_log_certificate_type.sql).
//
// Si el attendee NO tiene email pero SI telefono, devuelve
// `whatsappFallbackLink` (URL wa.me pre-armada). NO se persiste en
// `event_email_log` porque el envio lo hace David manual desde
// web.whatsapp.com.
// ---------------------------------------------------------------------------

export interface SendCertificateToAttendeeResult {
  ok: boolean;
  note: string;
  /** Folio del cert (preexistente o recién emitido). */
  folio: string | null;
  /** ISO 8601 timestamptz del envío. null si fallback WhatsApp. */
  sentAt: string | null;
  /** Si attendee no tiene email pero sí phone: URL wa.me pre-armada. */
  whatsappFallbackLink: string | null;
  /** Mensaje de error legible. */
  error: string | null;
}

/**
 * Emite (si falta) y envía la constancia de un attendee por email o
 * devuelve link wa.me pre-armado si solo tiene teléfono.
 *
 * Sprint Cert-Individual 2026-07-15 — Nivel 2 (envio individual).
 */
export async function sendCertificateToAttendeeAction(
  attendeeId: string,
  eventId: string,
): Promise<SendCertificateToAttendeeResult> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      note: "No autorizado.",
      folio: null,
      sentAt: null,
      whatsappFallbackLink: null,
      error: "unauthorized",
    };
  }

  if (!attendeeId || !eventId) {
    return {
      ok: false,
      note: "Faltan datos del asistente o evento.",
      folio: null,
      sentAt: null,
      whatsappFallbackLink: null,
      error: "bad_input",
    };
  }

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const { appBaseUrl } = await import("@/lib/utils");
  const { generateFolio } = await import("@/lib/certificates/folio");
  const { sendEventCertificateEmail } = await import("@/lib/email/event-certificate");
  const { buildCertificateWhatsAppLink } = await import("@/lib/email/cert-whatsapp-link");
  const supabase = createSupabaseAdminClient();

  // 1. Attendee.
  const { data: attendee, error: attErr } = await supabase
    .from("event_attendees")
    .select("id, event_id, name, email, phone_normalized, checked_in_at")
    .eq("id", attendeeId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (attErr || !attendee) {
    return {
      ok: false,
      note: "Asistente no encontrado en este evento.",
      folio: null,
      sentAt: null,
      whatsappFallbackLink: null,
      error: attErr?.message ?? "not_found",
    };
  }
  if (!attendee.checked_in_at) {
    return {
      ok: false,
      note: "El asistente no ha hecho check-in todavía.",
      folio: null,
      sentAt: null,
      whatsappFallbackLink: null,
      error: "no_checkin",
    };
  }

  // 2. Validar nombre (mismo filtro que el batch).
  const PLACEHOLDER_NAMES = new Set([
    "asistente", "por confirmar", "confirmar", "pendiente", "test",
    "n/a", "na", "anonimo", "anonymous", "sin nombre",
  ]);
  const name = (attendee.name ?? "").trim();
  if (name.length < 2 || PLACEHOLDER_NAMES.has(name.toLowerCase())) {
    return {
      ok: false,
      note: "El asistente no tiene nombre real. Edita su nombre antes de enviar.",
      folio: null,
      sentAt: null,
      whatsappFallbackLink: null,
      error: "placeholder_name",
    };
  }

  // 3. Evento.
  const { data: event, error: evtErr } = await supabase
    .from("events")
    .select("title, starts_at")
    .eq("id", eventId)
    .maybeSingle();
  if (evtErr || !event) {
    return {
      ok: false,
      note: "Evento no encontrado.",
      folio: null,
      sentAt: null,
      whatsappFallbackLink: null,
      error: evtErr?.message ?? "event_not_found",
    };
  }

  // 4. Emitir cert si falta (idempotente via RPC).
  // Reusamos exactamente la misma logica que el batch.
  const { data: existing } = await supabase
    .from("event_certificates")
    .select("folio, id")
    .eq("event_id", eventId)
    .eq("attendee_id", attendeeId)
    .maybeSingle();
  let folio = (existing as { folio: string; id: string } | null)?.folio ?? null;
  let certId = (existing as { folio: string; id: string } | null)?.id ?? null;

  if (!folio) {
    const candidate = generateFolio();
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      "issue_event_certificate",
      {
        p_event_id: eventId,
        p_attendee_id: attendeeId,
        p_folio: candidate,
        p_template_variant: "concept-c",
        p_metadata: {},
        // p_admin_user_id omitido: la RPC acepta NULL por default.
      },
    );
    if (rpcErr) {
      return {
        ok: false,
        note: `No se pudo emitir el certificado: ${rpcErr.message}`,
        folio: null,
        sentAt: null,
        whatsappFallbackLink: null,
        error: `rpc:${rpcErr.code ?? "?"}`,
      };
    }
    const rpcRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    folio = (rpcRow as { folio: string } | null)?.folio ?? candidate;
    const { data: idRow } = await supabase
      .from("event_certificates")
      .select("id")
      .eq("folio", folio)
      .maybeSingle();
    certId = (idRow as { id: string } | null)?.id ?? null;
  }

  const certUrl = `${appBaseUrl()}/cert/${folio}`;

  // 5. Enviar por email si tiene; si no, generar link wa.me.
  if (attendee.email) {
    const sendResult = await sendEventCertificateEmail(
      {
        attendeeName: name,
        attendeeEmail: attendee.email,
        eventTitle: event.title,
        eventStartsAt: event.starts_at,
        folio,
        certUrl,
      },
      {
        eventId,
        eventCertificateId: certId,
        folio,
      },
    );
    revalidatePath(`/admin/eventos/${eventId}`);
    if (sendResult.ok) {
      return {
        ok: true,
        note: "Constancia enviada por email.",
        folio,
        sentAt: new Date().toISOString(),
        whatsappFallbackLink: null,
        error: null,
      };
    }
    return {
      ok: false,
      note: sendResult.error ?? "Error al enviar el email.",
      folio,
      sentAt: null,
      whatsappFallbackLink: null,
      error: sendResult.error ?? "send_failed",
    };
  }

  if (attendee.phone_normalized) {
    const link = buildCertificateWhatsAppLink({
      attendeeName: name,
      attendeePhone: attendee.phone_normalized,
      folio,
      eventTitle: event.title,
      certUrl,
    });
    return {
      ok: true,
      note: "Link de WhatsApp generado. El asistente no tiene email.",
      folio,
      sentAt: null,
      whatsappFallbackLink: link,
      error: null,
    };
  }

  return {
    ok: false,
    note: "El asistente no tiene email ni teléfono. No se puede enviar.",
    folio,
    sentAt: null,
    whatsappFallbackLink: null,
    error: "no_contact",
  };
}
