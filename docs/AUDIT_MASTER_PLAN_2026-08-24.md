# Plan maestro de auditoría integral — Qlick

**Fecha de corte:** 2026-08-24  
**Propósito:** dejar un punto de partida único y verificable para retomar mañana la auditoría de seguridad, operación, datos, dependencias, migraciones y gobierno del proyecto.

## 1. Estado ejecutivo

### Veredicto actual

El incidente operativo de Check-in fue corregido y desplegado. La auditoría integral todavía no está cerrada porque quedan controles externos y de historial que no deben ejecutarse sin una ventana controlada.

- **Código funcional:** PR #111 integrado en `main` como `c3dab98648a0e0ae09595d66785627234ddbe507`.
- **Producción:** deployment Vercel `6057198375`, estado `success`.
- **Base de datos:** migración `supabase/migrations/20260824060000_checkin_payment_scope_hardening.sql` aplicada por Management API, respuesta `201`.
- **Verificación de migración:** confirmadas las dos claves de idempotencia y las dos firmas RPC; la RPC de siete argumentos permite ejecución a `service_role` y no a `anon`; la firma legacy de seis argumentos permanece por compatibilidad.
- **Smoke HTTP:** `/` respondió `200`; las rutas protegidas de mutación respondieron `405` ante `GET`, comportamiento esperado para endpoints `POST`.
- **Datos de producción:** no se reasignaron pagos, confirmaciones, asistentes, QR ni órdenes existentes durante este hardening.
- **Documentación previa:** [auditoría post-evento](AUDIT_POST_EVENT_CANACO_2026-08-23.md) y [snapshot operativo](STATUS.md).

### Puntaje provisional

**71/100 — reparación operativa aprobada; auditoría global abierta.** Este porcentaje es un indicador interno de avance, no una certificación de seguridad ni cumplimiento.

| Área | Peso | Resultado | Lectura |
|---|---:|---:|---|
| Reparación del incidente Check-in | 30 | 30 | Corregido y desplegado |
| Seguridad y secretos | 25 | 10 | Hay rotación y purga histórica pendientes |
| Esquema, datos y migraciones | 20 | 14 | Hardening aplicado; falta reconciliar baseline |
| Validación y evidencia | 15 | 9 | Falta smoke autenticado multi-escenario |
| Documentación y gobierno | 10 | 8 | PRs y documentos trazados; falta cierre formal |
| **Total** | **100** | **71** | **Provisional** |

## 2. Corrección del hallazgo de credenciales

La frase anterior “cinco credenciales expuestas” fue imprecisa. La evidencia identifica **cinco archivos históricos con material sensible o relacionado con secretos**, no cinco valores únicos confirmados.

Los archivos detectados por el inventario histórico son:

1. `docs/OPEN_ITEMS.md`
2. `scripts/append-v0.10-log.mjs` (eliminado en una sanitización posterior, pero visible en commits antiguos)
3. `scripts/test-fallback-402.mjs`
4. `scripts/test-webhook-both-whsec.mjs` (eliminado en una sanitización posterior)
5. `tests/deepseek-switch.test.mjs`

Clasificación sin imprimir valores:

- `scripts/test-webhook-both-whsec.mjs` contenía dos valores con prefijo `whsec_`, uno marcado como actual y otro como antiguo. Ambos deben considerarse comprometidos hasta que el proveedor confirme rotación.
- `scripts/append-v0.10-log.mjs` contenía una clave real o temporal de DeepSeek embebida en un texto de log. Debe considerarse comprometida si el valor llegó a un entorno utilizable.
- `scripts/test-fallback-402.mjs` y `tests/deepseek-switch.test.mjs` muestran claves falsas/de prueba y lectura de variables de entorno. Las claves falsas no requieren rotación; cualquier valor real que haya quedado en el historial sí.
- `docs/OPEN_ITEMS.md` registra un fragmento abreviado de `SUPABASE_ACCESS_TOKEN`, pero no hay evidencia en este corte de que el token completo haya sido versionado. No se debe afirmar exposición completa sin nueva evidencia.

### Orden seguro

1. Rotar en Stripe, DeepSeek y cualquier proveedor afectado; registrar fecha, entorno y ticket, nunca el valor.
2. Actualizar Vercel y entornos locales con los valores nuevos.
3. Verificar que webhooks, pagos y fallback funcionan con las claves nuevas.
4. Solo después, purgar la historia Git con una herramienta aprobada y una ventana coordinada.
5. Forzar la actualización remota únicamente con autorización explícita; después ejecutar secret scanning y revisar clones/ramas protegidas.

La purga ayuda porque elimina copias recuperables desde commits antiguos, forks, caches y enlaces de blobs. **No sustituye la rotación:** una clave ya observada sigue siendo válida hasta revocarla.

## 3. Qué quedó reparado

La corrección aplica a cualquier evento porque recibe `event_id` y no contiene un UUID de CANACO:

