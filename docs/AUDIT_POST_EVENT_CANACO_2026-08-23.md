# Auditoría post-evento CANACO — 2026-08-23

## Addendum de hardening — 2026-08-24 (desplegado)

La revisión posterior encontró cuatro huecos que no cubría el despliegue
anterior: `partial` todavía podía pasar por algunas rutas de entrada, el
botón de cobro rápido podía calcular con precio individual, los walk-ins no
pagados podían crearse en eventos con costo y los errores de lectura de
promoción/grupo podían degradar silenciosamente al cálculo individual.

La rama `codex/checkin-integrity-followup` los corrige con una migración
aditiva y una RPC de siete argumentos que conserva la función anterior durante
la transición. La migración se aplicó por Management API con estado `201`, se
verificaron los dos índices de idempotencia y ambas firmas RPC, y PR #111 quedó
integrado en `main` como `c3dab986`. El deployment productivo `6057198375`
reportó `success`; el smoke HTTP de `/` respondió 200 y las rutas de escritura
protegidas respondieron 405 ante GET. La migración no modificó pagos existentes
y no debe confundirse con una purga de historial o rotación de secretos.

## Resumen ejecutivo

La operación del evento expuso un defecto de modelo, no un simple problema de
interfaz: Check-in usaba `event_confirmations.payment_status` y el precio
individual como si fueran la fuente financiera. En promociones y grupos, la
deuda real pertenece a `event_promo_orders` o `event_payment_groups`. Por eso
una persona podía aparecer pagada individualmente, deber saldo compartido o no
poder completar el importe de la promoción.

La migración quedó aplicada en Supabase Production y el código quedó desplegado
en `main`: resumen financiero por ledger, cobro atómico e idempotente para
persona/promoción/grupo, cortesía con
motivo y bloqueo explícito de casos ambiguos. No se conciliaron identidades ni
se modificaron pagos, asistentes o QR de producción.

## Alcance y evidencia

- Repositorio y PRs de GitHub, rama `main`, checks y deployment productivo.
- Supabase Production `ugpejblymtbwtsoiykyj`: schema, migraciones registradas,
  RLS, asesores y agregados del evento. No se incluyó PII en este documento.
- Evento `4100ffe3-54c1-45c1-a3a6-515595a646ad`.
- Código de Check-in, pagos manuales, promoción, grupos, acceso y login de
  pruebas.
- Dependencias de producción mediante `npm audit --omit=dev`.

## Estado observado

### GitHub y producción

- `origin/main` auditado después del merge: `5c07082`.
- Producción verificada por GitHub Deployments: deployment `6056828176`, estado
  `success`, commit `5c07082`, publicado el 2026-08-24. Vercel reportó
  `Deployment has completed`.
- Los tres parches operativos posteriores al evento —preimpresión visible,
  confirmación sin contacto y zona horaria— quedaron integrados junto con la
  corrección de saldos para eliminar el drift.
- PR #93 y PR #95, que agilizaron y ampliaron la búsqueda del Check-in, fueron
  mergeados con CI correcto. Su E2E de Supabase quedó omitido, así que CI no
  probó el saldo promocional real.
- La protección de rama no pudo verificarse: GitHub respondió `403` al token
  actual. Debe confirmarse con una credencial de lectura administrativa.

### Evento y dinero (agregados, sin PII)

- 51 confirmaciones: 23 `paid`, 3 `partial`, 16 `pending`, 2 `paid_manual` y
  7 `not_required`.
- 30 asistentes con Check-in; ninguno quedó asociado a confirmación pendiente
  o desconocida.
- Ledger: 26 pagos `paid_manual` por $20,601 MXN y 7 `approved` por $3,800 MXN.
  También existen intentos pendientes/cancelados/fallidos, que no cuentan como
  dinero aceptado.
- 8 órdenes promocionales / 16 plazas: 2 pagadas, 4 parciales y 2 pendientes.
- 1 grupo de tres personas por $2,250 MXN, pagado completo; total, ledger y
  suma de integrantes coinciden.
- En promociones hubo proyecciones individuales incompatibles con el estado de
  la orden: órdenes pendientes con participantes `paid`, parciales con mezcla
  `paid`/`partial` y plazas aún sin identidad. Esto explica el comportamiento
  errático sin justificar una corrección masiva de datos.

## Causa raíz del Check-in

1. `partial` se trataba como suficiente para entrar y no habilitaba el cobro
   del saldo.
2. El cobro rápido usaba siempre el precio individual del evento, no el total
   ni el saldo de promoción/grupo.
3. `not_required` se aceptaba en la UI, pero el servidor no lo consideraba un
   estado válido sin registrar efectivo.
4. Los pagos sucesivos no se resolvían con una operación única que bloqueara
   la cuenta compartida, validara sobrepago e idempotencia y actualizara todas
   las proyecciones.
