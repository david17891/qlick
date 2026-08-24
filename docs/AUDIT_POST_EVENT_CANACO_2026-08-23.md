# Auditoría post-evento CANACO — 2026-08-23

## Resumen ejecutivo

La operación del evento expuso un defecto de modelo, no un simple problema de
interfaz: Check-in usaba `event_confirmations.payment_status` y el precio
individual como si fueran la fuente financiera. En promociones y grupos, la
deuda real pertenece a `event_promo_orders` o `event_payment_groups`. Por eso
una persona podía aparecer pagada individualmente, deber saldo compartido o no
poder completar el importe de la promoción.

La rama de auditoría incorpora una solución aditiva: resumen financiero por
ledger, cobro atómico e idempotente para persona/promoción/grupo, cortesía con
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

- `origin/main` auditado: `3e399bf`.
- Producción verificada por GitHub Deployments: deployment `6006495261`, estado
  `success`, commit `f51ed8b`, publicado el 2026-08-20.
- Los tres parches operativos posteriores al evento —preimpresión visible,
  confirmación sin contacto y zona horaria— estaban en producción pero no en
  `main`. Sus seis commits se integraron en esta rama para eliminar el drift.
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

## Corrección preparada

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
| Crítico | Un secreto de webhook Stripe versionado coincidía con el configurado localmente; además había llaves de proveedor incrustadas en documentación/scripts. | Rotar credenciales en Stripe/proveedor y Vercel. La sanitización se publicará después del PR #105 para que GitHub no vuelva a mostrar los valores en el diff. |
| Alto | Revocación de pago sin filtro de confirmación. | Corregido y cubierto por regresión. |
| Alto | Login de pruebas productivo aceptaba cualquier correo con el secreto. | Restringido por allowlist y comparación segura. |
| Alto | 4 vulnerabilidades de dependencias de producción (`next`, `xlsx` y transitivas). | Pendiente actualización/migración; `xlsx` no ofrece fix automático en el árbol actual. |
| Alto | 11 advertencias del asesor Supabase: 8 funciones con `search_path` mutable, 2 extensiones en `public` y protección contra contraseñas filtradas desactivada. | Pendiente migración/configuración separada y verificación. |
| Medio | 29 advertencias de rendimiento: RLS init plan, políticas permisivas múltiples e índices duplicados. | Backlog de optimización; no bloquea este arreglo. |
| Medio | 105 migraciones en el repo frente a 29 entradas en historial remoto. | Conciliar baseline sin reaplicar DDL histórico. La nueva migración no debe aplicarse hasta completar ese control. |
| Medio | Grants amplios en tablas de eventos aunque RLS actualmente niega por ausencia de políticas. | Revocar grants innecesarios y documentar contratos públicos. |
| Medio | No se pudo confirmar branch protection con el token disponible. | Verificación administrativa pendiente. |

## Despliegue seguro

Este cambio no está desplegado. Orden obligatorio:

1. Mergear primero el PR #105, sanitizar los cinco archivos en un PR separado,
   rotar los secretos expuestos y actualizar Vercel/proveedores. Retirar las
   reglas temporales `-diff` solo cuando el árbol sanitizado ya sea la base.
2. Revisar y conciliar el historial de migraciones de Supabase.
3. Ejecutar `20260824035248_post_event_payment_integrity.sql` por el protocolo
   Management API y verificar función, grants, RLS y constraints.
4. Desplegar el código y probar en preview con datos sintéticos: individual,
   promoción parcial, grupo parcial, cortesía, reintento idempotente,
   sobrepago rechazado y caso ambiguo bloqueado.
5. Publicar y hacer smoke autenticado. Confirmar por consulta que ledger,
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
- Migración: preview del comando Management API correcto y sin ejecución. No
  pudo levantarse Postgres local porque Docker no está disponible.

## Límites de esta auditoría

- No se atribuyeron pagos compartidos a personas sin mapeo confirmado.
- No se rotaron secretos ni se reescribió historia Git: son acciones externas
  o destructivas que requieren ejecución controlada.
- La sanitización no forma parte de este PR para evitar que GitHub vuelva a
  renderizar credenciales históricas; queda secuenciada detrás del PR #105.
- No se aplicó la migración ni se hizo deploy de estos cambios.
- Los datos del evento son un snapshot auditado, no un contador en vivo.
