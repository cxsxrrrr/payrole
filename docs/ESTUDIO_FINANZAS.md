# Payrole — Estudio de producto para una plataforma financiera realmente útil

> Fecha: diciembre 2026 · Alcance: frontend React + backend Django/DRF de Payrole.
> Este documento combina (1) diagnóstico del estado actual, (2) mejoras ya aplicadas y
> (3) una propuesta priorizada de qué agregar para pasar de "registro de movimientos"
> a una herramienta de finanzas personales confiable.

---

## 1. Resumen ejecutivo

Payrole hoy resuelve bien **registrar y visualizar** el dinero: cuentas, transacciones,
servicios recurrentes, tasas BCV/P2P, pagos con tarjeta/PayPal, recordatorios y calendario.
Sin embargo, para tomar decisiones financieras le faltan cuatro capacidades estructurales:

1. **Un libro mayor confiable (ledger)**: el saldo se guarda como un número que se ajusta
   con cada escritura; no hay transferencias entre cuentas, conciliación ni trazabilidad
   de por qué cambió un saldo. Es la causa principal de que el "saldo actual" se sienta
   frágil y retrógrado.
2. **Datos vivos**: hasta esta iteración la UI solo actualizaba al navegar o pulsar
   "Actualizar". Ya se implementó revalidación automática (cada 30–45 s, al volver a la
   pestaña, al enfocar y al recuperar conexión) con indicador de última actualización.
3. **Planeación hacia adelante**: presupuestos, metas, proyección de flujo de caja,
   vencimientos de tarjetas y alertas anticipadas. Hoy solo hay vencimientos puntuales.
4. **Automatización de entrada de datos**: importación CSV/Excel, reglas de categorías,
   sincronización de Binance, recordatorios push/email con enlace de acción.

La recomendación es avanzar en 3 fases: **integridad contable → planeación → automatización**.
Cada fase tiene entregables concretos y criterios de aceptación al final de este documento.

---

## 2. Qué existe hoy (fortalezas y límites)

### Fortalezas
- Modelo de datos limpio y multi-usuario (Django + DRF, auth Clerk + token).
- Cobertura funcional amplia para un MVP: cuentas, transacciones (con abonos parciales),
  servicios con ciclo de facturación, tasas diarias BCV/P2P, pagos, recordatorios y calendario.
- Frontend ligero (sin Recharts/Tailwind), modo claro/oscuro auditado en contraste AA,
  paginación en todos los listados, caché de GET con invalidación y revalidación automática.
- Buenas bases de rendimiento: índices compuestos, agregados SQL sin N+1, caché de APIs
  externas, WAL en SQLite, GZip y `page_size` para catálogos completos.

### Límites actuales (observados en el código)
| Área | Situación actual | Riesgo / consecuencia |
|---|---|---|
| Saldos | `Account.balance` se modifica con `F('balance') + delta` en cada transacción/abono/pago | Si una escritura falla a medias o se edita en admin, el saldo deriva sin forma de auditar |
| Transferencias | No existe transferencia entre cuentas propias | Un traspaso banco→efectivo obliga a crear gasto + ingreso (distorsiona reportes) |
| Saldo inicial | Se crea la cuenta con un `balance` arbitrario, sin asiento de apertura | No se puede separar "lo que tenía al empezar" de "lo que gané/gasté" |
| Multidivisa | Conversión con la **tasa de hoy** para todo el histórico; el saldo se muestra por moneda, sin valorización histórica | Totales históricos cambian cuando cambia la tasa; no hay ganancia/pérdida cambiaria |
| Presupuestos | No existen | No se puede responder "¿cuánto puedo gastar este mes?" |
| Deudas/tarjetas | El método "tarjeta" no tiene cupo, fecha de corte, pago mínimo ni intereses | No sirve para gestionar tarjetas de crédito venezolanas ni financiamientos |
| Recurrencia | Servicios tienen ciclo pero no generan transacción programada; los recordatorios son manuales o por email | Hay que registrar cada gasto recurrente a mano |
| Importación | Solo carga manual | Migrar meses de historial es inviable; no hay conciliación bancaria |
| Reportes | Flujo 6 meses y totales globales | No hay estado de resultados por categoría, patrimonio neto ni exportación |
| Seguridad | Sin 2FA, sin respaldo automático, sin rate limiting | Pérdida de datos = pérdida total del historial financiero |

---

## 3. Por qué el saldo actual se siente "retrógrado"

