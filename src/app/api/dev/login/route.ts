/**
 * Endpoint DEV/TEST: login "one-shot" para tests automatizados.
 *
 * **Actualizado 2026-06-29:** ahora funciona también en production,
 * gated solo por `DEV_ADMIN_SECRET`. El email puede ser CUALQUIERA (no
 * solo admins). Esto permite:
 * - Login admin con email de `ADMIN_EMAIL_ALLOWLIST` (David).
 * - Login student con cualquier email (auto-crea el user si no existe).
 * - Login como visitante (sin auth) — handled por no llamar este endpoint.
 *
 * Diferencia con `/api/dev/admin-session`:
 * - `admin-session` devuelve {email, password} y deja al cliente hacer
 *   `signInWithPassword()` por su cuenta (útil para debug manual).
 * - `login` (este) hace el signInWithPassword server-side y devuelve
 *   la response con Set-Cookie. **Una sola llamada de curl/Playwright
 *   deja al cliente autenticado en cualquier ruta.**
 *
 * PROPÓSITO
 * - Bypassear el rate-limit del plan free de Supabase (2 emails/hora) durante
 *   el desarrollo local y tests automatizados.
 * - Permitir que Playwright MCP audite `/admin/**` y `/dashboard` sin
 *   magic link.
 * - Permitir que Mavis (agente) testee en production sin browser interactivo.
 *
 * REGLAS DURAS
 * - DEV_ADMIN_SECRET debe estar configurado en .env.local + Vercel → si no, 404.
 * - El `secret` enviado en el body debe coincidir con DEV_ADMIN_SECRET.
 * - (Removido 2026-06-29: NODE_ENV check. El endpoint corre en todos los envs.)
 * - En producción, el correo debe ser admin o estar en
 *   DEV_LOGIN_EMAIL_ALLOWLIST. Fuera de producción acepta cualquier correo.
 *
 * FLUJO
 * 1. Valida los gates.
 * 2. Crea/actualiza el user con password aleatorio (admin client, service_role).
 * 3. Hace signInWithPassword con un server client (publishable key, setea
 *    cookies SSR). La response lleva los Set-Cookie que el cliente debe
 *    preservar para requests subsiguientes.
 * 4. Devuelve { ok: true, email, userId, redirectTo, isAdmin }.
 *
 * SEGURIDAD (resumen)
 * - El secret se compara en tiempo constante y no es la única barrera en prod.
 * - El password es aleatorio por request (no reutilizable).
 * - Auto-crea el user si no existe — útil para tests, no abusar en prod real.
 * - NO publicar el secret. Mantener en .env.local + Vercel env vars.
 * - Si el secret se compromete: rotarlo en Vercel + .env.local simultáneamente.
 *
 * **Sprint housekeeping 2026-07-12 (A-7)** — agregado:
 * - **Rate limit 10 calls / 60s por IP** (más permisivo que el default
 *   de 5/60s del helper porque Mavis + tests pueden requerir varios
 *   logins en poco tiempo, pero aún protege contra brute-force si el
 *   secret se filtra). Usa `recordAndCheckRateLimit` in-memory (mismo
 *   trade-off de Vercel containers explicado en `rate-limit.ts:11`).
 * - **Audit log en `admin_audit_log`** con 3 actions distintas:
 *   - `dev_login_attempt` — siempre se registra al recibir el request
 *     (con email + IP + secret_ok). Best-effort: no rompe si la DB falla.
 *   - `dev_login_success` — cuando el signInWithPassword retorna usuario.
 *   - `dev_login_failure` — cuando algo falla (secret incorrecto, signIn
 *     falla, user no encontrado, error de DB).
 *
 * USO DESDE MAVIS (testing)
 *
 *   $secret = (Get-Content .env.local | Select-String 'DEV_ADMIN_SECRET').ToString().Split('"')[1]
 *   $body = @{ email = "david17891@gmail.com"; secret = $secret } | ConvertTo-Json
 *   Invoke-RestMethod -Uri "https://qlick-three.vercel.app/api/dev/login" `
 *     -Method Post -Body $body -ContentType "application/json" `
 *     -SessionVariable session
 *   # Cookies de session quedan guardadas, próximas requests con -WebSession $session
 *
 * USO DESDE PLAYWRIGHT (ejemplo con @playwright/test)
 *
 *   test("admin accesible", async ({ page, request }) => {
 *     const res = await request.post("/api/dev/login", {
 *       data: { email: "david17891@gmail.com", secret: process.env.DEV_ADMIN_SECRET! },
 *     });
 *     expect(res.ok()).toBeTruthy();
 *
 *     await page.goto("/admin");
 *     await expect(page).toHaveURL(/\/admin/);
 *   });
 *
 * VER TAMBIÉN
 * - docs/DEV_LOGIN_BYPASS.md — guía completa de uso.
 * - src/app/api/dev/admin-session/route.ts — endpoint "credential dispenser"
 *   (este NO lo reemplaza; viven juntos).
 */
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-auth";
import { supabaseConfig, isValidSupabaseUrl } from "@/lib/supabase/config";
import { recordAndCheckRateLimit, getClientIp } from "@/lib/api/rate-limit";
import { logAdminAction } from "@/lib/crm/audit-server";
import {
  isDevLoginEmailAllowed,
  safeSecretEqual,
} from "@/lib/auth/dev-login-security";