5. La revocación de un pago actualizaba todos los accesos activos del evento;
   faltaba filtrar por `confirmation_id`.

## Corrección desplegada

- `event-payment-summary.ts` calcula total, pagado y saldo desde el ledger y
  clasifica el alcance como individual, promoción, grupo, cortesía o ambiguo.
- Check-in muestra el saldo real y obliga a elegir: usar pago existente,
  cobrar saldo o registrar beca/cortesía con motivo.
- La RPC `register_event_checkin_payment` bloquea filas financieras, rechaza
  sobrepagos y dobles envíos, registra efectivo y actualiza grupo/promoción y
  participantes en una sola transacción.
- Casos con dos alcances activos o mezcla de cortesía y saldo compartido se
  detienen para conciliación; el sistema no adivina.
- Revocar un pago solo afecta el acceso de la confirmación indicada.
- `/api/dev/login` usa comparación de secreto resistente a timing y en
  producción limita el correo a administradores o
  `DEV_LOGIN_EMAIL_ALLOWLIST`.

## Auditoría de seguridad

| Severidad | Hallazgo | Estado / acción |
|---|---|---|
| Crítico | Un secreto de webhook Stripe versionado coincidía con el configurado localmente; además había llaves de proveedor incrustadas en documentación/scripts. | Rotar credenciales en Stripe/proveedor y Vercel. La sanitización requiere purga de historial explícitamente autorizada. |
| Alto | Revocación de pago sin filtro de confirmación. | Corregido y cubierto por regresión. |
| Alto | Login de pruebas productivo aceptaba cualquier correo con el secreto. | Restringido por allowlist y comparación segura. |
| Alto | 4 vulnerabilidades de dependencias de producción (`next`, `xlsx` y transitivas). | Pendiente actualización/migración; `xlsx` no ofrece fix automático en el árbol actual. |
| Alto | 11 advertencias del asesor Supabase: 8 funciones con `search_path` mutable, 2 extensiones en `public` y protección contra contraseñas filtradas desactivada. | Pendiente migración/configuración separada y verificación. |
| Medio | 29 advertencias de rendimiento: RLS init plan, políticas permisivas múltiples e índices duplicados. | Backlog de optimización; no bloquea este arreglo. |
| Medio | 105 migraciones en el repo frente a 29 entradas en historial remoto. | Conciliar baseline sin reaplicar DDL histórico; la migración nueva ya fue aplicada y verificada. |
| Medio | Grants amplios en tablas de eventos aunque RLS actualmente niega por ausencia de políticas. | Revocar grants innecesarios y documentar contratos públicos. |
| Medio | No se pudo confirmar branch protection con el token disponible. | Verificación administrativa pendiente. |

## Despliegue seguro

La migración y el código ya están en producción. Orden restante:

1. Autorizar la purga de historial y rotar los secretos expuestos en
   Stripe/proveedores y Vercel.
2. Ejecutar smoke autenticado en producción con datos sintéticos: individual,
   promoción parcial, grupo parcial, cortesía, reintento idempotente,
   sobrepago rechazado y caso ambiguo bloqueado.
3. Confirmar por consulta que ledger,
   saldos, asistentes y auditoría coinciden.

Rollback: revertir el deploy de aplicación. La migración es aditiva; no se
debe eliminar ni alterar ledgers durante una emergencia. Deshabilitar el flujo
de cobro rápido y usar conciliación manual hasta investigar.

## Validación de la rama

- `npm run type-check`: correcto.
- ESLint focalizado de todos los archivos modificados: correcto. El comando
  global encuentra dos `.eslintrc.json` porque esta auditoría corre en un
  worktree anidado; es una condición del entorno aislado, no un error de código.
- Build de producción: compiló, generó 46 páginas y finalizó correctamente; el
  mismo conflicto de configuración ESLint quedó como warning del worktree.
- Regresiones nuevas: 11/11 correctas.
- Suite oficial: 1,752 pruebas correctas, 1 omitida y 11 archivos E2E fallaron
  únicamente porque el worktree no carga credenciales de Supabase/proveedor.
- Migración: aplicada por Management API con estado `201`; lectura posterior
  confirmó tablas de grupos, RPC de cobro, RLS y constraint de no sobrepago. No
  pudo levantarse Postgres local porque Docker no está disponible.

## Límites de esta auditoría

- No se atribuyeron pagos compartidos a personas sin mapeo confirmado.
- No se rotaron secretos ni se reescribió historia Git: son acciones externas
  o destructivas que requieren ejecución controlada.
- El deployment productivo fue verificado como exitoso; falta smoke autenticado
  y verificación de los ocho escenarios contra datos sintéticos.
- La sanitización de los cinco archivos no se incluyó en este PR porque GitHub
  vuelve a mostrar sus líneas antiguas; requiere reescritura de historial.
- Los datos del evento son un snapshot auditado, no un contador en vivo.
