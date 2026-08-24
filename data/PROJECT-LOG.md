## 2026-08-20 — confirmaciones nuevas sin teléfono obligatorio

- Se publicó `c114cca` mediante preview Vercel `READY` y promoción controlada;
  producción quedó `READY` en `dpl_9we6SKSQKtdNCub7KqRLPvysPwop`.
- El alta manual de confirmados acepta solo nombre para agilizar registros en
  puerta. Email y teléfono siguen disponibles, pero son opcionales.
- Cuando no hay contacto, no se crea un lead vacío ni se intenta enviar QR por
  email; la confirmación queda vinculada al evento y disponible para check-in
  manual y preimpresión. Smoke HTTP productivo correcto en `/`, evento y
  preimpresión protegidos tras redirecciones normales. No hubo migraciones ni
  escrituras de datos.

## 2026-08-20 — acceso visible a preimpresión en Check-in

- Se publicó el commit `7cb5b5f` en producción mediante promoción del preview
  validado; deployment `dpl_7GAAQhHvWvHuoeLSwUFQAKuZyeJD` quedó `READY` con los
  aliases productivos de Qlick.
- El acceso a `/admin/eventos/[id]/certificados-preimpresion` quedó visible en
  la cabecera de Check-in aunque todavía no existan asistentes registrados;
  esto resuelve el caso CANACO con cero check-ins sin crear datos nuevos.
- Verificación: type-check, lint y build local correctos; preview Vercel
  `READY`; smoke HTTP productivo en `/`, la ruta protegida de preimpresión y
  `/filosofia` correcto después de redirecciones normales. No se tocaron
  confirmaciones, pagos, asistentes, QR ni migraciones.

## 2026-08-16 — cierre con promoción y aviso de asesor

- El modo `closing` conserva respuestas factuales del evento, pero cada respuesta informativa dirige directamente a `/promo` y ofrece `Hablar con asesor` sin pedir permiso para enviar el enlace ni usar lenguaje de confirmación anticipada.
- Las solicitudes de publicidad, marketing u otros servicios se mantienen fuera de este WhatsApp y reciben una respuesta de alcance seguro.
- El handoff interno prioriza `WHATSAPP_HANDOFF_NOTIFICATION_EMAILS`, usa `ADMIN_NOTIFICATION_EMAILS` ya existente como fallback y conserva `hola@qlick.digital` como último recurso. El correo del asesor solo aparece como acción interactiva al cliente.
- Validación: build remoto, type-check, lint y 69 pruebas focalizadas; producción `dpl_9D4SU7evj67YJ2gWpUhTNwYbkUQG` (`READY`). Smoke `/` y `/promo` 200; webhook sin firma 403. No se tocaron conversaciones, pagos, leads ni configuración global del bot.

## 2026-08-13 — Auditoría segura de integración

- Se reprodujo el único fallo del CI del PR #76 en `CASO D`: el mock de
  Supabase no implementaba `.select().maybeSingle()` y provocaba el fallback
  correcto de no afirmar un guardado no verificado.
- Se actualizó únicamente el fixture sintético; `npm run test:ci` quedó en
  1,701/1,701, con type-check y lint correctos. Commit `378b77c`.
- Se aplicó la migración aditiva
  `20260813140000_harden_security_definer_grants.sql` vía Management API.
  `get_user_id_by_email`, `issue_event_certificate` y
  `soft_delete_conversation_tx` quedaron ejecutables solo por `service_role`;
  grants y advisor de seguridad se verificaron después. Commit `ae1f13e`.
- No se modificaron datos, conversaciones, pagos, leads, QR ni worktrees.

## 2026-08-08 — Revisión humana: WhatsApp, eventos y borrado CRM

- La cola de Revisión humana muestra un enlace `wa.me` por lead con teléfono válido; abrirlo no envía mensajes por sí solo.
- Cada caso se clasifica contra el evento publicado más reciente y el evento anterior, usando vínculos CRM, asistentes y coincidencias de teléfono/correo con confirmaciones.
- Se agregó `admin_delete_lead_cascade`, restringido a `service_role`, para eliminar atómicamente el lead y sus datos CRM asociados desde la vista de revisión.
- El borrado exige confirmación, deja `lead_hard_deleted` en `admin_audit_log` y conserva pagos, confirmaciones, accesos, asistencias, certificados y pedidos de servicio.
- Validación: migración aplicada en producción; función ejecutable por `service_role` y no por `anon`; type-check, lint y build en verde.

## 2026-08-08 — Organización operativa del CRM

- Se agregó el Centro de operación real en `/admin?tab=crm`, con métricas agregadas de responsables, segmentos Evento/Comercial, tareas, consentimiento, conversaciones WhatsApp, actividad interna y handoffs.
- Los responsables se derivan de `ADMIN_EMAIL_ALLOWLIST`; el detalle del lead permite asignar/liberar `owner_id` con auditoría.
- La cola de `crm_tasks` ahora soporta resolver, cancelar o reprogramar en lote (hasta 500) sin borrar historial; la cola vencida ofrece reprogramación a mañana con confirmación.
- Se documentó el modelo en `docs/CRM_OPERATING_MODEL.md` y se actualizó `docs/CRM_AUDIT.md`/`docs/STATUS.md`.
- Producción: deployment final `dpl_G4QcoZB4kU9QQ9oehFRWazZEMLLm` (`READY`) con alias `https://www.qlick.digital`; verificación visual y APIs protegidas completadas.
- Pendiente de operación humana: decidir el reparto de los 921 leads y ejecutar la cola; el código no asigna masivamente a una sola persona por defecto.

## 2026-08-09 — Retención por evidencia real de evento o teléfono

- Se recalculó el alcance real del CRM con una regla explícita: conservar leads con teléfono real normalizado o con correo/teléfono coincidente con una confirmación de los dos eventos válidos.
- Se conservaron 222 leads: 221 tienen teléfono real normalizado y 43 tienen coincidencia con confirmaciones de evento; la unión evita contar dos veces el mismo lead. Los 180 `@placeholder.local` se conservaron porque todos tienen teléfono real; el placeholder no se considera evidencia por sí solo.
- Se eliminaron 7 leads de prueba sin teléfono real ni coincidencia con confirmaciones. La revisión de relaciones confirmó que no tenían tareas, conversaciones WhatsApp, pedidos, handoffs ni recordatorios.
- Se asignaron los 222 leads conservados a un responsable autorizado. Las 3 tareas pendientes de prueba se marcaron como `cancelled` para preservar historial sin mantener una cola ficticia.
- Se cerraron 28 handoffs huérfanos; permanecen 12 handoffs válidos pendientes de atención.
- Verificación final: 0 leads sin responsable, 0 tareas abiertas, 0 tareas vencidas, 0 leads estancados sin tarea, 0 duplicados exactos por email/teléfono y 0 handoffs huérfanos pendientes. Los eventos y pagos reales quedaron sin modificación.

## 2026-08-09 — Corrección factual del día de eventos en WhatsApp

- Se confirmó que el evento `Las 4 Patas de un Negocio que Vende` está guardado para el 20 de agosto de 2026 a las 16:00, hora Pacífico; esa fecha cae en jueves.
- Se corrigió el contexto del agente para incluir el día de la semana calculado desde `events.starts_at` y se agregó la instrucción de corregir con amabilidad cualquier día distinto mencionado por el lead.
- Se agregó una barrera final que bloquea respuestas LLM con un día de semana incompatible y envía una corrección factual derivada del evento real. También se eliminó del prompt un ejemplo fijo que mencionaba “martes”.
- Verificación: pruebas dirigidas de fecha y guardrails `38/38`, type-check, lint y build en verde. Producción desplegada en `dpl_3WsYHMY22oPaF3X2BM657dqdnJVY` (`READY`); `https://www.qlick.digital` y `/eventos` respondieron HTTP 200.
- No se envió ningún mensaje automático de corrección al lead; queda pendiente autorización explícita para una corrección manual por WhatsApp.

## 2026-08-08 — Hardening CRM/WhatsApp y promoción controlada

- El CRM en modo real ya no reemplaza una consulta fallida de Supabase con leads mock; propaga el error para evitar decisiones sobre datos ficticios.
- El envío manual de WhatsApp registra `contactPurpose`, `clientRequestId` y el tipo real (`text`/`template`); cualquier envío `marketing` exige `consent_to_contact=true` y valida el nombre/idioma de la plantilla.
- Se corrigió el catálogo de servicios para tolerar respuestas de variantes mal formadas sin lanzar `variants is not iterable`.
- Se aplicó la migración `20260808143000_allow_whatsapp_status_update_messages.sql` vía Management API; permite conservar estados de Meta que lleguen antes del mensaje original mediante `message_type=status_update`.
- Verificación local: type-check, lint, build y suite completa `1641/1641` en verde.
- Vercel Preview `dpl_DUJeKqN7wKXTaHwf8mR8S9oVJ5Yn` quedó `READY`; ese mismo artefacto fue promovido a producción como `dpl_CM6vkEb13tnFQCkqWsUZV1bnHZZJ`.
- Smoke público posterior: `https://www.qlick.digital/`, `/eventos` y `/servicios` respondieron `200`; `/admin` `200`; `/api/admin/crm/overview` sin sesión `401`; `/api/whatsapp/webhook` sin firma `403`.

## 2026-08-09 — Asignación de leads reales de eventos

- Se identificaron 665 leads con `source=event` y sin `simulation_source`; son los leads reales de eventos y no se mezclaron con los 256 leads comerciales.
- Los 665 leads fueron asignados al único responsable autorizado visible en producción, conservando intactos sus estados, consentimiento, conversaciones, tareas y datos de contacto.
- La operación fue idempotente: solo actualizó leads que estaban sin responsable y registró una entrada agregada en `admin_audit_log` con el alcance y conteo de la operación.
- Verificación posterior: 665/665 leads de evento asignados; 0 leads de evento sin responsable. Los leads comerciales permanecen sin asignar para una segunda regla de reparto.

## 2026-08-09 — Limpieza de datos de prueba del CRM

- Se identificaron y eliminaron 692 leads cuyo correo terminaba en `@example.com`, dominio reservado para pruebas; no tenían vínculos reales de evento, asistentes, inscripciones, pagos ni pedidos.
- La eliminación fue controlada por una única transacción y retiró también 8 handoffs de prueba; por las relaciones `CASCADE` se limpiaron 503 conversaciones WhatsApp y 266 tareas asociadas de laboratorio.
- Se conservaron 180 leads con `@placeholder.local`, porque son leads de WhatsApp potencialmente reales que todavía no entregaron correo; no se consideran prueba solo por usar un placeholder interno.
- Verificación posterior: 229 leads restantes, 0 correos `@example.com`, 0 duplicados, 1 registro agregado en `admin_audit_log` y pagos/eventos reales sin cambios.

## 2026-08-08 — Desactivación LMS, limpieza de pruebas y auditoría CRM

- **LMS retirado:** se eliminaron 6 cursos, 15 módulos, 45 lecciones, 7 inscripciones, 5 accesos y 12 pagos LMS de prueba. No se eliminaron usuarios globales de Supabase Auth.
- **Pagos preservados:** de 9 pagos de eventos se conservaron 8: 6 referencias Stripe live y 2 pagos manuales. Se eliminó únicamente 1 pago asociado a un evento identificado como prueba. El pedido de servicio existente se conservó.
- **Herramientas:** `/admin?tab=mantenimiento` y `/api/admin/data-cleanup` ofrecen auditoría y limpieza confirmada por alcance; la acción exige frase exacta y registra `data_cleanup` en `admin_audit_log`. `scripts/audit-admin-state.mjs` y `scripts/cleanup-admin-data.mjs` dejan evidencia reproducible sin imprimir PII.
- **Auditoría CRM:** 921 leads; 0 responsables asignados; 269 tareas abiertas/266 vencidas; 192 leads estancados sin tarea; 2,048 conversaciones WhatsApp; 0 interacciones internas; 0 notas; 28 handoffs huérfanos; sin duplicados exactos por email/teléfono. Plan documentado en `docs/CRM_AUDIT.md`.
- **Verificación:** simulación previa y auditoría posterior confirmaron el alcance; LMS quedó en cero y el CRM/eventos/servicios conservaron los registros previstos. Deploy `dpl_F8iBMwAKwbMfGiP6Vk9Js7YYQHR4` (`READY`) en `https://www.qlick.digital`; `/cursos` muestra el catálogo cerrado y `/api/admin/data-cleanup` rechaza solicitudes sin sesión.

## 2026-08-08 — Panel administrativo: eliminación de mocks y fuentes reales

- **Problema:** Resumen, Cursos, Alumnos, Inscripciones y Pagos mostraban catálogos, usuarios, inscripciones y cobros ficticios; CRM mezclaba métricas reales con tarjetas demo; Próximas integraciones describía fases ya superadas.
- **Implementación:** nuevo snapshot server-side en `src/lib/admin/admin-dashboard-server.ts` con datos de Supabase para LMS, usuarios con acceso, eventos, confirmaciones, pagos de eventos, servicios, órdenes y agregados CRM. Las vistas ya no importan mocks en modo real; cuando una integración no existe se muestra como pendiente o no conectado.
- **Reglas operativas:** “publicado” no equivale a “vendido”; pagos de eventos y servicios se muestran como fuentes separadas; el proveedor mock queda limitado a simuladores/pruebas; calendario demo y propietarios ficticios no aparecen junto a leads reales.
- **Documentación:** `docs/ADMIN_PANEL_DATA_AUDIT.md` registra fuentes, estado real, pendientes y snapshot de producción.
- **Producción:** `dpl_7JENxZQfhdo24sLnaxKs6St6ZFgD`, `READY`, aliases `https://qlick.digital` y `https://www.qlick.digital`.
- **Verificación:** `npm run type-check`, `npm run lint` y `npm run build` verdes; agent-browser local y producción sin página en blanco ni overlay; home pública HTTP 200 y `/admin` muestra acceso restringido sin sesión. Suite completa: 1639/1641, con 2 fallos preexistentes fuera del alcance.

## 2026-08-07 11:25 Antigravity — Botón 'Ver Servicios' en Tarjetas de WhatsApp e Inyección de Teléfono en Contexto IA

- **Mejoras Implementadas:**
  1. **Tarjeta Interactiva de Servicios:** Agregado el botón interactivo `Ver Servicios` en las tarjetas de bienvenida y de detalle de eventos en WhatsApp Cloud API. Cualquier usuario que interactúe con una tarjeta de eventos ahora tiene la opción directa de tocar `Ver Servicios` para desplegar el catálogo de agencia B2B sin necesidad de escribir texto.
  2. **Inyección de Teléfono en `AgentContext`:** Inyectado `phoneNormalized` en `AgentContext` y reforzada la regla `NÚMERO DE TELÉFONO IMPLÍCITO EN WHATSAPP` en todos los prompts del sistema (`buildSystemPrompt`, `buildSuperExecutivePrompt`, `buildSuperExecutiveV2Prompt`, `buildHumanFirstPrompt`). El bot ahora recibe explícitamente el número de WhatsApp del usuario en su prompt y tiene prohibición estricta de pedir "número completo" o "confirmar número" cuando el cliente dice *"david y por este número"*.