export const dynamic = "force-dynamic";

// Rate limit: 10 calls / 60s por IP (sprint housekeeping 2026-07-12, A-7).
const DEV_LOGIN_WINDOW_MS = 60_000;
const DEV_LOGIN_MAX_CALLS = 10;

interface RequestBody {
  email?: unknown;
  secret?: unknown;
}

export async function POST(request: Request) {
  // Gate 1: DEV_ADMIN_SECRET configurado.
  const expectedSecret = process.env.DEV_ADMIN_SECRET;
  if (!expectedSecret) {
    return NextResponse.json(
      {
        error:
          "DEV_ADMIN_SECRET no está configurado. Ver docs/DEV_LOGIN_BYPASS.md.",
      },
      { status: 404 },
    );
  }

  // Gate 2: Supabase configurado (necesario para signInWithPassword).
  if (!isValidSupabaseUrl(supabaseConfig.url) || !supabaseConfig.publishableKey) {
    return NextResponse.json(
      {
        error:
          "Supabase no está configurado (URL/publishable key faltan). Ver docs/SUPABASE_CONNECTION_BOOTSTRAP.md.",
      },
      { status: 404 },
    );
  }

  // Gate 3: Rate limit por IP (sprint housekeeping 2026-07-12, A-7).
  const clientIp = getClientIp(request);
  const rateDecision = recordAndCheckRateLimit(`dev_login:${clientIp}`, {
    windowMs: DEV_LOGIN_WINDOW_MS,
    maxCalls: DEV_LOGIN_MAX_CALLS,
  });
  if (!rateDecision.allowed) {
    // Audit log del rate-limit hit (best-effort).
    await logAdminAction({
      actor_email: "anonymous",
      action: "dev_login_failure",
      entity_type: "dev_login",
      entity_id: null,
      metadata: {
        reason: "rate_limited",
        ip: clientIp,
        callCount: rateDecision.callCount,
        resetMs: rateDecision.resetMs,
      },
    });
    return NextResponse.json(
      {
        error: `Rate limit excedido. ${rateDecision.callCount} intentos en ${DEV_LOGIN_WINDOW_MS / 1000}s. Reintentar en ${Math.ceil(rateDecision.resetMs / 1000)}s.`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil(rateDecision.resetMs / 1000)),
        },
      },
    );
  }

  // Parse + validación de input.
  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return NextResponse.json({ error: "Body inválido." }, { status: 400 });
  }
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const secret = typeof body.secret === "string" ? body.secret : "";
  if (!email || !secret) {
    return NextResponse.json(
      { error: "Faltan campos (email, secret)." },
      { status: 400 },
    );
  }

  // Gate 4: secret correcto.
  const secretOk = safeSecretEqual(secret, expectedSecret);
  if (!secretOk) {
    // Audit log del secret incorrecto (best-effort, no rompe el response).
    await logAdminAction({
      actor_email: email || "unknown",
      action: "dev_login_failure",
      entity_type: "dev_login",
      entity_id: null,
      metadata: {
        reason: "secret_incorrecto",
        ip: clientIp,
        email_attempted: email,
      },
    });
    return NextResponse.json({ error: "Secret incorrecto." }, { status: 403 });
  }
  const adminCheck = isAdminEmail(email);
  const emailAllowed = isDevLoginEmailAllowed({
    email,
    isProduction: process.env.NODE_ENV === "production",
    isAdmin: adminCheck,
    extraAllowlist: process.env.DEV_LOGIN_EMAIL_ALLOWLIST,
  });
  if (!emailAllowed) {
    await logAdminAction({
      actor_email: email,
      action: "dev_login_failure",
      entity_type: "dev_login",
      entity_id: null,
      metadata: {
        reason: "email_not_allowed",
        ip: clientIp,
      },
    });
    return NextResponse.json({ error: "Correo no autorizado." }, { status: 403 });
  }

  // Audit log del intento que pasó el secret (best-effort).
  await logAdminAction({
    actor_email: email,
    action: "dev_login_attempt",
    entity_type: "dev_login",
    entity_id: null,
    metadata: {
      reason: "secret_ok",
      ip: clientIp,
    },
  });

  // --- Crear/actualizar user con password aleatorio (service role) ---
  const adminClient = createSupabaseAdminClient();
  const password = `dev-${randomUUID()}-${randomUUID().slice(0, 8)}`;

  const { data: created, error: createError } =
    await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true, // No requiere confirmación: es dev.
    });

  let userId = created?.user?.id;
  if (createError || !userId) {
    // El user probablemente ya existe. Buscar por email y actualizar password.
    const { data: listData, error: listError } =
      await adminClient.auth.admin.listUsers({ page: 1, perPage: 200 });
    if (listError) {
      await logAdminAction({
        actor_email: email,
        action: "dev_login_failure",
        entity_type: "dev_login",
        entity_id: null,
        metadata: {
          reason: "list_users_failed",
          ip: clientIp,
          error: listError.message,
        },
      });
      return NextResponse.json(
        { error: `No se pudo buscar el user: ${listError.message}` },
        { status: 500 },
      );
    }
    const existing = listData?.users?.find(
      (u) => u.email?.toLowerCase() === email,
    );
    if (!existing) {
      await logAdminAction({
        actor_email: email,
        action: "dev_login_failure",
        entity_type: "dev_login",
        entity_id: null,
        metadata: {
          reason: "user_not_found",
          ip: clientIp,
          create_error: createError?.message,
        },
      });
      return NextResponse.json(
        {
          error:
            createError?.message ??
            "No se pudo crear ni encontrar el user admin.",
        },
        { status: 500 },
      );
    }
    userId = existing.id;
    const { error: updateError } =
      await adminClient.auth.admin.updateUserById(userId, { password });
    if (updateError) {
      await logAdminAction({
        actor_email: email,
        action: "dev_login_failure",
        entity_type: "dev_login",
        entity_id: userId,
        metadata: {
          reason: "update_password_failed",
          ip: clientIp,
          error: updateError.message,
        },
      });
      return NextResponse.json(
        { error: `No se pudo actualizar password: ${updateError.message}` },
        { status: 500 },
      );
    }
  }

  // --- signInWithPassword server-side con cookies SSR ---
  // Patrón de NextResponse: construimos la response primero y conectamos
  // los setAll() del SSR client a ella. Esto escribe las cookies sb-* en
  // la response que devolvemos.
  const res = NextResponse.json({
    ok: true,
    email,
    userId,
    isAdmin: adminCheck,
    redirectTo: adminCheck ? "/admin" : "/dashboard",
    note: adminCheck
      ? "Sesión admin iniciada. Las cookies sb-* están en Set-Cookie. Redirigir a /admin."
      : "Sesión student iniciada. Las cookies sb-* están en Set-Cookie. Redirigir a /dashboard.",
  });

  const supabase = createServerClient(
    supabaseConfig.url,
    supabaseConfig.publishableKey,
    {
      cookies: {
        getAll() {
          // No leemos cookies previos — es un login fresco.
          return [];
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            res.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data?.user) {
    await logAdminAction({
      actor_email: email,
      action: "dev_login_failure",
      entity_type: "dev_login",
      entity_id: userId,
      metadata: {
        reason: "signin_failed",
        ip: clientIp,
        error: error?.message,
      },
    });
    return NextResponse.json(
      {
        error: `signInWithPassword falló: ${error?.message ?? "sin usuario devuelto"}. El user fue creado/actualizado pero la sesión no. Reintentar o revisar logs de Supabase.`,
      },
      { status: 500 },
    );
  }

  // Audit log del éxito (best-effort, no rompe el response).
  await logAdminAction({
    actor_email: email,
    action: "dev_login_success",
    entity_type: "dev_login",
    entity_id: userId,
    metadata: {
      ip: clientIp,
      isAdmin: adminCheck,
    },
  });

  return res;
}