1. **No se refresca solo**: el navegador solo recargaba al cambiar de pantalla o pulsar
   "Actualizar". Si el backend cambia (pago procesado, tasa del día, otro dispositivo),
   el saldo visible quedaba obsoleto. *Ya corregido en esta iteración.*
2. **No es explicable**: el usuario ve `$1.284,50` pero no puede responder con un clic
   "¿por qué?" (asientos que lo componen, pendientes, conversión aplicada).
3. **No separa lo devengado de lo cobrado**: una transacción `pending` no mueve saldo
   hasta abonar; falta una vista clara de "disponible vs por cobrar/pagar".
4. **No hay fecha de actualización ni origen**: ahora el dashboard muestra
   "Actualizado HH:MM · se actualiza solo"; conviene añadir además el origen de la tasa usada.
5. **Un solo número por moneda**: no hay patrimonio neto (activos − pasivos) ni evolución
   histórica del saldo.

**Propuesta de solución**: convertir `Account.balance` en un **saldo derivado** del libro
de movimientos (con caché materializada y recalculable), añadir asientos de apertura y
transferencias como partida doble, y exponer siempre el "por qué" (drill-down al libro).

---

## 4. Mejoras ya implementadas en esta iteración

| Mejora | Detalle |
|---|---|
| Autoactualización | Hook `useAutoRefresh`: revalida en dashboard, transacciones, servicios, cambios, pagos, recordatorios, cuentas y calendario (30–45 s, focus, `visibilitychange`, `online`); se pausa con diálogos abiertos, pestaña oculta o sin red. |
| Indicador de frescura | Dashboard: "Actualizado HH:MM · se actualiza solo" + punto de estado (rol visual, `title` explicativo) y `generated_at` en la API. |
| Paginación completa | Backend: paginación con `page_size` (máx. 100) y orden estable con desempate por `id` (evita duplicados/faltantes con fechas repetidas). Frontend: métodos de pago paginados; catálogos de selects (cuentas, categorías, métodos, servicios) se cargan completos con `getAllCached`. |
| Muchos datos | Calendario limita a 3 eventos por día con botón "+N más / Ver menos"; "Próximos eventos" indica "Primeros 12 de N". Dashboard limita vencimientos visibles a 5 con enlace al calendario y tarjetas de igual altura sin huecos. |
| Accesibilidad de menús | Drawer con `aria-labelledby`, `aria-haspopup="dialog"` en el botón, `inert` en sidebar/main mientras el drawer está abierto; modales marcan `#root` como `inert`; trampa de foco, Escape y restauración de foco. |
| Consistencia visual | Controles interactivos de 40/44 px (toast close 40, pagers 40, iconos 40), cabeceras móviles con acciones a ancho completo, paginador independiente con estilo de tarjeta, sin huecos por alturas desiguales. |
| Contraste | Auditoría automática de texto HTML+SVG en ambos temas: 0 fallos AA. Coral `#FF6B4A` (7,4:1 con negro), texto secundario 74 % oscuro / 78 % claro, placeholders 62 %, foco negro sobre la tarjeta amarilla, números "hoy"/fuera de mes corregidos. |
| Pruebas | Backend: 35 tests (incluye conteo de consultas con muchos datos, paginación estable, catálogos con `page_size`). Frontend: prueba de estrés con 137 transacciones, 34 servicios, 27 métodos, 43 pagos, 31 recordatorios, 23 cuentas, 69 eventos/mes y textos largos: sin overflow a 1280/390 en claro/oscuro, sin errores de consola, objetivos táctiles ≥ 24 px. |

---

## 5. Estudio de funcionalidades a agregar

### 5.1 Núcleo contable: saldo confiable y explicable (PRIORIDAD 1)
**Problema**: saldo materializado sin auditoría; sin transferencias; sin conciliación.

**Propuesta**
- **Libro mayor de partida doble** (`LedgerEntry`): cada hecho económico genera asientos
  (débito/crédito) sobre cuentas. `Account.balance` pasa a ser caché materializada
  recalculable (`balance = SUM(asientos)`), con tarea de verificación periódica.
- **Transferencias entre cuentas** (`Transfer`): un solo documento con cuenta origen,
  destino, monto origen, monto destino, tasa aplicada y comisión. Genera dos asientos;
  nunca altera ingresos/gastos del período.
- **Saldo inicial** como asiento de apertura (`opening_balance`) para separar patrimonio
  inicial de resultados.
- **Conciliación**: marcar movimientos como "conciliado", importar extracto y emparejar;
  diferencia de conciliación visible.