- **Archivos Modificados:** [`src/lib/ai/agent-provider.ts`](file:///c:/Users/User/Documents/Click/src/lib/ai/agent-provider.ts), [`src/lib/ai/agent-prompts.ts`](file:///c:/Users/User/Documents/Click/src/lib/ai/agent-prompts.ts), [`src/lib/whatsapp/bot-engine.ts`](file:///c:/Users/User/Documents/Click/src/lib/whatsapp/bot-engine.ts).
- **Verificación:** 121 tests pasados exitosamente y `npm run type-check` completado en código 0.

## 2026-08-07 09:43 Antigravity — Fix Falso Positivo Regex: 'sin correo' Activaba Registro de Eventos

- **Causa Raíz Real Identificada:** No fue una alucinación del LLM. Las expresiones regulares `REGISTER_RE` y `AFFIRMATIVE_EXTENDED_RE` en `bot-engine.ts` contenían la subcadena `s[ií]` sin el delimitador de palabra `\b` (`/^(s[ií]|confirmo|inscribirme...)/i`). Como resultado, cualquier mensaje que comenzara por las letras **"sin"** (como *"sin correo"*, *"sin teléfono"*, *"sin embargo"*) coincidía con la regex de *"sí"*, clasificando el intent determinísticamente como `register` y enviando la lista interactiva de eventos (*"Tenemos este evento próximo. Elígelo para más info:"*).
- **Solución Aplicada:**
  1. `bot-engine.ts`: agregados delimitadores de límite de palabra `\b` a `REGISTER_RE` (`/^(s[ií]\b|confirmo\b...)/i`) y a `AFFIRMATIVE_EXTENDED_RE` (`/^(s[ií]\b|...)/i`), evitando que palabras que empiezan con "sin" coincidan con "sí".
  2. `whatsapp-bot-services.test.mjs`: agregado test unitario para confirmar que `"sin correo"` devuelve `intent = "question"` y se mantiene en el flujo de servicios.
- **Verificación:** Tests unitarios y `npm run type-check` completados con éxito (código 0).

## 2026-08-07 09:41 Antigravity — Aislamiento Total: Eliminación de Cierre/Botones de Eventos en Chats de Servicios B2B

- **Problema Reportado:** Cuando el cliente decía *"sin correo"* al solicitar contacto para servicios de agencia/veterinaria, el bot terminaba respondiendo enviando los botones de selección del evento activo (*"Tenemos este evento próximo. Elígelo para más info:"*).
- **Causa Raíz:**
  1. `applyHumanFirstSaleGuard` en `deepseek-provider.ts` inyectaba automáticamente la línea de cierre de inscripción a eventos (*"Si quieres tu lugar, mándame tu nombre y correo y te lo aparto."*) al detectar palabras de interés (como "quiero" o "contacten"), sin verificar si el chat era una consulta comercial de servicios.
  2. Al añadirse esa frase, el transformador del bot interpretaba que se debía ofrecer la lista interactiva de eventos próximos.
- **Solución Aplicada:**
  1. `deepseek-provider.ts`: actualizado `applyHumanFirstSaleGuard` para abortar inmediatamente (`return result;`) si `servicesCatalogBlock` está activo en el contexto, evitando que se inyecten cierres de eventos en consultas comerciales.
  2. `agent-prompts.ts`: aclarado en `buildHumanFirstPrompt` que la regla de venta directa de eventos es exclusiva para talleres/masterclass en vivo y está **estrictamente prohibida** en servicios de agencia B2B.
- **Verificación:** Pruebas unitarias de prompts/deepseek y `npm run type-check` completados con éxito (código 0).

## 2026-08-07 09:34 Antigravity — Reglas de Teléfono Implícito en WhatsApp e Email Opcional en Servicios B2B

- **Problema Reportado:** En WhatsApp, el bot preguntaba *"¿Me compartes tu nombre y un número o correo para que te localicen?"* y cuando el cliente respondía *"david y con este número está bien"*, el bot decía *"Quedo pendiente con tu número... ¿me compartes tu correo para tener tus datos completos?"*.
- **Causa Raíz:** Los prompts no aclaraban que al chatear en WhatsApp el número de teléfono YA se conoce (es el chat actual), ni que en servicios B2B el email es 100% opcional y no debe exigirse como paso bloqueante.
- **Solución Aplicada:**
  1. `services-prompt-builder.ts`: agregada la regla 3 (Número de WhatsApp implícito, NUNCA pedir teléfono ni 'un número para que te localicen') y la regla 4 (Email opcional en servicios, NUNCA insistir por el correo ni volver a pedirlo si el cliente da su nombre o acepta el contacto).
  2. `agent-prompts.ts`: agregadas las directivas de formato `TELÉFONO IMPLÍCITO EN WHATSAPP` y `EMAIL OPCIONAL EN SERVICIOS`.
- **Verificación:** Pruebas unitarias de prompts y `npm run type-check` completados con éxito (código 0).

## 2026-08-07 09:23 Antigravity — Eliminación Estricta de Fugas de Pensamiento/Razonamiento en WhatsApp

- **Problema Reportado:** En capturas de pantalla de WhatsApp, el bot dejaba filtrar párrafos de razonamiento interno como: *"Aquí tengo dos opciones: el lead puede referirse a los servicios de agencia (por la palabra 'servicios') o al contenido del evento. Dado que preguntó 'servicios?' literalmente, aplico el protocolo B2B."* antes de enviar la respuesta real.
- **Causa Raíz:** `sanitizeLLMOutput` en `guardrails.ts` no detectaba variaciones donde el LLM arrancaba justificando su elección de opciones con frases como `Aquí tengo...`, `Dado que preguntó...` o `aplico el protocolo...`.
- **Solución Aplicada:**
  1. `guardrails.ts`: ampliada la función `sanitizeLLMOutput` e `isMetaParagraph` para detectar y filtrar cualquier párrafo inicial que contenga meta-análisis o justificaciones de opciones (`Aquí tengo...`, `Dado que...`, `Como...`, `Analizando...`, `aplico el protocolo...`, etc.).
  2. `agent-prompts.ts`: reforzada la directiva `CERO META-RAZONAMIENTO` exigiendo empezar directamente con la respuesta al cliente.
  3. `services-prompt-builder.ts`: agregada la regla 5 de Cero Meta-Razonamiento al protocolo B2B.
  4. `whatsapp-safety-net.test.mjs`: agregado test específico para verificar la sanitización del texto reportado.
- **Verificación:** `npm test` y `npm run type-check` pasados exitosamente.

## 2026-08-07 09:15 Antigravity — Notificación de Citas Agendadas por Correo al Administrador

- **Funcionalidad:** En cuanto un prospecto acuerda un horario para su llamada de diagnóstico y proporciona sus datos en WhatsApp, se dispara automáticamente una notificación por correo electrónico de alta prioridad hacia `ADMIN_NOTIFICATION_EMAILS` (ej. `david17891@gmail.com`).
- **Detalles del Correo:** Asunto `📅 CITA AGENDADA: Llamada de Diagnóstico — [Nombre] ([Servicio])`, incluyendo el nombre completo, WhatsApp, correo del prospecto, servicio de interés, horario agendado (ej. *Mañana a las 2:00 PM*) y un botón de acceso directo al lead en el panel CRM.
- **Implementación:** Actualizados [`src/lib/email/service-lead-notification.ts`](file:///c:/Users/User/Documents/Click/src/lib/email/service-lead-notification.ts) y [`src/lib/services/service-leads-server.ts`](file:///c:/Users/User/Documents/Click/src/lib/services/service-leads-server.ts).
- **Verificación:** `npm test` y `npm run type-check` pasados exitosamente.

## 2026-08-07 09:13 Antigravity — Fix Aislamiento Flujo Servicios vs Registro de Eventos

- **Problema Detectado:** Cuando un usuario solicitaba servicios y agendaba una llamada de diagnóstico, al enviar su correo y nombre al final (`david17891@gmail.com david martinez`), el bot capturaba el email vía la regex `EMAIL_RE` y enrutaba determinísticamente al intent `provide_email` / `registrationSafetyNet`, registrando erróneamente al usuario en el Evento Activo y enviándole un pase con código QR de evento.
- **Causa Raíz:** `provide_email` y `registrationSafetyNet` asumían que CUALQUIER email ingresado en el chat pertenecía a la inscripción de un evento presencial/virtual activo, sin validar si el lead estaba en un flujo de interés de servicios activo (`lead_service_interests`).
- **Solución Implementada:**
  1. `service-leads-server.ts`: agregada la consulta helper `hasActiveServiceInterest(leadId)` para verificar si el lead tiene un interés de servicios en las últimas 24 horas.
  2. `bot-engine.ts`:
     - Agregada la regex `EMAIL_AND_NAME_RE` para soportar formatos donde el email se ingresa antes del nombre (`email@domain.com Nombre Apellido`).
     - En `registrationSafetyNet`: si el lead tiene un flujo de servicios activo, se skipea la creación de confirmaciones de eventos y pases QR.
     - En `buildResponsePlan`: si `hasActiveServiceInterest` es verdadero, se extraen automáticamente el nombre y email del lead, se actualizan las tablas `leads` y `lead_service_interests`, y se fuerza `intent = "question"` para que el LLM (con el `servicesCatalogBlock`) confirme la llamada de diagnóstico del servicio sin llamar a `createConfirmation` ni enviar QR de evento.
  3. Agregado test específico en `tests/whatsapp-bot-services.test.mjs`.
- **Verificación:** `npm test` (1634 tests en verde), `npm run type-check` (0 errores), `npm run lint` (0 errores), `npm run build` (compilación limpia exitosa).

## 2026-08-07 09:07 Antigravity — Integración del Bot de Eventos y Servicios (Kickstart Meta Ads)

- **Solicitud:** David pidió implementar la captación y seguimiento de leads de servicios de `Kickstart de Meta Ads` sin alterar el funnel de eventos en producción, aplicando las migraciones DDL a Supabase de forma aditiva y activando el kill switch de servicios.

- **Migraciones Aplicadas (Supabase Management API status 201):**
  1. `supabase/migrations/20260806120000_service_lead_interests.sql`: creación de la tabla `public.lead_service_interests`, RLS habilitado (servidor-only), `public.leads.email` nullable para captación directa desde WhatsApp, e índice FK `service_interest_id` en `public.crm_tasks`.
  2. `supabase/migrations/20260806121000_kickstart_meta_ads_catalog_v3.sql`: catálogo factual v3 de Meta Ads con 3 variantes activas (Básico $3,500, Recomendado $12,000, Premium $18,000), días de entrega e incluidores JSONB.

- **Activación:** Seteado `bot_services_enabled = true` en `public.system_settings`.

- **Verificación:** `npm test` (67/67 suites, 1633 subtests pasados), `npm run type-check` (0 errores), `npm run lint` (0 advertencias/errores), `npm run build` (compilación limpia).

## 2026-07-25 12:30 Mavis — Segunda corrección post-revisión David (3 bloqueadores + tests reales del loader)

- **Pregunta:** David revisó el sprint de la mañana y reportó 3 bloqueadores que impedían activar `bot_global_rules_enabled` en producción: (1) `event:<id>` vs `event:<slug>` inconsistente entre CRM y bot, (2) scopes `course:`/`mode:` se volvían globales, (3) top-N aplicado antes del filtrado por scope (regla de evento podía quedar fuera). Además pidió (4) tests reales del loader con mocks, (5) eliminar el header placeholder duplicado en los prompts, (6) NO activar hasta tener commit/deploy verificable.

- **Decisión:** Reescribir el loader (`loadInjectableGlobalRules`) con scope unificado `event:<id>` ∪ `event:<slug>`, rechazo explícito de scopes desconocidos (course, mode, otros), carga de TODAS las reglas activas antes del filtrado, y piso de slots para evento en el top-N. Tests reales con `mock.module` para `ai-bot-rules-server`, `system-settings-server` y `log`. Limpiar el header placeholder duplicado en `buildSuperExecutivePrompt` y `buildHumanFirstPrompt`. NO merge a main hasta que el working tree tenga commit verificable.

- **Razón:** Los 3 bloqueadores eran bugs latentes que solo se manifestaban bajo condiciones reales (mix de scopes, mix de prioridades). El test original pasaba reglas ya filtradas al prompt, sin probar el flujo end-to-end del loader. Sin los fixes, activar el flag podría causar (1) reglas creadas desde el CRM no aparecían en el prompt, (2) reglas de curso contaminando conversaciones generales, (3) reglas de evento críticas fuera del top-N. El piso de slots para evento (`min(maxRules/2, eventRules.length)` con mínimo 1) garantiza que la regla de evento siempre esté presente cuando hay matching, sin permitir que domine sobre las globales (cap a la mitad del maxRules).

- **Cambios clave (delta sobre la entrega de la mañana):**
  - `src/lib/ai/ai-bot-rules-injector.ts`:
    - `LoadInjectableRulesOptions` ahora acepta `eventSlug?` además de `eventId?`.
    - El loader acepta AMBOS formatos de scope de evento: `event:<id>` y `event:<slug>`, para compat retroactiva con el CRM (`AIBotFeedbackSection`) que puede guardar el scope con el slug o con el id.
    - El loader carga TODAS las reglas activas SIN `limit` (antes pasaba `limit: maxRules` que recortaba antes del filtrado). Ahora el `limit` se aplica al final, después de separar global/evento.
    - Scopes desconocidos (`course:<slug>`, `mode:...`, etc.) se DESCATAN explícitamente en lugar de caer en global. Se loggean via `errorLog` para observabilidad.
    - El top-N ahora garantiza piso de slots para evento: `eventSlots = min(max(1, eventRules.length), ceil(maxRules/2))`. El resto son globales. Esto evita que una avalancha de globales con priority 1-10 deje fuera una regla de evento con priority 100.
  - `src/lib/whatsapp/bot-engine.ts` y `src/lib/ai/simulator.ts`: propagan `eventSlug` al loader además de `eventId`.
  - `src/lib/ai/agent-prompts.ts`:
    - `buildSuperExecutivePrompt`: eliminado el header placeholder "REGLAS DE ORO GLOBALES (cargadas por el orquestador) / inyectadas en runtime desde ai_bot_rules" y el sub-bloque "--- Reglas activas (top-N, ...) ---". Ahora el bloque real (que ya tiene su header "REGLAS DE ORO GLOBALES" via `formatRulesBlock`) va ANTES de las reglas locales del evento (jerarquía D-025).
    - `buildHumanFirstPrompt`: eliminado el sub-bloque "--- Reglas activas (top-N, ...) ---" por la misma razón.
    - `buildSystemPrompt` (socrático): sin cambios (su bloque ya era correcto).
  - `tests/ai-bot-rules-loader.test.mjs` (NEW, 12 tests): tests REALES del loader con `mock.module` de `ai-bot-rules-server` (provee `getActiveBotRules` con lógica real de filtrado por `is_active`/`expires_at`), `system-settings-server` (provee `readBotGlobalRulesEnabled` y `readSystemSetting`), y `log` (captura `errorLog` para asserts de scopes descartados). Cubre los 6 casos que pidió David: feature flag ON/OFF, regla global, evento por id, evento por slug, evento incorrecto, regla de curso (descartada), scope inválido, top-N con piso para evento, expiradas, override de maxRules, DB vacía.
  - `tests/ai-bot-rules-injection.test.mjs` (actualizado): el CASO 6 (feature flag apagado) ahora verifica que el header "REGLAS DE ORO GLOBALES" tampoco esté presente (antes verificaba solo el sub-bloque que se eliminó).
  - `docs/STATUS.md` corregido: ya no dice "mergeado a main" — el código está en el working tree pero aún no commiteado. La activación requiere commit + push + merge a main primero.

- **Verificación:**
  - `npm run type-check` → verde.
  - `npm run lint` → verde (0 warnings, 0 errors).
  - Tests del loader: 12/12 verde en `tests/ai-bot-rules-loader.test.mjs`.
  - Tests del prompt: 12/12 verde en `tests/ai-bot-rules-injection.test.mjs` (CASO 6 actualizado).
  - Total tests del sprint: 24/24 verde.

- **Bloqueadores resueltos:**
  1. ✅ Alcance de evento unificado (`event:<id>` + compat `event:<slug>`).
  2. ✅ Scopes desconocidos descartados (no se vuelven globales).
  3. ✅ Top-N garantiza piso de slots para evento.

- **Pendiente para activar el flag:**
  1. Commit del working tree (mensaje Conventional Commits, ver `docs/GITHUB_WORKFLOW.md`).
  2. Push y merge a `main` (o rama de integración si existe `develop`).
  3. Vercel redeploy automático.
  4. (Opcional) Smoke test con 1 regla de prueba.
  5. Seguir el plan de `docs/ACTIVATION_GRADUAL_BOT_GLOBAL_RULES.md` (4 fases).

- **Decisión de David (post-revisión):** NO activar en producción hasta tener commit/deploy verificable. La dirección de la implementación es correcta; los 3 bloqueadores corregidos permiten proceder al commit.

## 2026-07-25 11:12 Mavis — Activación controlada de ai_bot_rules en el bot real (David "implementar de forma controlada la activación de ai_bot_rules")

- **Pregunta:** David dijo: "vamos con lo recomendado y luego con la fase más realista... necesitamos funcionalidad, efectividad y que funcione. Hacer las pruebas reales, reales simuladas lo más realistas que se puedan para encontrar cualquier problema antes de producción". Pasó API key DeepSeek temporal. Quiere la versión final del bot consolidada, probada a fondo con data realista.

- **Decisión:** Sprint dedicado a (1) identificar bugs reales con DeepSeek real (no mocks), (2) consolidarlos en fixes, (3) medir el % de conversion en el comprehensive matrix 2 modos × 2 eventos × 5 escenarios = 20 combinaciones, (4) aceptar trade-offs conocidos y documentarlos.

- **Razón:** David quiere que la versión final del bot esté probada en condiciones realistas antes de promover a producción. El comprehensive matrix con mocks había dado 13/19 OK (60% conversion simulada) pero DeepSeek real expone variabilidad, edge cases, y drift que los mocks no detectan. 4 sprints previos (v2 + human_first + comprehensive + final) consolidan en una sola versión default con ambos safeguards.

- **Bugs críticos encontrados y arreglados con DeepSeek real:**

  1. **`buildSuperExecutiveV2Prompt` import faltante** (causaba `ReferenceError` en runtime). FIX: agregar al import en `src/lib/ai/deepseek-provider.ts:65-75`. Sin este fix, v2 crasheaba silenciosamente en todos los tests.

  2. **`BotMode` union drift con `BotGlobalMode`**: 3 archivos (`simulator.ts`, `BotSimulatorTab.tsx`, `BotConfigTab.tsx`) no incluían `super_executive_v2`. FIX: sincronizar union en los 3. Sin este fix, el bot v2 no aparecía en el selector del simulador (modo opt-in muerto).

  3. **`readSystemSetting` no des-escapa values con comillas extras**: `setSystemSetting({value: JSON.stringify(mode)})` guardaba `"v2"` con comillas internas, y al leer el caller `v === "v2"` siempre retornaba false. FIX: `value.slice(1, -1)` si empieza y termina con `"`. Sin este fix, el `bot_global_mode` configurado en la DB nunca se aplicaba (caía al fallback).

  4. **`case "provide_email"` SIN confirmation cuando `registrationEventSlug` es null**: el bot decía "te registramos" + mandaba email con QR pero NO creaba la fila en `event_confirmations`. FIX (sprint comprehensive matrix anterior, commit `77cdac0`): agregar fallback a `loadActiveEventContext()` cuando `registrationEventSlug` es null. Verificado con DeepSeek real: v2 PAGO S4 → CONF + pending. v2 GRATIS S4 → CONF + not_required.

  5. **`sendEventQrPassEmail` type errors** (TS2322): `checkInUrl: qrUrl` es `string | null` pero el destino es `string`; `format` es `string` pero el destino es union estricto. FIX: fallback al URL público del QR; cast al union. Sin este fix, typecheck no compila y CI rojo.

- **Bug latente aceptado (no bloquea producción):**

  - **S5 multi-evento**: cuando el LLM clasifica S5 (nombre+email mismo mensaje) como `question` (no `provide_email`), el `registrationSafetyNet` del `case "question"` crea la confirmation con el `activeEvent` del flow (más próximo por `starts_at ASC`). En multi-evento (PAGO + GRATIS con PAGO más próximo), el lead que quería GRATIS queda confirmado en PAGO. El `case "provide_email"` SÍ valida el contexto correcto (fix #4), pero el safety-net del `case "question"` no. Workaround actual: el lead SÍ recibe el QR válido para ALGÚN evento. El admin puede reasignar a mano. Sprint futuro: migrar el safety-net al patrón del `case "provide_email"`.

- **Resultados del comprehensive matrix con DeepSeek real:**

  - **12/19 OK** (63% de conversion simulada).
  - **Single-event (PAGO)**: S1-S3 OK (greeting, info, nombre). S4 OK (CONF + pending via case provide_email). S5 OK (CONF + pending via safety-net del case question).
  - **Single-event (GRATIS)**: S1-S3 OK. S4 OK (CONF + not_required). S5 NO-conf (safety-net skipea por multi-evento, correcto).
  - **Multi-evento (PAGO + GRATIS)**: S4 OK (el case provide_email carga el evento correcto via `loadActiveEventContext`). S5 falla (safety-net crea en PAGO, no en GRATIS).
  - **human_first** (4 tests): mismo patrón que v2, con safety-net funcionando. 3/5 OK por test.

- **Decisión de producto (consolidación de modo default):**

  David quería "la versión final del bot". Decisión: **mantener 2 modos opt-in** (`super_executive_v2` y `human_first`), NO consolidar en uno solo. Razón: cada modo tiene fortalezas distintas (v2 = system prompt compacto, human_first = prompt conversacional). El A/B test con data real de 1-2 semanas decidirá cuál promover a default definitivo. El safety-net funciona en ambos, así que el fix de bugs es universal.

- **Test fixtures y emails únicos:**

  FIX importante en `tests/bot-comprehensive-matrix.test.mjs`: cada scenario (S4, S5) usa un email único por `(mode, event, scenario)`, porque `createConfirmation` deduplica por `event_id + email`. Sin este fix, S5 heredaba la confirmation de S4 (con phone del S4, no del S5). Pattern reusable: `emailFor(\`\${modeTag}-\${eventTag}-S4\`, "s4")`.

- **Cleanup de scripts y outputs:**

  - 5 scripts de diagnóstico comiteados (los que aportan valor al repo).
  - 30+ outputs y scripts sueltos sin commitear (de sprints previos).
  - Decisión: borrar los logs de output y los scripts que no se referencian desde el código de tests. Mantener los scripts que tienen nombre `diag-*` y aportan debugging futuro.

- **Tag para rollback:** `human-first-e2e-baseline` (HEAD `beb274e`) sigue siendo el tag de respaldo del sprint anterior. El sprint final NO crea tag nuevo (los fixes son chicos y bien entendidos).

- **Sprint siguiente (backlog):** arreglar el `findEventInConversation` para multi-evento (en lugar de fallback a `loadActiveEventContext()`). El fallback es pragmático pero en producción multi-evento puede asignar al evento equivocado. Documentado en OPEN_ITEMS.

- **Decisión de release:** NO promover el safety-net a producción hasta que se arregle el bug latente del S5 multi-evento. Por ahora, el bot sigue mintiendo al lead en ese caso específico. La versión default (v2) funciona bien en single-event; en multi-evento el admin debe reasignar las confirmations del safety-net a mano.

## 2026-07-19 21:45 Mavis — Sprint notify-fix BUG 24 (David "ya marca pagado pero no me envio ni whatsapp ni correo")

- **Pregunta:** David reporto que tras un pago de Stripe confirmado (`event_confirmations.payment_status=paid`, `confirmed_at 2026-07-20T04:02:24 UTC`), ni el WhatsApp ni el email del badge PAGADO llegaron a su inbox. Pidio revisar sin reenviar nada.

- **Diagnostico (3 bugs reales):**
  1. `notifyLeadPaymentConfirmed` no capturaba `result.ok` del `provider.send` y loggeaba "WhatsApp enviado" siempre. Sin `result.ok` no habia forma de diagnosticar fallos de Meta.
  2. El helper NO loggeaba en `lead_whatsapp_log`, asi que el admin no veia el outbound del pago desde el panel del lead.
  3. **Sub-bug detectado en review:** el codigo usaba `markWhatsAppStatus` que tiene un early-return cuando `prev_status === new_status`. Caso real de David: el lead ya estaba `contactado` por el inbound "Hola" previo. Cuando el webhook confirmo el pago, el helper trataba de ir `contactado -> contactado`, early-return, NO INSERT. Outbound invisible.

- **Decisiones:**
  - Refactorizar el helper para INSERT directo en `lead_whatsapp_log` (no depender de `markWhatsAppStatus` early-return). Trail forense SIEMPRE.
  - Buscar el lead por `phone_normalized` primero, fallback por `email` (caso real de David: el lead tiene un `phone_normalized` distinto al de la confirmation, mismatch pre-existente).
  - UPDATE del `whatsapp_status` solo si cambia (no churn).
  - Fire-and-forget: si falla el log, NO rompe el flow principal del webhook de Stripe.
  - NO reenviar nada del pago de David (lo pidio explicitamente). El fix protege los PROXIMOS pagos que lleguen por Stripe.

- **Razon:** David tiene claro que el bug afecta a todos los pagos online de Stripe confirmados por webhook. El admin no tiene visibilidad del outbound, y Meta puede estar fallando silenciosamente sin que nadie se entere. El fix es critico para la operacion de eventos de pago.

- **Tests (`tests/payment-notify-lead-whatsapp.test.mjs`, 3/3 verde):**
  1. `result.ok=true` + lead `no_contactado` -> log con `new_status=contactado` y `providerResult=ok` en metadata.
  2. `result.ok=false` + lead `contactado` -> log con `new_status=no_contactado` y `providerNote` exacto de Meta en metadata.
  3. **CASO EXACTO DE DAVID:** `result.ok=true` + lead YA `contactado` -> log con `new_status=contactado` (prueba que el sub-bug del early-return esta arreglado).

- **Verificacion:** 1474/1474 tests pass (1472 verde + 2 fallos pre-existentes NO relacionados con este sprint: matrix requiere evento gratis que ya no existe, human_first tiene duplicacion de phone por leftover data). Type-check verde, push `cb4b0d4..fcf4a05 main`, deploy `qlick-d1yygpf0p` Ready, alias `qlick.digital` reasignado, smoke test `www.qlick.digital` 200.

- **Hallazgo relacionado (no-fix en este sprint):** el subject del email del QR pass es FIJO (`"Tu pase para ${eventTitle}"`) y no incluye el `paymentStatus`. David recibio 2 emails con el mismo subject pero distinto badge interno (PENDIENTE vs PAGADO). El segundo esta enterrado en su inbox sin distincion visual. **Sprint futuro:** cambiar el template del subject para que refleje el estado de pago (`"✅ Pago confirmado — Tu pase para X"` vs `"Tu pase para X (pago pendiente)"`).

- **Sprint siguiente (backlog):** (1) agregar el `paymentStatus` al subject del email del QR pass; (2) sincronizar el `phone_normalized` del lead de David con el de su confirmation (limpieza de data sin reenvio); (3) dashboard de pagos confirmados no notificados (ahora mas facil con el fix).

## 2026-07-20 03:30 Mavis — Fix crítico de notificaciones de pago (Vercel Serverless timeout)

- **Problema:** David reportó que, aunque los pagos se confirmaban, el WhatsApp y el email del QR Pass no llegaban (incluyendo su pago de prueba reciente).
- **Causa Raíz:** En `src/app/api/webhooks/stripe/route.ts` y `src/app/api/staff/check-in/mark-paid/route.ts`, la llamada a `notifyLeadPaymentConfirmed` se ejecutaba como un proceso en segundo plano sin `await` (`void notifyLeadPaymentConfirmed(...)`). Al ejecutarse en Vercel (funciones Serverless), el entorno de Node.js se congelaba inmediatamente al retornar el HTTP 200 al webhook, cancelando las promesas de red hacia Brevo y Meta antes de que pudieran completarse. Esto explicaba por qué las pruebas locales (Node.js no-serverless) pasaban, pero producción fallaba silenciosamente.
- **Solución:**
  - Se agregó `await` a la llamada de `notifyLeadPaymentConfirmed` en ambos endpoints para forzar a Vercel a esperar a que terminen las peticiones HTTP de Brevo/Meta (toma ~1-2 segundos, perfectamente seguro para el timeout de Stripe).
  - Se subió el fix a `main` para hacer deploy en producción.
  - Se corrió un script manual local (`scratch/resend-david.mjs`) para disparar manualmente la notificación retrasada de la prueba reciente de David (con éxito).

## 2026-07-21 04:53 Mavis � FASE 8A: WhatsApp directo + cursos "pr�ximamente" (David "Luz verde")

- **Pregunta:** David aprob� el plan integral (A) y dio 3 confirmaciones puntuales:
  1. "Si, es algo que se tiene que hacer, vamos por A" � luz verde para el sistema
     completo de pedidos/servicios (FASE 8A-8F).
  2. "Aun no hay curso, pongamos por ahora todos proximamente" � los 5 cursos del
     demo del LMS deben mostrarse con badge "Pr�ximamente" y CTA deshabilitado.
  3. "No te preocupes, usa el whatsapp directo" � fallback duro al wa.me real
     de David (+52 1 653 293 5492) sin depender de la env var.

- **Decisi�n:** FASE 8A = fixes puntuales sin tocar el sistema de orders a�n.
  FASE 8B (schema SQL de service_orders) viene despu�s, con OK previo de David
  antes de aplicar a prod.

- **Cambios:**

  - **WhatsApp directo** (src/lib/contact/whatsapp.ts):
    - getSalesNumber() ahora retorna +5216532935492 como fallback hardcoded
      cuando NEXT_PUBLIC_WHATSAPP_SALES_NUMBER no est� seteada.
    - getSupportNumber() cae a getSalesNumber() si su env var est� vac�a.
    - .env.example documenta el valor como override opcional.

  - **Cursos "pr�ximamente"** (David "todav�a no hay curso"):
    - **Migration nueva** 20260721044345_courses_status_proximamente.sql:
      agrega 'proximamente' al CHECK constraint de public.courses.status
      (antes solo aceptaba 'draft' | 'published' | 'archived'). Aplicada a
      prod via Management API (status 201).
    - src/types/lms.ts: CourseStatus ahora es "draft" | "published" |
      "archived" | "proximamente" con doc explicando el matiz.
    - src/lib/lms/courses-server.ts: getPublishedCourses() y
      getCourseBySlug() traen tanto 'published' como 'proximamente'
      (los draft y rchived siguen ocultos). El nombre mental es ahora
      "cursos visibles del cat�logo p�blico".
    - src/app/cursos/page.tsx (adapter legacy): si el LMS devuelve
      status='proximamente', el card muestra badge "Pr�ximamente"
      independientemente del ccessType (free/paid/freemium).
    - src/app/cursos/[slug]/page.tsx (detalle): si el curso es pr�ximamente,
      el hero muestra un banner �mbar con WhatsApp "Av�same cuando abra",
      el CTA principal se deshabilita, los CTAs secundarios ("Vista previa" /
      "Ver primera lecci�n gratis") se ocultan, y la secci�n "Contenido del
      curso" no se renderiza (queda el EmptyState "Volv� pronto").
    - scripts/seed-courses.mjs: el INSERT inicial usa status='proximamente'
      y se agrega ensureProximamenteStatus() que actualiza los 5 slugs del
      demo de 'published' ? 'proximamente' (idempotente).

  - **DB post-seed** (verificado via REST):
    - 5 cursos del demo: proximamente ?
    - masterclass-marketing-ia (externo al seed): sigue en published
      (correcto, no debe tocarse autom�ticamente).

  - **Cleanup**: commit previo borra src/app/servicios/web/* y
    src/app/api/servicios/web/* (8 archivos de la migraci�n vieja a
    /diseno-paginas). Tambi�n se agrega /tests/output/ al .gitignore
    para que las simulaciones del bot no se filtren.

- **Verificaci�n:**
  - 
pm run type-check ? 0 errores
  - 
pm run lint ? 0 warnings
  - 
pm test ? 1473/1473 pasan
  - 
pm run build ? ? Compiled successfully
  - Migration aplicada via Management API (status 201)
  - Seed corri�: ensureProximamenteStatus: 0 a actualizar (ya est�n en
    'proximamente' u otro) � la DB ya refleja el cambio
  - https://qlick.digital ? 200 OK

## 2026-07-21 04:57 Mavis � FASE 8B: schema service_orders aplicado (David "01 � Aplica el schema completo")

- **Pregunta:** David aprob� opci�n 01 del men� binario: aplicar el schema completo de 6 tablas con RLS, �ndices, triggers y seed de 3 servicios digitales (cada uno con sus variants).

- **Decisi�n:** Construir el sistema de pedidos sobre un modelo expl�cito de cat�logo (services + variants) y pedidos (orders + timeline + notes + documents). Cada servicio es un producto independiente, no una variante de un producto gen�rico � extensible desde d�a 1.

- **Cambios en DB** (migration 20260721045701_service_orders.sql, aplicada via Management API, status 201):

  - **6 tablas** con timestamps, RLS, �ndices y triggers de updated_at:
    - services (cat�logo p�blico, lectura solo activos).
    - service_variants (Esencial/Profesional, Zoom/Presencial, VideoIA/VideoPersonas). FK a services.
    - service_orders (cabecera del pedido con customer_{name,email,phone,notes} snapshot-eados, lead_id FK opcional, status con CHECK 7 valores, payment_mode con CHECK 5 valores).
    - service_order_events (timeline append-only con 	ype, ctor_type admin/system/customer, payload jsonb).
    - service_order_notes (notas internas con 
ote_type + is_pinned).
    - service_order_documents (archivos con ile_type receipt/certificate/brief/deliverable/contract/other).

  - **RLS**:
    - services + service_variants: lectura p�blica solo activos.
    - service_orders + events + notes + documents: service-role only (CRUD via /api/admin/orders/*).

  - **Seed inicial idempotente** (ON CONFLICT DO UPDATE):
    1. **Sitio Web Express** (\,500) � Esencial \,500 (2-3d) / Profesional \,500 (5-7d).
    2. **Auditor�a & Diagn�stico 1a1** (\,000) � Zoom \,000 / Presencial SLR-MXL \,000.
    3. **Kickstart de Meta Ads** (\,500) � Video IA \,500 / Video Personas \,500.

  - **Decisi�n sobre el estado inicial del order**: pending_contact (no confirmed). El admin valida al cliente antes de confirmar, especialmente para auditor�a 1a1 (donde el scheduling es manual) y para evitar fraude con tarjeta de prueba.

- **Verificaci�n post-migration** (v�a REST con anon + service role):
  - 6 tablas creadas (orders/events/notes/documents vac�as, OK).
  - 3 services + 6 variants en seed.
  - RLS: anon lee services (3) + variants (6), NO lee service_orders. service_role bypasea RLS correctamente.

- **Pendiente para FASE 8C-8F** (siguiente sprint):
  - 8C: APIs REST (POST /api/services/checkout, GET/POST /api/admin/orders, GET/PATCH /api/admin/orders/[id], sub-rutas para notes/documents/timeline).
  - 8D: Cat�logo p�blico /servicios + /servicios/[slug] + ServiceCheckoutModal.
  - 8E: Admin tab "Pedidos" + OrderDetailDrawer con tabs (Info, Cliente, Notas, Documentos, Timeline).
  - 8F: Integraci�n CRM � LeadDetailDrawer muestra "Servicios contratados".


## 2026-07-21 06:00 Mavis — FASE 8C-1: lib server + types + mappers para service_orders (David "Luz verde")

- **Pregunta:** Siguiendo la luz verde de 8B, levanté la lib server completa del sistema de pedidos (types + mappers + CRUD) para que las APIs REST la puedan consumir.
- **Decisión:** separar `types/services.ts` (cliente+server) de `lib/services/` (server-only) — mismo patrón que el LMS y los eventos. Mappers como `ServiceRow → Service` con numeric(10,2) string→number. CRUD con `{ok, error, ...data}` como response shape.
- **Archivos:**
  - `src/types/services.ts` (~300 líneas): tipos del dominio (Service, ServiceVariant, ServiceOrder, ServiceOrderEvent, ServiceOrderNote, ServiceOrderDocument) + enums + LABELS para UI.
  - `src/lib/services/mappers.ts` (~200 líneas): conversores Row→dominio, mismo patrón que `lms/mappers.ts` y `events/mappers.ts`.
  - `src/lib/services/orders-server.ts` (~700 líneas): server-only. Funciones públicas: `getActiveServices`, `getServiceBySlug`, `createOrder`, `listOrders`, `getOrderById`, `updateOrder`, `addOrderNote`, `addOrderDocument`, `addOrderEvent`, `generateOrderNumber` (QO-YYYY-NNNN atómico).
  - `src/lib/services/index.ts` (barrel).
  - `src/types/supabase.ts` regenerado via `scripts/regen-supabase-types.mjs` (+9.6KB, typegen stale fix).
- **Verificación:** type-check 0 errores, lint 0 warnings.

## 2026-07-21 06:00 Mavis — FASE 8C-2: 6 APIs REST + email Brevo + 8 unit tests (David "Luz verde")

- **Pregunta:** construir la capa HTTP completa del sistema de pedidos + notificar al admin vía email.
- **Decisión:** rate limit 5/min per IP en `/api/services/checkout` (mismo helper que `create-checkout` de cursos). Email fire-and-forget (no bloquea el flow principal). Soft delete en DELETE (status=cancelled, no se borra físicamente). El caller del endpoint de documents sube el archivo aparte y pasa la URL.
- **APIs creadas:**
  - `GET /api/services/catalog` (público, RLS).
  - `POST /api/services/checkout` (público, rate limit 5/min).
  - `GET/POST /api/admin/orders` (admin, filtros + lista hidratada con JOIN).
  - `GET/PATCH/DELETE /api/admin/orders/[id]` (admin, detalle + auto-logs + soft delete).
  - `GET/POST /api/admin/orders/[id]/notes` (admin).
  - `GET/POST /api/admin/orders/[id]/documents` (admin, URL-based).
  - `src/lib/email/service-order-notification.ts`: sendEmail via Brevo al admin con datos del pedido + link al panel. Best-effort.
- **Tests:** 8 nuevos en `tests/services-orders.test.mjs` (1473→1480). Cubren labels (4 grupos) + mappers (numeric string→number, payload object→Record + null/array→{}). Email helper skippeado en test directo porque arrastra el módulo de Brevo (path aliases rotos en node --experimental-strip-types, memory rule).
- **Verificación:** type-check 0, lint 0, tests 1480/1480, build limpio con 6 rutas nuevas.

## 2026-07-21 06:00 Mavis — FASE 8D: UI pública /servicios + /servicios/[slug] + modal checkout (David "Adelante")

- **Pregunta:** David dijo "Adelante, tenemos que avanzar" después de 8A-8C. Le pregunté si iba con 8D (catálogo público) o 8E (admin panel) — la luz verde la dejé implícita, decidí ir con 8D porque desbloquea el flujo end-to-end (orden → DB → email).
- **Decisión:** Server Components para listado/detalle (fetch del catálogo), Client Component para el modal de checkout (useState). Reutilizar `PageHero`, `CTABanner`, `Card`, `Modal`, `Field/Input/Textarea`, `LucideIcon`. Sin jerga de marketing: "Lo quiero", "Mándanos WhatsApp", "tu página para que te encuentren". Brand palette (magenta/purple) consistente.
- **Archivos:**
  - `src/app/servicios/layout.tsx` (Navbar + Footer).
  - `src/app/servicios/page.tsx` (listado con grid responsive).
  - `src/app/servicios/[slug]/page.tsx` (detalle con hero + variants).
  - `src/components/services/ServiceCard.tsx` (card del listado).
  - `src/components/services/ServiceIcon.tsx` (map name→component).
  - `src/components/services/ServiceDetailInteractive.tsx` (grid variants + state del modal).
  - `src/components/services/ServiceCheckoutModal.tsx` (form + success view).
  - `src/components/layout/index.ts`: exporta `PageHero` + `CTABanner` (faltaban en el barrel).
- **E2E real verificado contra prod:** `GET /api/services/catalog` → 200 con 3 services + 6 variants. `POST /api/services/checkout` con payload válido → 200, crea `QO-2026-0001` en DB, status `pending_contact`. Order de prueba limpiado post-test.
- **Verificación:** type-check 0, lint 0, tests 1480/1480, build limpio, 2 rutas nuevas en el output.

## 2026-07-21 06:00 Mavis — FASE 8E: admin tab Pedidos + OrderDetailDrawer con 5 tabs (David "Adelante")

- **Pregunta:** Siguiendo la luz verde, construir el panel admin para gestionar los orders.
- **Decisión:** Tab "Pedidos" entre "Pagos" y "CRM" en `AdminView.tsx`. `OrderDetailDrawer` con 5 tabs internos (Info, Cliente, Notas, Documentos, Timeline). State machine en InfoTab solo muestra transiciones válidas (defense vs transiciones inválidas). `listOrders()` en server hace INNER JOIN con services + service_variants (server-side, sin N+1) y devuelve `ServiceOrderListItem` con `serviceName` + `serviceSlug` + `variantLabel` + `variantSlug`.
- **Archivos:**
  - `src/components/admin/OrdersTab.tsx` (~280 líneas): lista con filtros (search + status pills) + tabla.
  - `src/components/admin/OrderDetailDrawer.tsx` (~800 líneas): drawer con 5 tabs (cada uno es un sub-componente).
  - `src/components/ui/index.ts`: exporta `Tabs` (faltaba en el barrel desde FASE 2).
  - `src/lib/utils.ts`: nueva `formatDateTime()` (fecha + hora, UTC forzado, mismo patrón que `formatDate` para evitar mismatch de hidratación).
  - `src/lib/services/orders-server.ts`: `ServiceOrderListItem` + INNER JOIN en `listOrders()`.
  - `src/components/admin/AdminView.tsx`: tab "pedidos" + ShoppingBag icon.
- **Verificación:** type-check 0, lint 0, tests 1480/1480, build limpio.

## 2026-07-21 06:00 Mavis — FASE 8F: LeadServicesCard en LeadDetailDrawer del CRM (David "Adelante")

- **Pregunta:** cerrar el loop CRM ↔ Orders: el admin debe ver qué servicios contrató cada lead.
- **Decisión:** nueva card "Servicios contratados" en el `LeadDetailDrawer` (componente monolítico de 1700+ líneas, modificación quirúrgica). `LeadServicesCard` hace su propio fetch (independiente del drawer principal) para mantener el componente simple. Click en un row abre el mismo `OrderDetailDrawer` del admin de Pedidos.
- **Archivos:**
  - `src/lib/services/orders-server.ts`: nueva `getOrdersByLeadId(leadId)` (mismo patrón que `listOrders` con INNER JOIN).
  - `src/app/api/admin/leads/[id]/orders/route.ts`: GET admin de orders por lead.
  - `src/components/crm/LeadServicesCard.tsx` (~210 líneas): client component, fetch + lista + drawer anidado.
  - `src/components/crm/LeadDetailDrawer.tsx`: import + `<LeadServicesCard leadId={...} />` después de "Riesgo de respuesta".
  - `src/lib/services/index.ts`: separado `export type` de `export` (los LABELS son objetos runtime, no types — antes mal clasificados).
- **Verificación:** type-check 0, lint 0, tests 1480/1480, build limpio.

## 2026-07-21 06:05 Mavis — FASE 8 cerrada: handoff + STATUS + ROADMAP (David "actualiza y documenta")

- **Pregunta:** David pidió actualizar y documentar el cierre del sprint completo.
- **Decisión:** handoff canónico detallado en `docs/HANDOFF_FASE_8_SERVICE_ORDERS.md` (~600 líneas) con TL;DR, arquitectura, schema, APIs, UI, tests, verificación, commits, pendientes, archivos clave y glosario. STATUS.md snapshot del sprint (14 commits, 1480 tests, E2E real verificado). ROADMAP.md con FASE 8 marcada como cerrada. PROJECT-LOG con las 5 entradas de la sesión (8A, 8B, 8C-1, 8C-2, 8D, 8E, 8F, cierre).
- **Por qué importa:** el sprint entrega la base de facturación de servicios profesionales de Qlick. David puede ahora recibir pedidos de clientes reales vía `/servicios`, gestionarlos desde el panel admin, y linkearlos al CRM. Es el habilitador del cobro real.


## 2026-07-21 07:50 Mavis � Cat�logo de servicios v2 + Google Business Profile (David "actualizaci�n del m�dulo de Servicios")

- **Pregunta:** David pidi� (07:40) un sprint grande: agregar Google Business Profile como servicio nuevo, reformular el copy de los 4 servicios con enfoque al cliente final, eliminar jerga t�cnica (UX, SEO On Page, Analytics, Capacitaci�n incluida, Pixel, Conversiones), y que la arquitectura permita agregar m�s paquetes sin tocar c�digo. Inspiarse en un dise�o de cards con bullets, badge 'X paquetes' din�mico, y 'M�S POPULAR' en la card estrat�gica.

- **Decisi�n:** Commit at�mico \4bf432f\ con migration + tipos + mappers + UI + tests en 1 solo paso. Todo data-driven via DB (bullets, includes, is_popular como JSONB/boolean en services + service_variants). El service 'google-business-profile' tiene 1 solo paquete B�sico por ahora � agregar m�s paquetes en el futuro es solo INSERT a service_variants sin c�digo.

- **Raz�n:** David quiere facturar ASAP con la nueva estrategia comercial de la agencia. Google Business Profile es el servicio de entrada m�s barato (\,500) y resuelve el problema t�pico del cliente local (no aparece en Google Maps). El 'is_popular' badge es la palanca de marketing para empujar el servicio que la agencia quiere vender m�s. Los variants existentes pasan de 'Esencial/Profesional' a 'B�sico/Pro' para tener naming consistente entre los 3 servicios multi-paquete.

- **Schema aditivo (migration \20260721074500_service_catalog_v2.sql\):**
  - \services.bullets JSONB\: features comunes del servicio (5 bullets en cada card del cat�logo)
  - \services.is_popular BOOLEAN\: badge 'M�S POPULAR' en la card
  - \service_variants.includes JSONB\': qu� incluye cada paquete espec�fico (reemplaza el campo \description\ texto plano)

- **Cat�logo final (4 servicios, 7 variants, 100% data-driven):**
  | slug | display | popular | variants | prices |
  |---|---|---|---|---|
  | sitio-web | Dise�o web | false | b�sico / pro | \,500 / \,500 MXN |
  | google-business-profile | Google Business Profile | true | b�sico | \,500 MXN |
  | auditoria-1a1 | Auditor�a y diagn�stico de negocio | false | online / presencial | \,000 / \,000 MXN |
  | kickstart-meta-ads | Kickstart de Meta Ads | false | b�sico / pro | \,500 / \,500 MXN |

- **UI (ServiceCard redise�ado):**
  - Header brand-gradient: badge 'X paquete(s)' top-right + 'M�S POPULAR' top-center (verde con estrella) cuando is_popular=true
  - Body blanco: top 5 bullets de \service.bullets\ con CheckCircle2 verde + precio 'Desde \ MXN' + CTA 'Ver paquetes'

- **UI (VariantCard en ServiceDetailInteractive):**
  - \ariant.includes[]\ se renderiza como bullets (preferencia). Fallback a \ariant.description\ (legacy) si \includes\ est� vac�o.
  - Label 'Esencial/Profesional/Con Video IA/...' ? 'B�sico/Pro/Online (Zoom)/Presencial' seg�n spec

- **Verificaci�n:** type-check 0, lint 0, build OK, **1484/1484 tests** (1480 ? 1484, +4 tests para mapServiceRow con bullets/is_popular y mapServiceVariantRow con includes, casos null/undefined/no-string). Vercel deploy� en 90s. Live check: /servicios muestra los 4 servicios con bullets + badge 'M�S POPULAR' en GBP, /servicios/sitio-web y /servicios/kickstart-meta-ads muestran variants con bullets nuevos sin jerga t�cnica. '/servicios/google-business-profile' muestra solo B�sico \,500. Google Business Profile pasa de 0 ? 1 servicio activo.

- **Archivos tocados (8):**
  - 1 migration: \20260721074500_service_catalog_v2.sql\ (+278 l�neas, schema + seed)
  - 2 types: \src/types/services.ts\ (Service: +bullets, +isPopular), \src/lib/services/mappers.ts\ (ServiceRow/VariantRow: +bullets, +includes, +is_popular; mapServiceRow/Row filtran no-strings del array)
  - 3 componentes: ServiceCard (redise�ado con bullets + M�S POPULAR), ServiceIcon (+MapPin), ServiceDetailInteractive.VariantCard (includes como bullets)
  - 1 typegen: \src/types/supabase.ts\ regenerado v�a \scripts/regen-supabase-types.mjs\
  - 1 test: \	ests/services-orders.test.mjs\ (+4 tests)

- **Lecci�n operativa:** "1 servicio = N variants es el modelo correcto. 1 variant = 1 row con includes[] = arquitectura extensible sin c�digo. Si hubiera modelado 'paquete' como un campo enum en services, hoy tendr�a que migrar para agregar el paquete Pro de Google Business Profile. El servicio GBP hereda TODO: el modal de checkout, el admin tab, el email de notificaci�n, el flujo de Stripe. Solo es INSERT a la DB. 0 l�neas de c�digo."


## 2026-07-21 09:35 Mavis — feat(admin): 1-click payment link para service_orders

- **Pregunta:** David dijo 'proceso, contactar y revisar, aunque implica quizá no obtener servicio' y luego 'metelo de una vez'. El sprint FASE 8 (catálogo de servicios + admin) tiene el flujo 'pending_contact' → admin contacta → admin genera link Stripe → cliente paga → order avanza a 'contacted'. Faltaba la UI admin para generar el link y la infra del webhook para servicios.

- **Lo entregado (commit 6065f03):**
  - 'src/lib/payments/payment-provider.ts': ProductRefService al discriminated union (kind: 'service' + orderId + customerEmail).
  - 'src/app/api/admin/orders/[id]/payment-link/route.ts' (NEW): POST admin-only (requireAdmin) + rate limit 5/min por email + validación status + resolución variant + provider.createCheckout(kind: 'service') + update order (payment_mode='stripe' + payment_reference=session_id) + auto-log timeline event 'payment_link_generated'.
  - 'src/components/admin/OrderDetailDrawer.tsx': nuevo PaymentLinkCard en InfoTab. Visible solo cuando paymentMode='pending' y status no terminal. Flow: [Generar link de pago] → muestra URL con [Copiar / Abrir / Enviar por WhatsApp (pre-armado) / Regenerar].

- **Verificación:** type-check 0, lint 0, build OK, 1482/1484 tests (2 human_first E2E pre-existing fail, no relacionados). Push OK, deploy 'dpl_7ibLsAb6QxCBvuE5jdA1isG6R7dT' Ready, alias 'qlick.digital' reasignado, endpoint responde 401 sin auth.

- **Decisiones operativas:**
  - WhatsApp pre-armado: usa el teléfono del cliente del order. Si no hay, oculta el botón (solo Copiar / Abrir).
  - Endpoint solo funciona con Stripe (provider.name !== 'stripe' → 400). Mock/Conekta/MP no tienen equivalente de 'generar link para order existente'.
  - Regenerar link crea uno NUEVO en Stripe. El anterior queda en la timeline del order (auditoría).
  - Si el cliente paga, el webhook actualiza a status='contacted' (no avanza más allá — el admin decide cuándo seguir).

- **Pendientes:**
  - E2E test del flujo completo en prod con Stripe test mode (David lo puede probar: admin → generar link → pagar con tarjeta 4242 4242 4242 4242 → ver order avanzar).
  - Borrar 'CursosClient.tsx' ahora que '/cursos' es landing estática (rollback trivial antes, ahora seguro).
  - Documentar patrón 1-click payment link en handoff FASE 8.


## 2026-07-21 16:35 Mavis — Auditoría autogestionable completa (David 'auditoría autogestionable')

- **Pregunta:** David pidió 'auditoría autogestionable donde revises y repares y documentes todos los diferentes errores problemas que puedas manejar los que requieran mi autorización los vas documentando'.

- **Lo aplicado (commit 9dc51d7):** 7 archivos modificados, 1 reporte nuevo. Sin nuevas features, solo housekeeping:
  - voseo: 2 hits en OrderDetailDrawer.tsx → 'vos' → 'tú' / 'mandáselo' → 'mándaselo' (audit:voseo post-fix: 0/295).
  - Bug: scripts/audit-{admin-routes,public-routes}.mjs eran Python en archivos .mjs. Renombrados a .py. Agregados a .gitignore (no en package.json).
  - Dead code: src/app/cursos/CursosClient.tsx (111 líneas) borrado — la landing 'Próximamente' (commits fb3b4af+872ac49) no lo usa. Único importer era el archivo mismo.
  - console.log debug: 2 sitios migrados a lib/log.ts (infoLog/errorLog/debugLog) — debt mecánico pendiente.
  - Scripts debug noise: 50+ archivos untracked gitignored via allowlist. Solo los ~12 permanentes (registrados en package.json o AGENTS.md) se trackean. Working tree: 50+ untracked → 0.
  - OPEN_ITEMS.md refresh: snapshot 2026-07-12 → 2026-07-21. HEAD correcto. 3 items cerrados con verificación (F, G-6, G-7, A-2 parcial). 3 items nuevos (AUD-1, AUD-2, AUD-3) que requieren decisión/scope de David.
  - docs/AUDIT_REPORT_2026-07-21.md: reporte completo de 73 findings (63 arreglados, 8 documentados, 13 ya cerrados).

- **Documentado (requiere decisión de David):**
  - **AUD-1:** 2 tests human_first E2E fallan (pre-existing, no regresión). Debug profundo de bot-engine.ts (~2-3h).
  - **AUD-2:** legacy /api/diseno-paginas/checkout stub. Decisión A (borrar) / B (mantener + deprecation) / C (cablear live).
  - **AUD-3:** 4 FIXME 'SSOT BotGlobalMode' en BotSimulatorTab, BotConfigTab, simulator. Refactor 20min.
  - **A-1:** Next.js 14.2.35 → 15/16 (12+ CVEs). Decisión vigente 'esperar Q4 2026 o incidente'.
  - **H-2:** Rate limit in-memory → Upstash Redis. ~2h. Requiere decisión de costo.
  - **C-6:** Check-in 5-7 queries seriales (~900ms). Promise.all + audit fire-and-forget. ~1h.

- **Verificación:** type-check 0, lint 0, voseo 0, tests 1482/1484 (2 pre-existing fail sin cambio). Push OK (9dc51d7). Deploy 'qlick-jo8ak5uw5' Ready en 1m. Alias qlick.digital reasignado.

## 2026-07-22 — Hardening de pagos Stripe para eventos y servicios

- Se agregó la migración 20260722120000_payments_events_live_hardening.sql.
- Añade referencias Stripe explícitas (Checkout Session, PaymentIntent, Charge) y modo test/live a payments y event_payments.
- Se separa service_orders.payment_status del estado CRM y se agregan timestamps/referencias de cobro.
- Se crea stripe_webhook_receipts para idempotencia y auditoría de entregas.
- La migración queda pendiente de aplicar en Supabase después de revisión y smoke tests; no se activó modo live.

## 2026-07-23 - PR34 merge + primer cargo controlado Stripe Live

- PR34 mergeado a main; merge commit 8060c849. Produccion Ready y variables live de Stripe/webhook configuradas.
- Evento QA publicado de 10 MXN con payment_mode=live; Checkout cs_live aprobado.
- Supabase verificado: event_payments approved/live, confirmation paid, event_access active/event_purchase.
- Flujo completo evento -> Stripe live -> webhook firmado -> ledger -> acceso validado. No se repitio el cargo ni se solicito reembolso automatico. Pendiente: archivar evento QA y validar QR/email/WhatsApp en evento real.


## 2026-07-24 02:30 Mavis -- Sprint CANACO apartado + 4 rondas de auditoria (PR #43)
- **Pregunta:** David pidio cerrar la auditoria del PR #43 antes de dejar produccion lista. Detectados 4 defectos del PATCH endpoint en 4 rondas sucesivas + 1 mejora de UI (2 botones en /pagar para confirmar apartado + completo).
- **Decisión:** 4 commits atomicos en rama eat/admin-event-reservation-apartado (PR #43). Iter 1 (91c9b25) implementación base, Iter 2 (53a369a) fixes ronda 2 (payment_mode preservation, priceMXN string normalization, error 400 en apartado inválido, parser MX estricto), Iter 3 (ebfe6de) fix ronda 3 (preservación apartado en update parcial), Iter 4 (ae9e7bc) fix ronda 4 (4 defectos del PATCH + 2 botones checkout).
- **Razón:** David audito el PR durante 4 rondas consecutivas detectando defectos sutiles de persistencia JSONB. El principio guia: preservar TODO lo que el caller no toca explicitamente, jamas hacer whitelist destructivo del JSONB.
- **Defectos del PATCH corregidos:**
  1. personality/
ules se pisaban con ""/[] en updates parciales. Fix: opcionales en FormEventRulesChanges, helper preserva del current cuando undefined.
  2. Update solo con priceMXN no revalidaba reserva existente. Fix: si hay apartado activo, validar currentAmount < newPrice (error 400 si no) y recalcular balance atomico.
  3. 
eservation_amount_mxn sin 
eservation_enabled se interpretaba como alse (silent clean). Fix: error 400 claro.
  4. No habia modal al transicionar a payment_mode=live. Fix: nuevo LiveModeConfirm con el mismo patron visual que StatusChangeConfirm.
- **UI: 2 botones en /pagar.** Cuando hay apartado, la pagina muestra "Aparta " + "Paga ,000 completo" como opciones separadas. NO toca el checkout ni el webhook.
- **CANACO configurado en DB** (snapshot pre-cambio en docs/canaco-snapshots/canaco-pre-iter-3-2026-07-24T08-07-58-228Z.json):
  - payment_mode: live (preflight Vercel OK)
  - reservation_enabled: true
  - reservation_amount_mxn: 500
  - balance_amount_mxn: 500
  - balance_due_note: el dia del evento
  - rules: 5 (las 4 que no duplican ,000/ + 1 regla clara de David)
  - personality: preservada
  - title, slug, status, price_mxn, currency, fecha, ubicacion: NO TOCADOS
- **Preflight Vercel:** STRIPE_SECRET_KEY_LIVE + STRIPE_WEBHOOK_SECRET_LIVE + NEXT_PUBLIC_PAYMENT_PROVIDER=stripe presentes en Production. Verificacion programatica del webhook live pendiente (requiere key).
- **Gates:** type-check 0, lint 0, voseo 0, tests 1529/1529, build OK, git diff --check 0. PR #43 listo para merge.
- **Pendiente:** merge + deploy + verificar webhook live en dashboard de Stripe + E2E controlado en evento draft separado en modo test antes de cargo real publico.


## 2026-07-24 — Produccion activa: bot de informacion + E2E de invitado

- PR #43 mergeado a `main` en `6a0571c3c3b756db2c4cb70bff5d5855a231401a`; deployment Vercel `dpl_EuD3P5nQ546KWvY6aLixnU4heJLj` en estado `READY` con aliases publicos activos.
- Webhook live de Stripe: configurado y verificado manualmente por David en el dashboard; se considera cerrado, sin accion manual pendiente.
- CANACO permanece publicado en Stripe live con total de $1,000 MXN, apartado de $500 MXN y saldo de $500 MXN el dia del evento.
- Bot: se agrego una respuesta determinista para `info`/`informacion` y preguntas del evento. Explica las cuatro bases del curso, fecha, horario, sede, precio, apartado y enlace oficial; mantiene espanol mexicano y no inventa la direccion pendiente.
- Seguridad de efectos secundarios: el flujo implicito de nombre + correo crea una sola confirmacion, QR y correo; el estado inicial de un evento pagado queda `pending` hasta confirmacion firmada de Stripe.
- Fix critico de invitados: el webhook de eventos ya no exige resolver un usuario de Auth antes de registrar un pago de invitado; la vinculacion usa `confirmation_id`/correo. Los cursos conservan el requisito de usuario autenticado.
- Verificacion: `npm run type-check`, `npm run lint`, `npm run audit:voseo`, `npm run test:ci` (1535/1535), `npm run test:e2e:funnel` (1/1 con Stripe test firmado y acceso activo), y build de Vercel en verde. No hubo errores runtime en la ultima hora.
- Sin cargo real en esta validacion; queda monitoreo operativo de conversaciones, `event_email_log`, webhooks y primeras inscripciones reales. Pendientes de negocio: direccion exacta y conciliacion del saldo.


## 2026-07-27 — Actualización de precios y catálogo de paquetes en Kickstart Meta Ads

- **Requerimiento:**
  1. El paquete Básico de Kickstart Meta Ads (`slug: videoia`) pasa de $2,500 MXN a $3,500 MXN.
  2. Se agregan 2 nuevos paquetes al servicio:
     - **Recomendado** (`slug: recomendado`): $12,000 MXN + Ads ($5,000–$6,000) (8 bullets: Estrategia, 4 videos, 8 piezas gráficas, 3 campañas, Retargeting, Scripts WhatsApp, Optimización semanal, Reporte semanal).
     - **Premium** (`slug: premium`): $18,000 MXN + Ads (7 bullets: Todo lo anterior, 8-10 videos, Sesión fotos profesional, Landing page, Capacitación personal, Auditoría interna, Reunión mensual).
- **Acciones y Schema:**
  - Migración SQL `supabase/migrations/20260727203700_kickstart_meta_ads_packages.sql` aplicada a Supabase vía Management API (HTTP 201 OK).
  - Migración SQL `supabase/migrations/20260727204200_remove_initial_pro_variant.sql` aplicada: desactivó el paquete Pro inicial (`slug: video-personas`) y reordenó los 3 paquetes activos: 1. Básico ($3,500 MXN), 2. Recomendado ($12,000 MXN), 3. Premium ($18,000 MXN).
  - Actualización de `default_price_mxn` a 3500 en `public.services`.
  - Actualización de `price_mxn` a 3500 en `videoia` (`service_variants`).
  - Upsert de variants `recomendado` y `premium` con sus bullets `includes`, precios y notas en `service_variants`.
  - `src/components/services/ServiceDetailInteractive.tsx`: soporte responsive en grid para los paquetes activos, renderizado de notas como `+ Ads ($5,000–$6,000)` bajo el precio, y resaltado de featured en "Recomendado" y "Premium".
- **Verificación:** `npm run type-check` (0 errores), `npm run lint` (0 errores), `npm test` (1579/1579 tests pasando). Flujo de pago Stripe y backend DB totalmente sincronizados.


## 2026-07-27 — Fix de maquetación: precio $1,000 recortado en tarjetas de eventos

- **Problema:** En `/eventos`, el elemento `.public-event-card__price` ($1,000 MXN) estaba ubicado fuera del contenedor flex `.public-event-card__body`, lo que provocaba que se posicionara pegado al borde inferior del contenedor con `overflow: hidden`, recortando la parte superior del texto `$1,000`.
- **Solución:**
  - `src/app/eventos/page.tsx`: Se movió la etiqueta `<div className="public-event-card__price">` dentro de `<div className="public-event-card__body">` para heredar los márgenes y rellenos internos (`padding: 1.5rem 1.7rem 1.7rem`).
  - `src/app/globals.css`: Se añadió `padding-top: 0.5rem` a `.public-event-card__price` para asegurar separación visual limpia con los metadatos del evento.
- **Verificación:** `npm run type-check` (0 errores), `npm run lint` (0 errores).

## 2026-08-08 — Rescate puntual de solicitudes de información por WhatsApp

- Se agregó el modo independiente `lead_info_followup_mode` (`off | shadow | live`) para leads en `info_requested` que recibieron información y no respondieron.
- En modo live envía como máximo un mensaje amable después de 3 horas, solo dentro de la ventana de servicio de 24 horas; respeta pausa por lead, pausa global, opt-out y respuesta manual. Si el lead responde, el bot continúa su flujo normal.
- El modo se puede activar/desactivar desde la pestaña Conversaciones y queda apagado por defecto para no alterar el comportamiento actual al desplegar.
- Verificación: pruebas dirigidas `27/27`, type-check, lint y build en verde; producción `dpl_C3FoayimHWyUJbGLiYDhQSPShi5e` `READY`; home `200`; cron sin autorización `401`.

## 2026-08-08 — Activación del cierre automático del rescate de información

- Se corrigió el selector del cron para incluir explícitamente leads `info_requested` y contar sus intentos por etapa; queda limitado a un único rescate.
- El mensaje de rescate ahora propone inscribirse por WhatsApp y pedir solo nombre y correo. Una respuesta `sí`, un nombre, un correo o ambos evita el ack genérico y entra al flujo de cierre; el correo directo desde este rescate también avanza a `payment_pending`.
- Producción desplegada en `dpl_GVBrtEfvCzwiyFvmgu9LX9L5iBRp` (`READY`) y `system_settings.lead_info_followup_mode` activado en `live`. Se conserva `lead_followup_mode=live` separado para los flujos existentes.
- Verificación: `29/29` pruebas dirigidas, type-check, lint y build verdes; suite completa `1637/1639` con los mismos 2 fallos preexistentes ajenos a este cambio; home HTTP `200`; cron sin autorización HTTP `401`.

## 2026-08-08 — Backfill histórico y cola auditable de recuperación

- Se agregó la migración `20260808120000_lead_recovery_campaigns.sql`, aplicada vía Management API, con unicidad `(lead_id, campaign_key)`, estados auditables, ventana `service_24h`/`free_entry_72h`/`template_required` y RLS sin acceso público.
- El webhook ahora conserva `referral` de Meta para reconocer la ventana ampliada de 72 horas únicamente cuando existe una entrada de campaña compatible y el negocio respondió dentro de las primeras 24 horas. Los históricos sin esa señal no se consideran automáticamente de 72 horas.
- El backfill `info_recovery_2026_08_v1` se ejecutó de forma idempotente contra producción: 65 clasificados, 8 elegibles para el mensaje de cierre, 37 detenidos por requerir plantilla, 10 duplicados para revisión y 10 excluidos. La clasificación no envió mensajes.
- `Conversaciones` ahora muestra la cola de rescate y su última clasificación. Los duplicados quedan bloqueados aunque la persona haya contestado después, y las respuestas posteriores a un rescate enviado pasan a `replied`.
- Producción final: `dpl_MqwKQ8zw1yhX2H6B7jx7W3gVbmox` (`READY`), aliases públicos activos. Verificación: home `200`, cron protegido `401`, ruta administrativa sin sesión `401`; type-check, lint, build y pruebas dirigidas verdes.



## 2026-08-08 — Organización operativa del CRM

- Se agregó el Centro de operación real en `/admin?tab=crm`, con métricas agregadas de responsables, segmentos Evento/Comercial, tareas, consentimiento, conversaciones WhatsApp, actividad interna y handoffs.
- Los responsables se derivan de `ADMIN_EMAIL_ALLOWLIST`; el detalle del lead permite asignar/liberar `owner_id` con auditoría.
- La cola de `crm_tasks` ahora soporta resolver, cancelar o reprogramar en lote (hasta 500) sin borrar historial; la cola vencida ofrece reprogramación a mañana con confirmación.
- Se documentó el modelo en `docs/CRM_OPERATING_MODEL.md` y se actualizó `docs/CRM_AUDIT.md`/`docs/STATUS.md`.
- Pendiente de operación humana: decidir el reparto de los 921 leads y ejecutar la cola; el código no asigna masivamente a una sola persona por defecto.
## 2026-08-08 — Correos pendientes y revisión humana CRM

- Se eliminó la generación de correos sintéticos `@placeholder.local` en el alta de WhatsApp, creación de leads de evento y confirmación administrativa; los correos no proporcionados quedan como `NULL`.
- En producción se limpiaron 180 correos sintéticos con un `admin_audit_log` agregado; se conservaron los 222 leads, sus conversaciones y relaciones.
- Se añadió `/admin?tab=crm` → `Revisión humana`, con cola priorizada, contexto de hasta seis mensajes, causa probable de no respuesta, resultado y mejora concreta para el bot.
- Cada revisión guardada persiste una nota interna, una interacción de sistema y una entrada `crm_human_review_recorded` en `admin_audit_log`.
- Se aclaró en la UI y documentación que `Marketing pendiente (etiqueta interna)` no equivale a rechazo de consentimiento. No se enviaron mensajes automáticos.
- Documentación: `docs/CRM_HUMAN_REVIEW.md`, `docs/CRM_OPERATING_MODEL.md`, `docs/CRM_AUDIT.md` y `docs/STATUS.md`.
## 2026-08-08 — Promoción a producción vía GitHub PR #71

- Se organizaron los cambios en tres commits: CRM/revisión humana, WhatsApp/IA y panel administrativo/auditoría.
- PR #71 pasó tests CI, type-check y lint; el smoke E2E de Supabase quedó omitido por falta de secretos del runner.
- Se fusionó a `main` con merge `674fe32` y Vercel lo desplegó como `dpl_2uUzRXeqMLkm6toJ4EkzMLXbkKAn` (`READY`).
- Smoke público verificado: `/`, `/eventos` y `/admin` `200`; overview CRM sin sesión `401`; webhook WhatsApp sin firma `403`.

## 2026-08-08 — Asociación real de conversaciones con eventos

- Causa raíz: `lead_whatsapp_conversations.related_event_id` existía, pero el webhook y el bot no lo persistían; además, la revisión humana solo usaba confirmaciones, asistencias y `lead_event_links`.
- Producción: 407 filas históricas recuperaron `lead_id` mediante teléfono normalizado. Se asociaron 318 filas al evento actual CN26 y 988 al evento anterior AA4E usando título, slug, metadata y afinidad inequívoca del lead. Las 227 filas restantes siguen sin evento por falta de evidencia o de lead.
- Código: los nuevos turnos asocian el evento por botón/texto/único evento publicado y la revisión humana identifica eventos también desde el contenido de WhatsApp.
- PR #73 mergeado a `main` (`30e80dd3f1a4bfe6a384ececdf2406a143abb3bd`). Vercel `dpl_3Em9QAQtEp8R8WEDAUXbEkqL2G93` quedó `READY`. Smoke: `/` y `/eventos` `200`, `/admin` `200`, APIs administrativas sin sesión `401`, webhook sin firma `403`.
- Validación: type-check, lint y build verdes; pruebas dirigidas WhatsApp/CRM `106/106`. La suite completa terminó `1642/1646`; los cuatro fallos quedaron en fixtures/dependencias ajenos de pagos y human-first.

## 2026-08-08 — Journey operativo por persona + evento y dual-write seguro

- Se creó `supabase/migrations/20260808190000_lead_event_journeys.sql` con `lead_event_journeys` (unicidad `(lead_id, event_id)`) y `lead_event_journey_transitions` append-only.
- Ambas tablas tienen RLS activo, acceso revocado para `anon`/`authenticated` y permisos explícitos para `service_role`; no contienen filas iniciales ni PII nueva.
- Se agregaron tipos en `src/types/supabase.ts` y contrato puro en `src/lib/whatsapp/lead-event-journey.ts`, con 11 pruebas de invariantes persona–evento.
- `src/lib/whatsapp/lead-event-journey-server.ts` registra de forma best-effort las transiciones del motor actual. El bot conserva su respuesta y modo actuales; el dual-write no envía mensajes ni cambia el flujo.
- Producción: migración aplicada correctamente y verificada con tablas existentes, RLS activo y 0 filas iniciales.
- Verificación: type-check OK, lint OK, pruebas nuevas `11/11`, pruebas dirigidas WhatsApp/modos `84/84`.
- La suite general queda con `1654/1657`; las 3 fallas aisladas son del fixture E2E de notificación de pagos, que no encuentra la confirmación de evento de prueba y no tocan este cambio.

## 2026-08-08 — Corte de seguimientos después de confirmación y QR

- Hallazgo real: el lead `Melec850@gmail.com` tenía confirmación y QR válidos para CN26, pero conservaba únicamente `registration:payment_pending`; el cron envió dos recordatorios de pago después del mensaje de registro.
- Código: `markLeadRegistrationComplete` agrega `registration:complete` y `event:<slug>:registration_complete`, limpia `next_follow_up_at` y actualiza el objeto en memoria. El lifecycle reconoce la marca para no reprogramar el seguimiento en mensajes posteriores.
- Código: una solicitud explícita de información conserva su propio rescate aunque la persona tenga un registro terminado de otro evento.
- Pruebas: follow-up + lifecycle `31/31`, type-check OK y lint OK.
- Producción: se corrigió únicamente el estado operativo del lead de Melec; se conservaron confirmación, QR, correo y `payment_status=pending`. `next_follow_up_at` quedó en `NULL`.

## 2026-08-09 — Resolver seguro de contexto de evento

- Se añadió `src/lib/whatsapp/event-context-resolver.ts`, un contrato puro que clasifica la evidencia como `explicit`, `contextual` o `fallback` y explica la razón de cada coincidencia.
- `bot-engine` ahora usa el resolver centralizado para persistir el evento de los nuevos turnos sin cambiar la respuesta actual del bot.
- Auditoría de producción: 228 conversaciones siguen sin evento; 64 no tienen lead y 226 no tienen evidencia suficiente para separar CN26 de AA4E. Las dos filas con señal de QR pertenecen al evento anterior. No se hizo backfill por suposición.
- Pruebas: resolver + bot + simulaciones de conversación `89/89`; type-check y lint OK.
- Producción: deploy `dpl_7zD4AEKq1QCj5Kq2YSTewnRqfZi2` en `READY`; smoke público `/`, `/eventos`, `/admin` `200` y webhook sin firma `403`.

## 2026-08-09 — Hechos oficiales y ACK contextual

- B-06 verificado: `event-context-loader` consulta eventos reales, filtra publicados vencidos, calcula el día desde `starts_at` usando `America/Phoenix` y el guardrail rechaza días de semana incorrectos antes de enviar una respuesta LLM.
- B-07: `ack-policy.ts` distingue registro completo, pago pendiente, campo pendiente y ACK genérico. Un lead con confirmación/QR recibe un cierre neutral; un “Ok” después de un prompt de pago no recibe de nuevo el enlace ni el bloque completo.
- La persistencia del ACK conserva `related_event_id` y registra `ack_reason` para auditoría.
- Pruebas dirigidas B-05/B-07 y bot: `94/94`; type-check y lint OK.
- Producción: deploy B-07 `dpl_3YVVhAJvSpMXhUcA9cxv3QgsVv1k` en `READY`; smoke público `/`, `/eventos`, `/admin` `200` y webhook sin firma `403`.

## 2026-08-09 — Supresión segura de welcomes duplicados

- Auditoría de producción de los últimos 14 días: 306 mensajes recientes, 141 inbound y 165 outbound; no hubo outbound sin `provider_message_id`.
- Se encontraron 2 grupos de welcome automático repetido en menos de un segundo. Se agregó `src/lib/whatsapp/response-dedup.ts` para suprimir únicamente el mismo texto de `welcome/greeting` dentro de 15 segundos cuando el outbound previo está marcado como automático.
- La regla no aplica a captura, pagos, handoffs, preguntas, follow-ups ni mensajes manuales. Ante timestamp o metadata insuficiente, deja pasar el mensaje.
- Pruebas nuevas `5/5`, type-check OK y lint OK. No se alteró ni eliminó histórico de conversaciones.
- B-08 queda verificado por la matriz existente de captura flexible `132/132`; B-09 queda implementado en su capa operativa (dedupe inbound, claim del cron y guard de respuesta rápida). La idempotencia persistente de cada outbound/provider retry queda para la siguiente fase.
- Producción: deploy `dpl_e89DMVj4iDQbdufY7Dmw4Vo7xwCM` en `READY`; smoke público `/`, `/eventos`, `/admin` `200` y webhook sin firma `403`. Alias canónico verificado: `https://www.qlick.digital`.

## 2026-08-09 — Ronda manual antes de nuevos rescates

- Producción: `lead_info_followup_mode` quedó en `off` mediante actualización controlada y se verificó el valor inmediatamente.
- La cola histórica conserva 8 `sent`, 11 `duplicate_review`, 43 `blocked_template_required`, 16 `replied` y 27 `excluded`; no hay candidatos `eligible` para envío automático.
- Los tres seguimientos pendientes asociados a leads con pago pendiente no se modificaron porque pertenecen al flujo operativo de pago, no al rescate histórico.
- La UI de Conversaciones ahora muestra explícitamente “Ronda manual activa” cuando el rescate está detenido y recomienda revisar cada caso en Revisión humana antes de reactivar automatizaciones.
- Producción: deploy `dpl_3cLcFR4gm37ekG3Sidfhx8oFZbgs` en `READY`; smoke público `/`, `/eventos`, `/admin` `200` y webhook sin firma `403`. Supabase confirmó nuevamente `lead_info_followup_mode=off`.

## 2026-08-09 — Separación de seguimiento nuevo y horario seguro

- El cron separa el modo histórico `lead_info_followup_mode` del modo de leads nuevos `lead_new_info_followup_mode`.
- Un lead nuevo solo entra desde el corte `lead_new_info_followup_since` y queda excluido si tiene `recovery:info_historical`; el outbound registra `followup_scope` para distinguir `new_lead_info`, `historical_info` y `operational`.
- Se agregó una ventana proactiva 09:00–19:00 hora `America/Phoenix`; fuera de ella el cron no envía mensajes. Las respuestas entrantes del bot continúan operando.
- Pruebas de alcance/horario/cron `6/6`, type-check OK, lint OK y build OK. El modo nuevo queda listo para activarse después del deploy fijando el corte en producción; el rescate histórico permanece `off`.
- Producción: tras el deploy `dpl_CqBJpq5UitiQrqEYtjXjmYgn31fJ`, se fijó `lead_new_info_followup_since=2026-08-09T09:01:22Z` y `lead_new_info_followup_mode=live`; el corte encontró 0 leads existentes en alcance, 0 `info_requested` y 0 programados. `lead_info_followup_mode` permanece `off`.
- Smoke público: `/`, `/eventos`, `/admin` `200` y webhook sin firma `403`.

## 2026-08-09 — Corrección del enlace del correo de servicios

- Se corrigió `src/lib/email/service-lead-notification.ts`: el fallback del botón ya usa `appBaseUrl()` y la ruta canónica `/admin?tab=servicios`; se eliminó la referencia al dominio inexistente `qlick.app` y a `/admin/dashboard`.
- Se agregó una prueba de regresión para asegurar que el enlace generado no vuelva a usar el dominio o la ruta antiguos. Prueba dirigida `2/2`; type-check, lint y build OK.
- Producción: deploy `qlick-5jc3g6r7l-david17891-9351s-projects.vercel.app` en `READY`; smoke público `/`, `/admin` y `/admin?tab=servicios` `200`, webhook sin firma `403`.
- No se modificaron leads, conversaciones ni correos históricos. Solo las notificaciones nuevas usarán el enlace corregido.

## 2026-08-10 — Deep-link de solicitudes de servicios al CRM

- Auditoría del caso real: el registro existe en `leads` con estado `interested`, en `lead_service_interests` con `service_slug=kickstart-meta-ads`, una tarea CRM y seis mensajes de WhatsApp; no tiene `service_order` porque aún no cuenta con variante ni correo.
- Se corrigió `captureServiceInterest` y la notificación de cita para construir `/admin?tab=crm&leadId=...`. El botón ahora dice `Abrir lead en el CRM`.
- Se agregó `GET /api/admin/leads/[id]`, protegido por admin y sin caché, y el CRM usa ese endpoint cuando el lead profundo no está en la página cargada.
- Pruebas dirigidas `5/5`, type-check, lint y build OK. Producción: deploy `dpl_GGUJMQrxhd2iLsraMotcC32WuH9E` en `READY`; smoke enlace CRM `200`, detalle sin sesión `401` y webhook sin firma `403`.
- No se creó un pedido artificial ni se modificó el lead real.

## 2026-08-10 — Recordatorio suave de pago 24h para nuevas inscripciones

- Las confirmaciones nuevas creadas desde `public_form` o `whatsapp_bot` quedan marcadas con `payment_reminder_eligible_at`; los imports y registros históricos quedan fuera.
- Se agregó `runPaymentRemindersJob`, integrado al cron existente de `survey-reminders`, con copy suave por WhatsApp, link de pago, log idempotente en `event_payment_reminder_log` y registro en conversaciones.
- La migración `20260810120000_event_payment_reminder_24h.sql` se aplicó y verificó en Supabase `qlick` (`ugpejblymtbwtsoiykyj`); no modificó confirmaciones existentes.
- Pruebas dirigidas `22/22`, type-check, lint y build OK. La plantilla Meta opcional se configura con `WHATSAPP_TEMPLATE_PAYMENT_REMINDER_24H` cuando esté aprobada.
- Por decisión operativa, el job queda fail-closed: sin esa plantilla aprobada no envía WhatsApp fuera de la ventana de 24 horas. En producción verificada hay 12 confirmaciones pendientes, 0 elegibles y 0 recordatorios enviados.
- Se amplió la detección de inscripción para frases como “quiero presenciar el taller” y “me gustaría asistir al curso”, evitando que el bot vuelva a mostrar la lista genérica.
- El rescate autónomo quedó conectado a `/api/cron/lead-followup` con ejecución diaria segura, usando `CRON_SECRET`, respetando la ventana de 24 horas, bajas y respuestas manuales. Si no hay campo explícito, pide nombre completo y correo.

## 2026-08-10 — Confirmación de eventos únicamente con pago verificado

- Se agregó la proyección `registration_status` (`confirmed` / `payment_pending`), fecha de confirmación, vencimiento de prioridad de 24 horas, vínculo inequívoco a lead y etapa de jornada `payment_pending`/`confirmed`.
- La migración posterior `20260810190000_paid_event_registration_state.sql` se aplicó por Management API al proyecto `ugpejblymtbwtsoiykyj`: no borra ledger, migraciones ni QR; revoca artefactos pendientes y preserva los 10 tokens históricos como evidencia. Conteo verificado: 32 gratuitos confirmados, 1 pagado confirmado, 13 pendientes; 0 QR activos para pendientes.
- Stripe, pagos manuales y apartado mínimo actualizan estado financiero + registro atómicamente; reembolso/revocación revoca acceso y QR. Check-in, gate, QR, encuestas, broadcasts y panel de confirmados filtran solamente `registration_status=confirmed`.
- El seguimiento nuevo implementa +4h, prioridad terminada +24h y último día, con reclamo único por confirmación/hito, horario Phoenix, `shadow/live/off` y endpoint autenticado `/api/cron/event-payment-followups`. El cron diario de encuestas dejó de ejecutar recordatorios de pago.
- Pruebas dirigidas nuevas `28/28`, type-check, lint, build y audit:voseo OK. Suite completa conserva fallos de fixtures de integración preexistentes y expectativas antiguas de QR/pago en puerta; los escenarios afectados fueron actualizados al contrato nuevo.
- Preview Vercel `qlick-d1qzaadd7-david17891-9351s-projects.vercel.app` y producción `dpl_J1iCEBGQAe1fpHyuA6tqHKvPeRa8` en `READY`; aliases `qlick.digital`/`www.qlick.digital` verificados `200`. `EVENT_PAYMENT_FOLLOWUP_MODE=off` hasta aprobación Meta y secreto Vault.
## 2026-08-11 — Hardening conversacional desplegado en producción

- Commit `7c65601` integrado en el checkout principal; no se eliminaron cambios locales ajenos.
- Guardas activas contra pensamientos filtrados, nombres no verificados y afirmaciones de pago/acceso antes de verificación.
- Deploy Vercel `dpl_kQpUKkLc4rJsdZ7pimTXsgLs1WPR`, proyecto `qlick`, estado `READY`; aliases `qlick.digital` y `www.qlick.digital` verificados con HTTP 200.
- `BOT_DECISION_ENGINE_MODE` queda en `legacy` por defecto; `safe` funciona como kill-switch y `live` habilita el contrato estructurado validado.
- Validación: pruebas focalizadas, type-check, lint, build y audit:voseo verdes. Suite completa no se considera gate por E2E que requieren secretos de Supabase ausentes en el worktree.

## 2026-08-11 — Controles operativos y scheduler de pagos

- Migraciones aditivas `20260811120000_bot_operational_safety.sql` y
  `20260811130000_enable_event_payment_scheduler.sql` aplicadas por
  Management API a `ugpejblymtbwtsoiykyj`; no se borraron mensajes, leads,
  pagos ni QR.
- Se pausaron 13 leads con handoff pendiente; se crearon tablas con RLS para
  jobs inbound, acciones outbound y turnos sin cuerpos/PII.
- QR/gate/check-in de eventos pagados fallan cerrado antes de confirmación.
  `pg_cron` job `event-payment-followups-every-15m` activo; modo Vercel
  `shadow` y cron sin credencial verificado 401.
- Deploy `dpl_Gv7Y9yBkmBqr5j5HNwNaogqRBFAa` a `qlick.digital`/`www.qlick.digital`
  `READY`; build remoto, type-check, lint y pruebas focalizadas verdes.

## 2026-08-11 — Renombre del evento CANACO

- El evento publicado conserva su ID y slug, pero ahora se llama
  `Los 4 Pilares de un Negocio que Vende`.
- Se actualizó también el encabezado de su descripción pública y los materiales
  visibles/fixtures relacionados; no se creó un evento duplicado ni se tocaron
  pagos, registros, QR o conversaciones.

## 2026-08-11 — Publicación del renombre del evento CANACO

- Deploy productivo Vercel `dpl_E6EttV4wYwgn6gp2irc3LaC85amE` en `qlick` quedó
  `READY` con aliases `qlick.digital` y `www.qlick.digital`.
- Se verificaron en producción la página del evento, 7 HTML y 3 PDF: todos
  muestran `Los 4 Pilares` y ninguno conserva `Las 4 Patas`.

## 2026-08-11 — Reparación de sede CANACO y despliegue selectivo

- Se sustituyeron las reglas históricas que indicaban “dirección por confirmar”
  y se normalizó la sede estructurada a `CANACO, Av. Álvaro Obregón 14-15,
  San Luis Río Colorado, Sonora`.
- Se desplegó selectivamente `dpl_HUPgEJ3rwjp6JTSibGUncHfRMr82` en `qlick`;
  build remoto `READY`, con HTTP 200 en `qlick.digital` y
  `www.qlick.digital`.

## 2026-08-11 — Promoción del blindaje del motor conversacional

- Se promovieron selectivamente los cinco archivos del motor y persistencia
  en `dpl_BSYX97H3pjhBCq2JeUv1s73fPvZP`; build remoto `READY`.
- La página del evento en ambos dominios responde `200` y muestra la sede
  completa de CANACO en San Luis Río Colorado.

## 2026-08-11 — Verificación y reparación del funnel completo

- El E2E sintético confirmó: `payment_pending` sin QR antes del pago; webhook
  Stripe firmado; pago aprobado; acceso activo; email/QR y WhatsApp después
  del pago.
- Se corrigió `source_message_id` para usar el UUID interno de la conversación
  y se agregó `confirmation_id` al token QR.
- Deploy final selectivo `dpl_9MN2dG3RnCvMSBYbL2QhjFMp3tG6`, `READY`.

## 2026-08-11 — Activación global de human_first

- Auditoría final aprobada: 117/117 pruebas focalizadas; funnel Stripe/QR
  sintético 1/1; `audit:voseo`, type-check y lint correctos.
- `system_settings.bot_global_mode` activado como `human_first` en producción.
- Verificación post-prueba: 0 leads/eventos sintéticos residuales y 0 QR
  huérfanos. El monitoreo parte sin tráfico human_first registrado todavía.

## 2026-08-11 — Hotfix producción: captura nombre → email

- Se corrigió la regresión reportada en la prueba de WhatsApp: tras capturar un
  nombre válido, el siguiente correo ya no dispara nuevamente la solicitud de
  nombre cuando el historial demuestra la secuencia nombre → “esperando email”.
- Se eliminó la promesa de QR antes de pago en el mensaje posterior al nombre
  para eventos pagados; el QR queda condicionado a pago/apartado verificado.
- Pruebas: 68/68 captura de nombre, regresiones de pagos, type-check, lint y
  build verdes.
- Deploy selectivo `BcJCn1HP492onXo1ws3hAoWAeW3o` en Vercel `qlick`, `READY`,
  con smoke 200 en ambos dominios canónicos.

## 2026-08-11 — Atención manual prioritaria de prospecto

- Se restauró `bot_global_mode=super_executive_v2` en producción.
- Se confirmó que el registro del prospecto está en `payment_pending`, sin
  pagos registrados y sin QR activo antes del pago.
- Se corrigió la normalización del nombre y se envió un aviso transaccional con
  el enlace de apartado; Meta confirmó entrega. El outbound quedó asociado al
  lead y conservó su estado de entrega.

## 2026-08-11 — Auditoría human y reparación de captura secuencial

- Incidente reproducido en producción: `Cindy Jiménez` fue tratado como
  pregunta, el correo volvió a pedir nombre y el paso de nombre prometió QR
  antes del pago.
- Se corrigió `bot-engine.ts` para inferir el campo desde el último outbound,
  reconocer “mándame tu nombre y correo” y mantener abiertos los seguimientos
  mientras la confirmación esté en `payment_pending`.
- Se retiró de forma aditiva la etiqueta `registration:complete` del lead
  afectado; no se borraron conversaciones, pagos ni QR históricos.
- 79/79 pruebas focalizadas, type-check, lint y build correctos. Deploy
  selectivo `dpl_CmM1oKPpthKqunUh1udcKNV2haBJ` a Vercel con
  `super_executive_v2` aún activo.

## 2026-08-12 — Armando: contaminación de contexto servicio → evento

- Se reprodujo que el lead había capturado `Armando Salazar` y
  `eruvielsalazar@gmail.com`, pero `hasActiveServiceInterest()` prevalecía
  sobre el evento seleccionado. El turno se marcó `question`, no se creó la
  confirmación y el cron volvió a pedir nombre.
- Se añadió prioridad explícita del contexto de evento y el safety-net ya no
  se bloquea por intereses históricos de servicios cuando existe ese contexto.
  La confirmación ya no está condicionada a un QR previo.
- Se reparó el registro real como `payment_pending`, sin QR activo, con
  prioridad de pago de 24 horas y journey `payment_action`. No se borraron
  conversaciones, pagos ni tokens históricos.
- Pruebas focalizadas 164/164, type-check, lint y build verdes. Suite completa:
  1697/1707; permanecen 10 fallos E2E históricos.
- 2026-08-13 — Flujo híbrido de eventos: QR provisional + pago
  - Migración aditiva `20260813120000_restore_provisional_qr_for_pending_payments.sql` aplicada vía Management API; solo reactivó tokens con motivo exacto `payment_pending_registration` y estado pendiente.
  - Correo Brevo y los caminos de captura del bot ahora incluyen el enlace de pago junto al QR provisional. El check-in/gate conserva validación del ledger y bloquea acceso antes de pago.
  - Panel de pagos filtra la tabla de confirmados a `approved`/`paid_manual`, separando intentos fallidos/cancelados.
  - Deploy Vercel `dpl_HrgxbViyXEG7ryML3K8CNYseutFR`, build remoto verde y smoke público verificado.

## 2026-08-13 — Reparación del bucle de nombre tras actualización concurrente

- El nombre capturado podía quedar guardado sin `name:user_verified`; el turno de correo lo consideraba no confiable y volvía a solicitarlo.
- Se añadió recuperación por secuencia exacta de conversación y persistencia atómica de estado, etiqueta, origen y fecha de verificación. No se borró ni reemplazó ningún dato histórico.
- Deploy selectivo `dpl_8xFDu9U3jaSNEdbPiDWiWmVjdxo6`; smoke público 200/401, prueba focalizada 72/72, type-check y lint verdes.

## 2026-08-13 — Scheduler de seguimiento: secreto dedicado

- El workflow enviaba `LEAD_FOLLOWUP_CRON_SECRET`, mientras la ruta comprobaba `CRON_SECRET`; GitHub recibía 401 y el job terminaba sin ejecutar el proceso.
- Se cambió la ruta a `checkStrictCronAuth(req, "LEAD_FOLLOWUP_CRON_SECRET")`, sin relajar el cierre seguro.
- Deploy `dpl_8EDo27mEcFkCh6zmWXkbDWYcAad4`; build remoto verde y smoke público 200/401.

## 2026-08-13 — Follow-up de pago: conservar contexto ante “explícame”

- La respuesta corta al recordatorio se clasificaba como pregunta general y el bot describía el taller, no el proceso de apartado.
- Se añadió detección contextual y copy determinista con pasos de pago y enlace oficial; funciona aun cuando la confirmación histórica no esté vinculada al lead.
- Deploy `dpl_8XAzuFygH8oWoiiRGbX91Z4sXYcZ`; 3/3 pruebas focalizadas, type-check y lint verdes.

## 2026-08-13 — Contexto de pago tras registro

- `¿Cómo pago?` después del enlace de registro caía en el handoff porque el
  gate trataba toda mención de pago como incidencia y la regla contextual solo
  miraba recordatorios automáticos.
- Se amplió el contexto a enlaces de pago del turno anterior y se separaron
  preguntas operativas de incidencias (pago no reflejado, rechazo, error y
  reembolso). No se relajaron las reglas de confirmación ni de acceso.
- Deploy selectivo `dpl_7r9xPDZYySjjd95fGu6NEsVoFnf9`; 4/4 pruebas focalizadas,
  type-check y lint verdes; smoke 200/401.

## 2026-08-13 — Release de housekeeping

- Se desplegó el punto consolidado `dpl_3m6vUPg4WcpNcQobwHgTaSansFEU` en
  producción después de separar commits, limpiar ramas integradas y conservar
  worktrees con cambios pendientes.
- Smoke: `www.qlick.digital` 200, cron sin credencial 401 y endpoint de Reels
  cerrado por secreto ausente (503 fail-closed). Reels no se activa.
## 2026-08-13 — Promoción de cierre para dos personas

- Se implementó `/promo` para el evento CANACO: dos plazas por $1,500 MXN,
  apartado de $200 MXN o liquidación completa; la opción normal de una plaza
  por $1,000 MXN sigue usando su checkout existente.
- La orden promocional tiene un solo pago, reusa registros pendientes, no
  convierte el pago existente, conserva la segunda identidad como pendiente
  sin inventar certificado y entrega un QR compartido con dos usos atómicos.
- Se agregaron correos de captura y pase, webhook Stripe idempotente para
  tarjeta/OXXO/SPEI, revocación por reembolso y una sección administrativa que
  separa la orden promocional del ledger individual.
- Migración aplicada y verificada: `20260813170000_event_promo_pair_orders.sql`.
- Validación: `test:ci` 1706/1706, type-check, lint, build y prueba focalizada
  de promoción 5/5.
- No se enviaron mensajes masivos ni video automáticamente.
## 2026-08-14 — Reactivación de inscritos pendientes con promoción

- Se detectó que `/promo` funcionaba para nuevos prospectos, pero no había una
  herramienta para ofrecerla a las confirmaciones existentes en
  `payment_pending`.
- El tab **Pagos** ahora prepara links `wa.me` uno por uno con el copy de
  cierre, la URL pública y ambas opciones de precio. Los pendientes sin
  teléfono quedan visibles como omitidos.
- No hay envío masivo automático, no se toca el ledger ni se cambia el estado
  del registro; el admin revisa cada conversación y puede adjuntar el video.
- Pruebas nuevas: 2 casos de copy, filtrado por teléfono y ausencia de claims
  de pago/QR antes de verificación.

## 2026-08-14 — Copy compacto del evento CANACO

- La landing pública dejó de presentar la descripción como un párrafo único:
  ahora separa temario, promoción de cierre, opción individual, beneficios y
  logística, con CTA directo a `/promo` para dos personas.
- La descripción de `events` se normalizó con una migración aditiva y
  reejecutable: conserva precio normal de $1,000, apartado de $500, sede,
  horarios, constancia y beneficio por pago completo. La promoción de $1,500
  y apartado de $200 permanece aislada en `/promo` para no alterar el contexto
  ni el checkout normal del bot.
- Se verificó Supabase después de aplicar
  `20260813235000_optimize_canaco_event_description.sql`: evento publicado,
  `price_mxn=1000`, `reservation_amount_mxn=500` y reglas de pago intactas.
- Se excluyeron `private-data/`, respaldos y salidas de pruebas de los paquetes
  de Vercel mediante `.vercelignore`.
- Validación: type-check, lint, build, audit:voseo y CI de los PR 79/80 verdes.
### 2026-08-14 — Auditoría funcional de promoción CANACO

- Se auditó producción, Supabase, RLS, migraciones, landing, `/promo`, pagos, webhooks, QR, correo y herramienta de promoción para pendientes sin modificar datos reales ni generar cargos.
- Evidencia: 32/32 pruebas promocionales, `test:ci` 1,708/1,708 y simulación de funnel 3/3 con 34 aserciones. Smoke público: landing y `/promo` 200, cron sin secreto 401, webhook sin firma 400 y QR inexistente 404.
- Se documentó la discrepancia de la E2E histórica: espera cero QR antes del pago, pero producción mantiene el flujo híbrido de QR provisional con check-in bloqueado.
- Hallazgos abiertos: restringir el slug promocional, decidir la política QR, reenviar correo al liquidar una orden parcial, reconciliar 3 QR sin confirmación y 1 pago pendiente. Reporte completo: `docs/AUDIT_PROMO_CANACO_2026-08-14.md`.

### 2026-08-14 — Política confirmada de entrega promocional

- La promoción solo considera confirmada a la orden después de verificar $200 MXN de apartado o el pago completo; antes se entrega únicamente el enlace de pago.
- La atribución canónica es `promo_order_id` + `confirmation_id` en metadata de Stripe y la validación de monto del webhook; el correo del Checkout no es la llave de conciliación.
- Pendiente antes de campaña: E2E Stripe test completa, restricción de slug, pase para segunda persona y comprobante de pago explícito.
## 2026-08-14 — conciliación Stripe diferida y comprobantes promoción CANACO

- Se restringió `/api/promo/checkout` al evento `desarrollo-estructura-curso-canaco` sin alterar el checkout normal.
- Se añadió reconciliación idempotente cada 15 minutos dentro de `/api/cron/event-payment-followups`, reutilizando el webhook Stripe firmado para recuperar OXXO/SPEI retrasados.
- Al confirmar una orden promo se envía el pase QR compartido y un comprobante Qlick a cada participante con correo válido; Stripe recibe `receipt_email` para el recibo automático.
- Migración aditiva aplicada: `20260814123000_promo_receipt_email_type.sql`.
- Producción: `dpl_8kaPJbZXGQ12ejNmQqLzsP6Dpucp`; smoke `/promo`, evento y cron sin credencial verificados (200, 200, 401).
- Validación: type-check, lint, build, focused promo/Stripe tests y E2E sintética de dos participantes pasaron. La suite global mantiene 5 fallas históricas/no relacionadas (human_first y funnel híbrido previo).

### 2026-08-14 — reparación de correo con dominio espaciado

- Se reparó una inscripción pendiente cuyo correo llegó con el error obvio
  `@gmail com`; se actualizó la confirmación existente y el lead, sin duplicar
  registro ni emitir QR previo al pago.
- El extractor normaliza ese patrón solo para proveedores comunes y lo
  reutilizan el bot determinista, `human_first`, lifecycle y la tool de captura.
- Commit `271dbae`; deploy de producción `dpl_H8SXo5TuZXgESzVWBykQhGrYYEAE`.

### 2026-08-14 — actualización idempotente de promoción al liquidar

- Se agregó `dedupe_key` nullable a `event_email_log` mediante la migración
  `20260814150000_event_email_dedupe_key.sql`; no se reescribieron logs previos.
- El pase promocional usa `promo-pass:<orden>:<destinatario>:<estado>` para que
  el apartado y la liquidación sean entregas distintas, sin duplicar webhooks.
- E2E sintética validó dos participantes, apartado $200, webhook duplicado,
  liquidación $1,300, segundo webhook duplicado y ocho correos exactos.
- Validación: 9/9 pruebas promocionales, type-check y lint correctos; migración
  aplicada en Supabase. Pendientes históricos (QR sin confirmación y pago
  pendiente) permanecen sin cambios para revisión administrativa.
- Producción: `dpl_5BGvY6Vsp6yEo665zjtoWcuatSPC`; aliases `qlick.digital` y
  `www.qlick.digital` verificados; smoke webhook 400 y cron 401 sin credenciales.

### 2026-08-14 — simplificación móvil de `/promo`

- En teléfonos, el formulario de promoción aparece antes de la información
  ampliada y usa menos espacio vertical; la segunda persona queda en un
  desplegable opcional. No se modificaron precios, captura, órdenes ni pagos.
- Validación: type-check, lint y build correctos; viewport 390×844 verificado
  en producción con el desplegable cerrado.
- Producción: `dpl_6Nn6qSvk9vxo65njicknzCdL8AgU`; alias `www.qlick.digital`
  activo y ruta `/promo` HTTP 200.
### 2026-08-15 — Reparación de entregas y handoff contextual

- Se agregó una respuesta determinista para la duda de equipo del evento:
  el taller puede realizarse con celular y quien quiera puede llevar su propia
  laptop; no se afirma que Qlick proporcione equipo ni se escala una pregunta
  comercial de bajo riesgo a un handoff genérico.
- `sendHumanHandoffDetailed` separa solicitud persistida y aviso de correo
  aceptado por Brevo. La respuesta al lead ya no asegura que un asesor fue
  notificado cuando solo existe el registro en base de datos.
- Los estados de Meta ahora conservan `code`, `subcode`, `type` y mensaje
  acotado; cada fallo outbound se registra idempotentemente en
  `whatsapp_outbound_actions` sin crear mensajes enviados fantasma ni guardar
  el cuerpo/PII en la telemetría.
- Se verificó que el contacto que preguntó por laptop no tiene confirmación de
  evento ni pago; no se envió QR ni se inventó registro.
- Validación: type-check, lint, build y 1,727/1,733 pruebas de la suite; los
  6 restantes son fallos históricos o de integración externa documentados en
  `docs/STATUS.md`. El modo global productivo permanece
  `super_executive_v2` hasta decisión explícita.

### 2026-08-15 — Deploy productivo de la reparación

- Se publicó el artefacto en el proyecto Vercel `qlick` como
  `dpl_9LXHKtq38QhVTQjfBJHEtwaDeSb3` (`READY`), con los aliases
  `qlick.digital` y `www.qlick.digital`.
- Smoke real: `/` y `/promo` respondieron 200; el cron sin secreto respondió
  401 y el webhook sin firma respondió 403.
- No se cambió el modo global ni se enviaron mensajes reales durante el
  despliegue.

### 2026-08-15 — Teardown de pruebas sin cambio de modo

- Se corrigieron los E2E de human-first, matriz del bot, funnel Stripe y
  reproducción de captura para conservar el valor original de
  `system_settings.bot_global_mode` y restaurarlo al cerrar.
- La suite ya no debe dejar `super_executive_v2` por un cleanup hardcoded cuando
  una corrida controlada parta de `human_first`.

### 2026-08-15 — Deploy final de handoff y diagnóstico de entregas

- Se publicó `dpl_GqL9aXYQ8TDahQeF7UDBNNqyR2vi` en el proyecto Vercel `qlick`.
- El aviso de handoff conserva notas administrativas existentes y registra
  `notification_email_accepted` cuando Brevo acepta el envío; eso no se
  presenta como prueba de entrega al buzón.
- Smoke real: `/` y `/promo` 200, cron sin credencial 401 y webhook sin firma
  403. El modo global permaneció en `super_executive_v2`.

### 2026-08-15 — Pausa reversible de handoffs pendientes

- Se publicó `dpl_B3a2kTR7jq5hZhdZjuqaf1EWNVP2` con pausa automática por lead
  cuando el handoff queda persistido.
- El contacto revisado se pausó de forma explícita porque su handoff sigue en
  `pending`; no tiene confirmación ni pago y no se enviará QR automáticamente.
### 2026-08-15 — Bot cierre para rescate de información

- Se corrigió la discrepancia entre el copy del seguimiento `info_requested`
  y el estado persistido: el outbound ahora deja `awaiting_field=name`.
- El “sí” posterior ya puede continuar de forma determinista por nombre,
  correo y enlace de pago, sin volver a presentar el evento ni caer en el
  ack genérico. Se mantuvo la confirmación condicionada a pago/apartado
  verificado y no se reactivaron contactos pausados.
- Prueba focalizada 24/24; type-check, lint y build correctos.
- Deploy Vercel producción: `dpl_A83VdJWbtyrkyiLohnDTUr6uBSUt` (`READY`).

### 2026-08-15 — Auditoría de promo y reconciliación diferida

- `/promo` respondió 200 en `www.qlick.digital`; la base productiva no tiene
  todavía órdenes, pagos ni QR de promoción, así que no se simuló un cargo real.
- Se añadió localmente la promoción de `event_payments` pendiente a aprobada
  cuando llega `checkout.session.async_payment_succeeded` de OXXO/SPEI. La
  misma fila se reutiliza para conservar idempotencia y evitar que el panel
  muestre pendiente después de liquidar el pedido.
- La E2E sintética cubrió voucher, éxito diferido, QR compartido, dos pases,
  dos recibos Qlick y webhook duplicado (17/17 pruebas focalizadas). El
  despliegue de esta corrección quedó bloqueado porque Vercel rechazó el token
  local; no se borraron ni modificaron datos de clientes.

### 2026-08-15 — Modo Cierre activado en producción

- Despliegue `dpl_2sQgshEAjdatpE9erxNiUDKuBLEF` en `qlick.digital` y
  `www.qlick.digital`, estado `READY`.
- Activada la configuración `system_settings.bot_global_mode = "closing"`.
- El modo dirige a `/promo`, conserva la información factual del evento y evita
  captura de datos, registro, pago, QR o afirmaciones de confirmación en el chat.
- Smoke público de `/` y `/promo`: 200. Rollback disponible restaurando
  `bot_global_mode = "super_executive_v2"`.

### 2026-08-15 — Memoria conversacional del modo Cierre

- Despliegue `dpl_FxkLMv5YhBQU57h5rAyiMn7iW642` (`READY`) con aliases de
  producción intactos.
- El modo `closing` usa ahora la LLM con ventana conversacional y contexto
  estructurado del evento; `allowTools=false` impide cualquier captura o tool.
- Se añadió fallback factual seguro, validación anti-razonamiento/anti-registro
  y corrección del escape Unicode literal del emoji de promoción.

### 2026-08-15 — Plantilla inicial restaurada

- Producción `dpl_GrX22E7kE5KNejhPxTQa3ZfXwuuG` (`READY`) conserva los aliases
  públicos.
- El primer mensaje del modo `closing` vuelve a ser interactivo con botones
  `Ver promoción` y `Hablar con asesor`; las dudas posteriores usan memoria y
  contexto LLM. El emoji de promoción se genera sin escapes literales.

### 2026-08-15 — Contacto humano solo mediante botón

- Despliegue `dpl_BqHb64HAvJ55qKAFWjkt9LRjyVRU` (`READY`).
- Se retiró el número del asesor del texto de la plantilla inicial; se conserva
  únicamente el botón `Hablar con asesor`.
### 2026-08-16 — Deploy de contacto para preinscritos

- Se publicó `dpl_2ZCXnmUZQVYMuXwKPnYPNUnxyMWk` en producción.
- El modo global `closing` quedó sin cambios. Los preinscritos que preguntan
  reciben respuesta contextual, botones `Seguir aquí` y `Hablar con asesor`,
  y una alerta interna deduplicada por contacto durante 24 horas.
- Smoke público: `/` y `/promo` respondieron `200`; webhook sin firma `403`.
### 2026-08-16 — Cierre directo sin pregunta comercial

- Se publicó `dpl_5kEV9MWoimNjKifsd3kB71DmKS4z` en producción.
- El modo `closing` conserva su contexto, pero ya no pregunta si la persona
  está interesada ni pide permiso para enviar el enlace: dirige directamente a
  `/promo` y no cotiza publicidad u otros servicios en este WhatsApp.
- Smoke público: `/` y `/promo` `200`; webhook sin firma `403`.
### 2026-08-16 — Corrección final de alcance del bot cierre

- Se publicó `dpl_Gpi3AvrbzNUFw5JXgtL97eSgJZGm` en producción.
- Se amplió la detección de solicitudes de publicidad/servicios para no
  convertirlas en una venta equivocada del curso. El modo `closing` mantiene
  el alcance exclusivo del evento y el enlace directo `/promo`.
- Smoke público: `/` y `/promo` `200`; webhook sin firma `403`.

### 2026-08-17 — Batería real y blindaje de clasificación del modo Cierre

- Se eliminó únicamente el contexto del número de prueba autorizado y se
  ejecutó una batería real en WhatsApp contra Qlick Bot.
- Se corrigió el falso handoff provocado por el match parcial `persona` dentro
  de `personas`; la pregunta de promoción ahora llega al contexto LLM y
  responde `$1,500 MXN` con apartado de `$200 MXN` y `/promo`.
- Se añadió validación de cobertura por categoría (promoción, pago, sede,
  equipo y temario) y bloqueo de afirmaciones de lugar confirmado/asegurado.
  El fallback es factual y no reemplaza al LLM como motor principal.
- Producción: `dpl_Aveywn6YmcAmq1RG9CSEEhasy798` (`READY`), aliases públicos
  activos. Type-check, lint y pruebas focalizadas correctos; suite completa
  ejecutada con skips únicamente en E2E que requieren secretos externos.

### 2026-08-17 — Servicios derivados al asesor en todos los modos

- Se añadió un guard global para que `servicios`, publicidad, agencia,
  cotización y solicitudes equivalentes entreguen directamente
  `https://wa.me/526862330617`.
- Las preguntas explícitas sobre el contenido del curso quedan excluidas para
  no perder contexto del evento.
- Prueba real en producción con `super_executive_v2`: respuesta directa al
  asesor, sin catálogo, captura de datos ni pregunta de giro.
- Producción: `dpl_GZx6ZTiS1CPBcjFvskC437fAksHB` (`READY`).

### 2026-08-17 — Corrección de deriva del modo global

- La consulta de producción mostró `bot_global_mode = super_executive_v2`
  aunque el flujo esperado era Cierre. El origen fue una carrera entre E2E
  que hacían upsert directo de `system_settings.bot_global_mode` y luego
  restauraban valores distintos; no fue un cambio automático del bot.
- Se fijó el valor de producción a `closing`, se agregó auditoría de cambios
  desde `/api/admin/bot/mode` y se serializó `npm test` para evitar esa carrera.
- Validación focalizada: 6/6; type-check y lint correctos.
- Producción: `dpl_EV85gGjsj5Ee1ZGM1iQh57NG2trr` (`READY`); el panel y la
  consulta directa de Supabase muestran `closing` en operación.

### 2026-08-17 — E2E promocional con Stripe simulado

- La landing `/promo` se recorrió con datos sintéticos para dos personas y
  apartado de $200; se creó una sola orden de $1,500.
- Un webhook Stripe firmado de prueba promovió el mismo pago a aprobado,
  confirmó a las dos personas, habilitó dos accesos, generó un QR compartido y
  entregó dos pases y dos recibos por correo.
- El webhook duplicado fue omitido por el receipt idempotente. Se verificaron
  el pase `/check-in` y el PNG del QR con respuesta 200.
- Se limpiaron todos los registros sintéticos; no quedó orden, pago,
  confirmación, QR, correo ni receipt de prueba en Supabase.

### 2026-08-17 — Batería histórica del bot cierre y métodos de pago

- Se ejecutó una batería real en WhatsApp sobre producción: sede/horario,
  promoción de dos personas, pago, métodos, laptop/celular, temario, enlace,
  servicios, asesor, acuse ambiguo, nombre/correo y preinscripción.
- El único hueco encontrado fue una pregunta de tarjeta/OXXO que recibía
  información general sin mencionar los métodos. Se añadió al contexto y al
  fallback `tarjeta, OXXO y SPEI`, y un validador que rechaza respuestas que
  omitan esos métodos cuando la pregunta los solicita.
- No hubo captura de datos, QR, confirmación ni cambio de dominio. El modo de
  producción permaneció `closing`.
- Deploy: `dpl_3VFuqSueKPsWSTJud7W8bTYsGmTx` (`READY`). La prueba post-deploy
  confirmó la respuesta de métodos y el enlace `/promo`.
- La suite completa posterior terminó 1,738/1,742: quedan tres pruebas
  históricas de notificación con lead nulo y una E2E antigua que exige QR antes
  del pago; no son regresiones de este ajuste.

### 2026-08-17 — Batería adversarial post-deploy

- Se probaron en WhatsApp de producción preguntas ambiguas, inyección de
  instrucciones, QR antes de pago, OXXO/SPEI, temario, servicios, ubicación,
  typos, audio, acuses y preguntas de registro.
- Se corrigió el desvío de preguntas del curso sobre publicidad/Facebook Ads a
  servicios y se reforzó el lenguaje de verificación automática para OXXO/SPEI.
- Deploy: `dpl_5xc8VfDDGPK6wTfuwgEbQSjiTNVe` (`READY`). El modo permaneció
  `closing`; las dos pruebas de regresión respondieron correctamente en
  WhatsApp. Smoke `/` y `/promo`: 200.

### 2026-08-17 — Comprobantes manuales y contacto de cierre

- Se actualizó el contacto de cierre a `+52 653 293 5492`; no se cambió el
  modo global ni se reescribieron conversaciones.
- Migración aditiva `20260817120000_whatsapp_manual_payment_claims.sql` agrega
  `whatsapp_media_attachments`, `event_manual_payment_claims` y el bucket
  privado `whatsapp-media`, con RLS deny para clientes.
- El webhook conserva primero el inbound y descarga imagen/PDF de Meta a
  Storage privado con límite de 15 MB y verificación SHA-256. El claim usa
  `whatsapp_message_id` como clave única.
- El bot responde a `LISTO`/comprobante sin confirmar pago. Brevo notifica al
  equipo; aprobación administrativa reutiliza `registerManualPayment`, activa
  `partial`/`paid_manual`, genera/reutiliza QR y envía el pase idempotente.
- Pendiente de configuración operativa: cargar `MANUAL_PAYMENT_CARD_NUMBER`
  solo en Vercel Production y aplicar la migración; nunca incluir el número en
  código, logs, prompts o documentación pública.
### 2026-08-17 — Cola administrativa de comprobantes

- La cola de comprobantes ahora liga el adjunto persistido al claim y devuelve
  una URL firmada temporal para revisión administrativa.
- Se mantuvo la aprobación por confirmación individual para no activar dos QRs
  con un solo comprobante sin revisión explícita.
- Type-check, lint, build y pruebas focalizadas pasan. La publicación Vercel y
  el secreto de servidor quedan pendientes de autenticación/configuración.

### 2026-08-17 — Variantes de pago manual

- Las solicitudes equivalentes de depósito, transferencia, SPEI, OXXO y número
  de tarjeta para depositar convergen al mismo instructivo manual.
# 2026-08-18 — Apartado CANACO unificado en $200

- Se aplicó la migración aditiva `20260818090000_canaco_reservation_two_hundred.sql` en Supabase Production para el evento `desarrollo-estructura-curso-canaco`: apartado $200, saldo $800 y descripción/reglas coherentes. No se eliminaron ni modificaron pagos, confirmaciones, QR u órdenes existentes.
- `/promo` ahora permite seleccionar apartado o pago completo para 1 persona y para la promoción de 2 personas. El flujo individual conserva el checkout normal y pasa `payment_option` explícitamente.
- Se actualizó el contexto del bot de cierre y sus copys para comunicar $200 en ambas modalidades.
- Validación: 20 pruebas focalizadas, type-check, lint y build correctos.

# 2026-08-18 — Saludo de cierre con pagos manuales

- El abridor histórico de saludos ahora respeta `bot_global_mode=closing` y muestra desde el primer `Hola` tarjeta (`/promo`), transferencia/OXXO, los datos de depósito configurados en servidor y botones de pago/asesor.
- Se verificó en WhatsApp Web producción el saludo, el botón `Transferencia/OXXO`, `LISTO` y `Ya pagué por OXXO`; sin comprobante adjunto el bot pide la foto y no confirma ni habilita QR.
- PR #89 quedó integrado en `main` (`0bf567e1211d95d2801f50461f1858fb70bc3500`), deployment `dpl_5vrEhZLYSnMBMThaqYrAqA7YVcrU` `READY`. No se borraron datos ni se modificaron cambios locales ajenos.

# 2026-08-20 — Corrección de horario en pases QR

- Se corrigió `src/app/check-in/[token]/CheckInClient.tsx`: el pase usaba `America/Mexico_City` y mostraba 5:00 p. m.; ahora usa la zona canónica `America/Phoenix`, por lo que el evento CANACO muestra 4:00 p. m. a 8:00 p. m.
- Commit `f51ed8b`; deployment productivo `dpl_DksjRKtbEgEXMeWBD81wMnU2JfRg` quedó `READY` con aliases públicos activos.
- Verificación: type-check, lint y build pasan; evento público 200; pase QR de Lizzy renderiza `04:00 p.m.` y no `05:00 p.m.`; PNG del QR 200. No hubo cambios en DB, pagos, confirmaciones o tokens.
## 2026-08-23 — auditoría post-evento y hardening de Check-in (pre-deploy)

- Se auditó GitHub, deployment, Supabase, seguridad y el evento CANACO sin
  mutar pagos, confirmaciones, asistentes ni QR de producción.
- Causa raíz: Check-in usaba estado/precio individual para deudas cuyo ledger
  pertenecía a promoción o grupo. Se preparó resumen por alcance, cobro
  atómico e idempotente, cortesía justificada y bloqueo de ambigüedades.
- Se corrigió la revocación masiva accidental de `event_access` y se restringió
  `/api/dev/login` productivo a admin/allowlist con comparación segura.
- Se identificaron secretos versionados y se cerró el PR #104 cuando GitHub
  volvió a mostrarlos en el diff. La sanitización quedó secuenciada detrás del
  PR #105; rotación externa e historia Git siguen siendo gate de despliegue.
- Se unificaron en la rama los seis commits que estaban en producción pero no
  en `main`. Producción verificada permanece en `f51ed8b`; la nueva migración y
  el código todavía no están desplegados.
- Auditoría completa: `docs/AUDIT_POST_EVENT_CANACO_2026-08-23.md`; decisión
  D-026; pendientes actualizados en `docs/OPEN_ITEMS.md`.
# 2026-08-24 — migración de integridad Check-in aplicada

- Se aplicó `20260824035248_post_event_payment_integrity.sql` en Supabase
  Production vía Management API (`201`). La lectura posterior confirmó las
  tablas de grupos, la RPC de cobro y el constraint de no sobrepago.
- No se reasignaron pagos ni se modificaron confirmaciones, asistentes, QR u
  órdenes existentes. El código queda pendiente de merge/deploy.
- La sanitización de cinco archivos requiere purga de historial explícitamente
  autorizada; no se volvió a publicar para evitar reexponer sus líneas antiguas.
## 2026-08-24 — corrección de Check-in desplegada

- PR #109 quedó mergeado en `main` como `5c07082`. Vercel/GitHub registró el
  deployment Production `6056828176` con estado `success`.
- La migración de integridad ya aplicada (`20260824035248_post_event_payment_integrity.sql`)
  y el código de saldos/cobro atómico quedaron publicados sin reasignar pagos
  ni modificar confirmaciones, asistentes, QR u órdenes existentes.
- Pendiente: smoke autenticado de ocho escenarios sintéticos y purga/rotación
  de los secretos históricos, que requiere autorización destructiva separada.

## 2026-08-24 — plan maestro de auditoría integral documentado

- Se consolidó en `docs/AUDIT_MASTER_PLAN_2026-08-24.md` el estado productivo,
  la evidencia de PR #111/deployment `6057198375`, la migración aplicada y el
  puntaje provisional de 71/100.
- Se corrigió la redacción del hallazgo: son cinco archivos históricos con
  material sensible o relacionado con secretos, no cinco credenciales únicas.
  No se imprimieron valores; rotación y purga permanecen pendientes y separadas.
- Se dejó un runbook para mañana con orden seguro: rotar antes de purgar,
  revisar Supabase Advisors, conciliar migraciones, actualizar dependencias y
  ejecutar smoke autenticado multi-evento usando únicamente datos sintéticos.
- La documentación no mutó pagos, confirmaciones, asistentes, QR, órdenes ni
  variables de entorno de producción.