- separa estado de asistencia, estado financiero y acceso;
- calcula saldo por alcance individual, promoción o grupo;
- evita que `partial` otorgue entrada;
- permite cobrar el saldo correcto de una promoción/grupo cuando la persona ya pagó una parte;
- acepta cortesías únicamente con justificación registrada;
- bloquea ambigüedades en lugar de cobrar el precio individual como respaldo;
- exige confirmación y pago para walk-ins de eventos pagados;
- registra pagos de forma atómica e idempotente;
- evita revocaciones masivas de acceso;
- mantiene una ruta manual de contingencia para QR fallido.

El comportamiento es común a futuros eventos, pero la cobertura multi-evento aún debe demostrarse con datos sintéticos antes de declararlo validado al 100%.

## 4. Pendientes y criterio de cierre

| Prioridad | Pendiente | Evidencia de cierre |
|---|---|---|
| P0 | Rotar secretos y purgar historial | Confirmación de proveedores, refs antes/después, escaneo sin secretos |
| P1 | Revisar asesores de seguridad de Supabase | Export de findings, correcciones o excepciones aceptadas |
| P1 | Actualizar dependencias vulnerables | `npm audit`/lockfile, tests, type-check, lint y build verdes |
| P1 | Conciliar historial de migraciones | Comparación remota/local; ningún replay destructivo |
| P1 | Smoke autenticado multi-evento | Informe con escenarios sintéticos y ledger/acceso/QR/auditoría reconciliados |
| P2 | RLS, performance y grants | Revisión de políticas, índices y `search_path` con evidencia |
| P2 | Protección de ramas GitHub | Branch protection, revisión obligatoria y CI requerida |

“Asesores de seguridad Supabase” se refiere a las comprobaciones del panel/API de Supabase sobre RLS, privilegios, funciones inseguras, extensiones y configuración de autenticación. No es un proveedor externo ni una aprobación automática: cada finding requiere revisar impacto y evidencia.

## 5. Runbook para mañana

### A. Preparación (sin mutaciones)

- Congelar el alcance y conservar este documento como checklist.
- Guardar refs de `main`, deployment, migración y PRs.
- Confirmar que cualquier prueba usa un `event_id` sintético y datos `@example.com`; no usar asistentes reales.
- No ejecutar scripts de purga, rotación, `force push` ni SQL de corrección sobre datos reales sin una ventana aprobada.

### B. Seguridad de secretos

- Rotar primero; documentar únicamente proveedor, entorno, fecha, responsable y ticket.
- Revisar Vercel Production/Preview/Development y proveedores de webhook.
- Confirmar que no quedan valores en logs, artefactos, issues, PRs o variables públicas.
- Ejecutar la purga histórica solo con respaldo y plan de recuperación de refs.

### C. Supabase y migraciones

- Exportar findings de Security Advisors y clasificar: corregir, aceptar temporalmente o investigar.
- Revisar funciones con `search_path`, RLS, grants y extensiones; no ampliar privilegios como atajo.
- Comparar migraciones locales contra `supabase_migrations.schema_migrations` y el esquema remoto.
- Tratar la migración `20260824060000...` como aplicada; no reejecutarla manualmente.

### D. Dependencias y validación

- Ejecutar `npm audit` y separar vulnerabilidades de runtime, tooling y false positives.
- Actualizar en una rama aislada; pasar `npm run type-check`, `npm run lint`, `npm test` y `npm run build`.
- Ejecutar smoke autenticado con estos escenarios sintéticos: individual pagado, saldo parcial, promoción, grupo, cortesía, gratuito, sobrepago e idempotencia/reintento.
- Para cada caso comprobar por separado: dinero aceptado, confirmación, asistencia, acceso, QR y log de auditoría.

### E. Cierre

- Actualizar `docs/STATUS.md`, `docs/OPEN_ITEMS.md`, `docs/DECISIONS.md` y este plan con refs y resultados.
- Registrar una entrada en `data/PROJECT-LOG.md`.
- Recalcular el puntaje solo con evidencia; si no hay prueba, mantener `NO VERIFICADO`.
- Abrir PR con revisión; `main` solo se actualiza después de CI verde y aprobación.

## 6. Artefactos que deben quedar guardados

- Registro de rotación (proveedor/entorno/fecha/ticket, sin secretos).
- Informe de purga con commit base, commit final y resultado de secret scanning.
- Export o captura de Security Advisors y decisiones por finding.
- Salida de `npm audit` y diff del lockfile.
- Comparación de migraciones local/remota.
- Reporte de smoke sintético con casos, expected/actual y refs de logs.
- PR final y deployment asociado.

## 7. Definición de “auditoría cerrada”

La auditoría no se marcará como cerrada hasta cumplir todo lo siguiente:

- secretos reales rotados y ausentes de toda historia Git alcanzable;
- findings críticos de Supabase corregidos o aceptados con responsable y fecha de expiración;
- vulnerabilidades altas de dependencias corregidas o justificadas explícitamente;
- baseline de migraciones reconciliado sin alterar datos históricos;
- smoke autenticado multi-evento exitoso con datos sintéticos;
- documentación y PR final publicados;
- puntaje recalculado con evidencia reproducible.

Hasta entonces, el estado correcto es: **operacionalmente reparado, auditado parcialmente, pendiente de cierre de seguridad y validación externa**.