- **Ajustes y anulaciones**: editar una transacción crea un asiento de reversión + nuevo
  asiento (nunca se sobrescribe historial); borrar = anular con motivo.
- **Historial de saldo** por cuenta (snapshot diario) y explicación "¿por qué cambió?".

**Criterios de aceptación**
- `SUM(ledger)` de cada cuenta == `Account.balance` para todo usuario; test de consistencia.
- Transferencia entre cuentas no suma en ingresos/gastos ni en presupuestos.
- Reversión de una transacción antigua no cambia el saldo actual de forma inexplicable.

### 5.2 Multidivisa real y Venezuela (PRIORIDAD 1-2)
- **Tasa histórica por fecha**: guardar en cada transacción en VES/EUR la tasa usada y su
  fuente; los reportes históricos usan la tasa de la fecha (no la de hoy).
- **Ganancia/pérdida cambiaria**: al valorar saldos en Bs a USD, separar variación por
  tasa vs. flujo real; reporte "efecto cambiario".
- **Cripto con cantidades y costo promedio**: llevar unidades (USDT/BTC) además del
  contravalor; P&L realizado/no realizado; integración lectura de Binance (API key
  solo-lectura) para sincronizar balances y operaciones.
- **Tasas**: fuente con nombre, hora y antigüedad visible (ya existe en backend);
  reintentos y alerta si la tasa del día no se capturó; doble fuente BCV/P2P configurable.
- **Redondeo y precisión**: política explícita (8 decimales en ledger, 2 en presentación).

### 5.3 Tarjetas de crédito, deudas y patrimonio (PRIORIDAD 2)
- **Tarjeta de crédito** como cuenta-pasivo: cupo total, cupo disponible, fecha de corte,
  fecha límite de pago, pago mínimo, tasa de interés, cuotas/planes.
- **Préstamos y financiamientos**: capital, interés, tabla de amortización, cuotas pagadas.
- **Patrimonio neto**: activos (bancos, efectivo, cripto) − pasivos (tarjetas, préstamos);
  evolución mensual y desglose.
- **Alertas de utilización**: aviso al superar 30/50/80 % del cupo o al acercarse el corte.

### 5.4 Presupuestos, metas y flujo de caja (PRIORIDAD 1-2)
- **Presupuestos mensuales por categoría** con arrastre opcional; barra "gastado / presupuestado",
  alertas al 80 % y 100 %; comparativa mes anterior.
- **"Seguro para gastar"**: ingresos del mes − gastos fijos − presupuestado − metas −
  vencimientos próximos (la cifra que el usuario realmente quiere ver en el dashboard).
- **Metas de ahorro/fondos** (emergencia, viaje, equipo) con aportes y progreso.
- **Proyección de flujo 30/60/90 días**: servicios activos, pagos pendientes, recordatorios
  y presupuestos; alerta de meses con saldo proyectado negativo.
- **Reglas de categorización**: "si descripción contiene X → categoría Y" y auto-categorización
  por comercio/contraparte.

### 5.5 Automatización e integraciones (PRIORIDAD 2-3)
- **Transacciones recurrentes programadas**: plantillas que se materializan en la fecha
  (cron/Celery), con opción de confirmar o automático (ej. suscripciones).
- **Recordatorios multicanal**: email actual (Resend) + notificaciones push (PWA),
  Telegram/WhatsApp con botones "Pagado / Posponer"; enlace profundo a la app.
- **Importación CSV/Excel** de bancos venezolanos con mapeo de columnas, vista previa,
  detección de duplicados (hash fecha+monto+descripción) y categorización asistida.
- **Sincronización Binance** (solo lectura) para trades/depósitos/retiros y saldos.
- **Calendario ICS** exportable/suscribible y recordatorios del sistema.
- **Webhooks/automatizaciones** (ej. al recibir pago → apartar % para meta).

### 5.6 Reportes y salidas (PRIORIDAD 2)
- **Estado de resultados mensual**: ingresos vs gastos por categoría, tasa de ahorro,
  comparación interanual/mensual y tendencia.
- **Patrimonio neto histórico** y **flujo de caja** (ingresos, gastos, inversión, deuda).
- **Exportar CSV/Excel/PDF** de movimientos y reportes; **cierre mensual** con resumen.
- **Resumen semanal/mensual** (email o notificación) con lo más relevante.

### 5.7 Seguridad, respaldo y operación (PRIORIDAD 1)
- **Backup automático** de SQLite/Postgres + comando de exportación completa del usuario
  (JSON/CSV) descargable desde la app.
- **2FA** para login local (además de Clerk) y sesiones revocables; **rate limiting**
  en login/registro y endpoints costosos.
- **Auditoría** (`AuditLog`) de altas/bajas/cambios con fecha y usuario.
- **Producción**: migrar a PostgreSQL, Redis para caché/Celery, health-checks,
  observabilidad (Sentry + logs estructurados), CI con tests + deploy.
- **Idempotencia** en endpoints de pago/abono (`Idempotency-Key`) para evitar dobles cargos.

### 5.8 Experiencia y movilidad (PRIORIDAD 2-3)
- **PWA instalable** con offline de lectura y cola de sincronización.
- **Registro rápido** (FAB o atajo `N`) con atajos de teclado y plantillas frecuentes.
- **Búsqueda global / paleta de comandos** (`Ctrl/Cmd+K`) para saltar a cuentas,
  servicios o crear movimientos.
- **Edición masiva** (seleccionar varios, cambiar categoría/estado) y filtros guardados.
- **Onboarding**: crear cuenta inicial + saldo de apertura, moneda, primer servicio.
- **Idioma**: UI 100 % español también en Clerk (requiere `@clerk/localizations`).

---

## 6. Matriz de priorización

| # | Iniciativa | Impacto | Esfuerzo | Fase |
|---|---|---|---|---|
| 1 | Ledger de partida doble + saldo derivado + saldo inicial | Muy alto | Medio | 1 |
| 2 | Transferencias entre cuentas | Muy alto | Bajo | 1 |
| 3 | Presupuestos por categoría + alertas | Muy alto | Medio | 1 |
| 4 | Apertura/backup/export completo + auditoría | Alto | Bajo | 1 |
| 5 | Autoactualización y frescura de datos (hecho) | Alto | Bajo | 0 |
| 6 | Paginación completa/catálogos/calendario (hecho) | Alto | Medio | 0 |
| 7 | Proyección de flujo 30/60/90 + "seguro para gastar" | Muy alto | Medio | 2 |
| 8 | Tarjetas de crédito y deudas | Alto | Medio | 2 |
| 9 | Importación CSV + reglas de categoría | Muy alto | Medio | 2 |
| 10 | Reportes (categorías, patrimonio, export PDF/CSV) | Alto | Medio | 2 |
| 11 | Transacciones recurrentes programadas | Alto | Bajo | 2 |
| 12 | Multidivisa histórica + efecto cambiario | Alto | Medio | 2 |
| 13 | Recordatorios push/Telegram + ICS | Medio | Bajo | 2 |
| 14 | Sincronización Binance solo lectura | Medio | Medio | 3 |
| 15 | PWA offline + quick add + atajos | Medio | Medio | 3 |
| 16 | 2FA/rate limiting/observabilidad/Postgres | Alto | Medio | 1-2 |

---

## 7. Roadmap recomendado

### Fase 0 — Hecho en esta iteración
Auto-refresh, indicador de actualización, paginación con `page_size`, orden estable,
catálogos completos, calendario con tope/expansión, accesibilidad de menús (`inert`,
`aria-labelledby`), consistencia de tamaños, contraste AA auditado, pruebas de estrés.

### Fase 1 — "Confiar en los números" (2–3 semanas)
1. Ledger de partida doble + saldo derivado + migración de saldos actuales como asiento
   de apertura. Endpoint de verificación de integridad.
2. Transferencias entre cuentas + UI en Cuentas.
3. Presupuestos por categoría (CRUD, progreso en dashboard, alerta al 80 %).
4. Export/backup completo del usuario y `AuditLog` básico.
5. Tests: consistencia ledger, transferencias sin impacto en ingresos/gastos, presupuestos.

**Criterio de salida**: el usuario puede explicar cada centavo de su saldo, mover dinero
entre sus cuentas sin ensuciar reportes y ver cuánto le queda por gastar este mes.

### Fase 2 — "Planear y automatizar" (3–4 semanas)
1. Proyección de flujo 30/60/90 y tarjeta "Seguro para gastar".
2. Tarjetas de crédito y deudas (cupo, corte, pago mínimo, cuotas).
3. Importación CSV/Excel con vista previa y deduplicación; reglas de categorías.
4. Reportes: estado de resultados mensual, patrimonio neto histórico, export CSV/PDF.
5. Transacciones recurrentes programadas + recordatorios push/Telegram.

**Criterio de salida**: el usuario importa un extracto bancario, categoriza automáticamente
y ve una proyección confiable del próximo trimestre sin registrar nada a mano.

### Fase 3 — "Ecosistema" (4–6 semanas)
1. Sincronización Binance solo lectura y portafolio cripto con costo promedio.
2. PWA offline con cola de sincronización + quick add + atajos.
3. Multidivisa histórica con efecto cambiario; cierre mensual automático.
4. Endurecimiento de producción: Postgres, Redis, 2FA, rate limiting, Sentry, CI/CD.

**Criterio de salida**: uso diario desde el móvil sin fricción y datos confiables aun sin
conexión; despliegue reproducible y observabilidad activa.

---

## 8. Quick wins (< 1 semana, alto retorno)

- Mostrar en el dashboard la **tasa aplicada y su fuente** ("1 USD = 804,81 Bs · BCV · hoy").
- Enlace "Ver todos los vencimientos" (ya añadido) y botón "+ Movimiento" accesible desde
  cualquier página (FAB móvil / atajo `N`).
- **Exportar CSV** de transacciones filtradas desde la tabla actual.
- **Widget "Este mes"**: ingresos, gastos y ahorro del mes en curso vs. mes anterior.
- **Plantillas rápidas** de gasto frecuente (supermercado, transporte, servicios).
- **Recordatorio de backup**: descargar JSON completo al mes.
- **Búsqueda global** (cuentas, servicios, movimientos) con `Ctrl/Cmd+K`.

---

## 9. Métricas de éxito

| Métrica | Objetivo |
|---|---|
| Tiempo en registrar un gasto | < 10 s (≤ 3 toques en móvil) |
| Diferencia entre saldo mostrado y saldo calculado del ledger | 0 exacto |
| Tiempo en detectar un error de saldo | < 1 min (verificación automática) |
| % de movimientos categorizados automáticamente | > 80 % tras importar extracto |
| Días de anticipación promedio de alertas de pago | ≥ 3 días |
| Presupuestos activos con seguimiento mensual | ≥ 3 por usuario activo |
| Cobertura de tests backend / E2E críticos | ≥ 80 % / flujos de pago y auth |
| p95 de respuesta API (resumen dashboard, 1000 movimientos) | < 300 ms |
| Disponibilidad y frescura de datos en UI | revalidación ≤ 45 s o al enfocar |

---

## 10. Decisiones técnicas recomendadas y riesgos

- **Saldo derivado vs. almacenado**: almacenar `Account.balance` como caché con
  recálculo desde el ledger y verificación periódica (no confiar en escrituras ad-hoc).
- **SQLite → PostgreSQL** antes de multiusuario real o sincronización concurrente;
  SQLite + WAL está bien para uso personal y ya está configurado.
- **Idempotencia** en pagos/abonos (`Idempotency-Key` + tabla de claves) para evitar
  duplicados por reintentos de red.
- **Zona horaria**: todo cálculo de "hoy", cortes y ciclos debe usar `America/Caracas`
  (ya configurado en Django); el frontend no debe derivar fechas de negocio por su cuenta.
- **Clerk**: valorar localización en español (`@clerk/localizations`) y plan/uso en
  producción; el modelo local de usuarios ya mapea por `clerk_id`/email.
- **Privacidad**: datos financieros sensibles → cifrado en reposo del proveedor,
  backups cifrados, no registrar montos en logs ni en Sentry.
- **Riesgo principal**: intentar agregar funciones sin el ledger primero multiplicaría
  parches de saldo; ejecutar Fase 1 antes de presupuestos/deudas.

---

## Anexo — Inventario rápido de la API actual

| Recurso | Endpoints clave | Notas |
|---|---|---|
| Cuentas | `/api/accounts/accounts/` | paginado; `pending_in/out` calculados en 1 consulta |
| Transacciones | `/api/transactions/transactions/` | `search`, `transaction_type`, `status`, abonos; orden estable |
| Servicios | `/api/services/services/` + `/{id}/pay/` | pago procesa y avanza ciclo |
| Cambios | `/api/exchanges/daily-rates/` (`suggest`, `series`, `upsert`) | captura diaria automática y caché externa |
| Pagos | `/api/payments/payments/` + `/{id}/process/` | métodos paginados y catálogo completo con `page_size` |
| Recordatorios | `/api/reminders/reminders/` (`dismiss`, `snooze`, `send-email`) | email vía Resend |
| Dashboard | `/api/dashboard/summary/` y `/calendar/?month=YYYY-MM` | ~10 consultas constantes; `generated_at` incluido |
