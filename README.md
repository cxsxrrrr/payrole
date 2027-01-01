# Payrole

Sistema personal para gestionar pagos entrantes y salientes, expensas, servicios, cambios de moneda (crypto ↔ bolívares), pagos con tarjeta/PayPal, gastos compartidos, gráficas de flujo de dinero y recordatorios.

## Estructura

```
payrole/
├── PRODUCT.md          # Contexto de producto (impeccable)
├── DESIGN.md           # Sistema de diseño (Liquid Brutal · Calma + paleta retro)
├── backend/            # Django 5 + Django REST Framework
│   ├── accounts/       # Usuarios (email, registro, password) + cuentas/billeteras
│   ├── transactions/   # Ingresos/gastos + categorías
│   ├── services/       # Servicios recurrentes (ciclos, pagar desde la app)
│   ├── exchanges/      # Pares, tasas (Binance live) + operaciones
│   ├── payments/       # Métodos (tarjeta/PayPal) + pagos procesados
│   ├── reminders/      # Recordatorios (auto-generados + CRUD)
│   ├── splits/         # Gastos compartidos estilo Splitwise (grupos, repartos, liquidaciones)
│   └── dashboard/      # Resumen, flujo mensual, próximos pagos, calendario
└── frontend/           # React 19 + Vite 8 + Liquid Brutal (Calma + paleta retro, Lexend local) + SVG propio
    ├── src/styles/     # CSS de la skill Liquid Brutal (base, calma, desktop, retro)
    ├── src/lib/        # liquid-brutal.js (gota, vidrio, segmentados, diálogos)
    ├── src/index.css   # capa de app sobre tokens --lb-* (sin Tailwind)
    └── src/pages/      # auth, Dashboard, Transactions, Services, Exchanges, Payments, Reminders, Accounts, Calendar, Splits
```

## Requisitos

- Node.js 20+
- Python 3.11+
- Redis (opcional, solo para Celery: recordatorios periódicos y refresco automático de tasas)

## Ejecutar backend

```bash
cd backend
.\venv\Scripts\activate          # Windows
# source venv/bin/activate        # Linux/Mac

python manage.py migrate
python manage.py runserver        # http://127.0.0.1:8000
```

Editor SQLite/DRF: `http://127.0.0.1:8000/admin/` · API: `http://127.0.0.1:8000/api/`
Superuser: `python manage.py createsuperuser`

## Ejecutar frontend

```bash
cd frontend
npm install
npm run dev       # http://localhost:5173 → proxy /api → :8000
```

## Ejecutar Celery (opcional — recordatorios automáticos)

```bash
cd backend
celery -A config worker -l info     # worker
celery -A config beat -l info       # beat (refresh tasas 10min, recordatorios 1h, pagos atascados 1h)
```

Sin Redis, usa los management commands equivalentes:

```bash
python manage.py run_reminders     # crea recordatorios de servicios activos
python manage.py refresh_rates     # refresca tasas Binance y muestra el board
python manage.py capture_daily_rates  # guarda el registro diario si no existe
```

## Registro diario automático (Cambios)

El registro de hoy se guarda solo, sin red ni infraestructura: al **abrir la app**
(dashboard o pestaña Cambios), si el día aún no tiene registro se captura
automáticamente desde ve.dolarapi.com (oficial USD/EUR) + promedio P2P.
Con Celery + Redis activo, además hay captura programada **todos los días a las 12:00
hora Caracas** (`capture-daily-rates`, tarea beat). Nunca pisa un registro manual.

## Tests

```bash
cd backend && .\venv\Scripts\python manage.py test accounts
cd frontend && npm run build        # verificación de compilación
```

## Módulos y funcionalidad

| Módulo | Descripción |
|--------|-------------|
| Auth | Login + Registro (email, token) + cambio de contraseña |
| Cuentas | Banco, efectivo, crypto, PayPal — cada una con su moneda |
| Transacciones | CRUD completo con categorías, filtros, búsqueda y totales |
| Servicios | CRUD + ciclo de facturación + "Pagar ahora" (procesa pago, crea gasto, adelanta la fecha, marca recordatorios) |
| Cambios | Control diario (12:00 Caracas): BCV dólar, BCV euro y Binance P2P USDT→Bs (venta). Captura sugerida (scrap BCV + P2P con filtro de anuncios), mediana P2P, gráfico 30 días e histórico con variaciones |
| Pagos | Métodos de pago (tarjeta/PayPal) + pagos centralizados con procesamiento simulado |
| Recordatorios | Auto-generados por servicios activos (3 días antes) + CRUD + tipos (general, pago, servicio, ahorro, deuda) + frecuencia configurable (diario, semanal, quincenal, mensual, anual o cada N días) + dismiss/snooze + canales por recordatorio: Telegram, email y notificación nativa (Atajo de iOS) |
| Ahorros | Metas de ahorro (PC, viaje, etc.) con abonos/retiros e historial + simulador de cuenta de ahorros con interés compuesto configurable |
| Recurrentes | Ingresos recurrentes (nómina, alquiler, bono…) semanales, quincenales, mensuales o anuales que se registran solos en la cuenta y suman al saldo |
| Gastos compartidos | Grupos con miembros, gastos repartidos en partes iguales / montos exactos / porcentajes / partes, saldos por miembro, sugerencias de liquidación, pagos entre miembros e **invitaciones a otras cuentas de Payrole** por correo: el invitado recibe una notificación en la campana y puede aceptar o rechazar; al aceptar se vincula como miembro y comparte el grupo (API `/api/splits/…` y `/api/splits/notifications/…`) |
| Dashboard | Hero con balance total / flujo neto, balance histórico, balances por moneda, flujo mensual (6 meses), próximos vencimientos con botón "Pagar", movimientos recientes y accesos rápidos |

## Recordatorios por email (Resend)

1. Crea una API key en [resend.com](https://resend.com).
2. Verifica el dominio **payrole.site** en Resend (o usa `onboarding@resend.dev` para pruebas).
3. En `backend/.env`:
   ```
   RESEND_API_KEY=re_xxxxxxxx
   RESEND_FROM=Payrole <no-reply@payrole.site>
   ```
4. Reinicia el servidor. Los recordatorios vencidos se envían solos con Celery
   (`run_due_reminders`), o a mano: `python manage.py run_reminders`.
5. Cada recordatorio pendiente tiene botón **"Enviar"** para probar el envío al instante.

## Recordatorios por Telegram (bot @payrolevebot)

1. En el chat con [@BotFather](https://t.me/BotFather) crea/obtén el token del bot.
2. En `backend/.env` agrega:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC...
   TELEGRAM_BOT_USERNAME=payrolevebot
   TELEGRAM_WEBHOOK_URL=https://payrole.89.33.6.11.nip.io/api/reminders/telegram/webhook/
   # Opcional: TELEGRAM_WEBHOOK_SECRET=... (si falta se deriva del token)
   ```
3. Aplica la migración (`python manage.py migrate`) y reinicia el backend.
4. Registra el webhook una sola vez:
   ```bash
   python manage.py set_telegram_webhook
   # consultar: python manage.py set_telegram_webhook --info
   ```
5. En la app: **Recordatorios → Recordatorios por Telegram → Conectar Telegram**.
   Abre el enlace en Telegram y pulsa **Iniciar** (o envía `/start CÓDIGO`). La app
   detecta la conexión automáticamente y muestra el chat enlazado.
6. Cada recordatorio vencido se envía por los canales activos en ese recordatorio
   (Telegram, email y/o notificación nativa). El mensaje de Telegram incluye los
   botones **Hecho** y **Posponer 1 día**. También puedes probar con **Enviar prueba**
   o **Enviar** en cada recordatorio.

Comandos del bot: `/start CÓDIGO`, `/estado`, `/desenlazar`, `/ayuda`. Un chat de
Telegram solo puede estar enlazado a una cuenta a la vez y cada usuario solo
recibe sus propios recordatorios.

## Recordatorios: tipos, frecuencia y notificaciones nativas (iOS Shortcut)

- Cada recordatorio tiene **tipo** (General, Pago, Servicio, Ahorro, Deuda/Cobro),
  **frecuencia** (una vez, diario, semanal, quincenal, mensual, anual o
  personalizada cada N días) y canales independientes: **Telegram**, **email
  (Resend)** y **notificación nativa**. Al enviarse un recordatorio recurrente,
  avanza automáticamente a la próxima fecha.
- **Activar notificaciones nativas**: en la tarjeta *Notificaciones nativas (iOS
  Shortcut)* pulsa **Activar notificaciones nativas**. Se genera una URL segura
  con un token que puedes copiar o rotar; **Desactivar** invalida el token.
- El Atajo de iOS debe hacer: 1) **Obtener contenido de URL** (GET) con esa URL;
  2) **Repetir con cada elemento** sobre `reminders`; 3) **Mostrar notificación**
  usando `title` y `message`; 4) ejecutarse con una automatización (por ejemplo,
  cada 5 o 15 minutos).
- La URL (`/api/reminders/native/pending/?token=...`) reclama los recordatorios
  vencidos con notificación nativa activa y no los repite en la siguiente
  consulta. Si además está activo Telegram/email, la notificación nativa se
  conserva en cola aunque el otro canal se envíe primero.
- Endpoints autenticados: `GET /api/reminders/native/settings/`,
  `POST /api/reminders/native/enable/`, `POST /api/reminders/native/rotate/`,
  `POST /api/reminders/native/disable/`.

## Ahorros

Módulo `/savings` (API `/api/savings/`):

- **Metas** (`/api/savings/goals/`): nombre, descripción, monto objetivo, moneda,
  fecha meta opcional, icono y prioridad. Cada meta acumula abonos y retiros
  (`/api/savings/entries/`); al alcanzar el monto objetivo se marca como cumplida
  automáticamente. Permite historial de movimientos y eliminar movimientos.
- **Abonos desde cuentas (dinero bloqueado)**: al abonar se puede elegir una cuenta
  de origen (misma moneda); el monto se descuenta de su saldo disponible y queda
  bloqueado como ahorro. El dashboard lo muestra en `savings_total` y en
  `balances_by_currency[moneda].savings`, incluido en `total_balance`, sin contarlo
  como egreso en el flujo. Al retirar con cuenta destino se devuelve el dinero; al
  eliminar un movimiento o la meta se revierte el efecto en la cuenta.
- **Simulador** (`/api/savings/settings/`, `/api/savings/simulate/`): guarda la
  configuración por usuario (interés anual %, capital inicial, abono mensual, plazo
  en meses y moneda) y devuelve saldo final, total aportado, interés ganado y la
  proyección mes a mes con interés compuesto mensual.

## Ingresos recurrentes

Módulo **Recurrentes** (`/recurring`, API `/api/transactions/recurring/`):

- Al crear un **Ingreso** en Transacciones se puede marcar «Repetir este ingreso
  automáticamente» y elegir la frecuencia (semanal, quincenal, mensual o anual):
  el ingreso actual se registra y se crea la programación con su misma cuenta y
  categoría; la próxima fecha se calcula desde hoy. También se pueden crear,
  editar, pausar o eliminar desde «Gestionar ingresos recurrentes» en Transacciones.
- Configura nombre, monto, cuenta, frecuencia (semanal, quincenal, mensual o
  anual), próxima fecha y estado (activo/pausado). La moneda se toma de la cuenta.
- Al llegar la fecha se crea automáticamente una transacción de ingreso con
  categoría **«Ingresos recurrentes»**, se suma al saldo de la cuenta y se avanza
  la próxima fecha (conservando el día; en meses cortos usa el último día).
  Si hubo varias fechas vencidas, se ponen al día automáticamente.
- El procesamiento ocurre al abrir el dashboard, Transacciones o Recurrentes, y
  también por Celery (`run-recurring-incomes` cada hora) o a mano:
  `python manage.py run_recurring_incomes`.
- Acciones: **Registrar ahora** (adelanta la próxima ocurrencia), pausar/activar,
  editar y eliminar (los ingresos ya generados se conservan).

## Servicios: cobro automático y pago en bolívares

- Los servicios activos con **cobro automático** (`auto_pay`, activado por
  defecto) se cobran solos al llegar `next_payment_date`: se crea un pago
  completado, un egreso con categoría «Servicios», se **resta del saldo** de la
  cuenta y se avanza la fecha al siguiente ciclo conservando el día del mes
  (mensual/anual ajustado al fin de mes). Se procesan al abrir Dashboard o
  Servicios, por Celery (`run-due-services` cada hora) o con
  `python manage.py charge_services`.
- Si el servicio es en USD/USDT/EUR y se marca **Pagar en bolívares**, se elige
  la tasa (`rate_source`): **BCV Dólar** (`usd_bs`), **BCV Euro** (`eur_bs`) o
  **Binance** (`usdt_bs`). Se aceptan cuentas en **VES, USD o USDT**: con una
  cuenta VES se resta el monto convertido a bolívares; con una cuenta USD/USDT
  se calculan los bolívares con la tasa elegida y se descuentan de la cuenta los
  dólares/USDT equivalentes (según la tasa de la moneda de esa cuenta).
- Cada servicio se puede pausar o desactivar el cobro automático para pagarlo
  manualmente con «Pagar ahora» (que también aplica la tasa seleccionada).

## Conversiones entre cuentas (Facebank, Zinli, Binance…)

- En **Cambios** se puede registrar una **conversión entre cuentas** propias
  (por ejemplo Facebank → Zinli o Zinli → Binance). Se eligen cuenta origen,
  cuenta destino, monto, tasa y monto recibido (editable para comisiones); las
  cuentas pueden tener distinta moneda (USD, USDT, VES, EUR…).
- Al guardar se descuenta el monto de la cuenta origen y se suma el recibido a
  la destino, sin crear ingresos ni egresos en las gráficas. Al eliminar una
  conversión se revierten ambos saldos.
- API: `/api/exchanges/conversions/` (listar, crear y eliminar). Tasa por
  defecto: 1 entre USD/USDT; con VES usa las tasas diarias (BCV/Binance).

## Categorías editables y colores en la gráfica

- En **Transacciones → Categorías** (o desde **Editar colores** en la gráfica de
  egresos del dashboard) se pueden crear, renombrar, **cambiar el color** y
  eliminar categorías de egreso e ingreso. Las transacciones existentes se
  conservan sin categoría si se elimina una.
- El color elegido se usa en el donut y la leyenda de **Egresos por categoría**
  del dashboard; las filas de transacciones muestran un punto con su color.
- API: `/api/transactions/categories/` (CRUD completo). `color` debe ser
  hexadecimal `#RRGGBB`.

## Gastos compartidos recurrentes y avisos de deuda

- Al crear un gasto compartido se puede marcar **«Repetir este gasto
  automáticamente»** (semanal, quincenal, mensual o anual). Cada ocurrencia se
  registra como un gasto nuevo y se **acumula** en el total y los saldos del grupo.
- En el detalle del grupo se gestionan los recurrentes: pausar/activar, editar
  descripción, monto, pagador, frecuencia, próxima fecha o estado, y eliminar
  (los gastos ya generados se conservan).
- Los miembros con cuenta de Payrole reciben una **notificación en la app y por
  Telegram** con el monto que les corresponde pagar, mostrado como
  `-(MONEDA monto)`. Los saldos negativos de los miembros también se muestran
  entre paréntesis, por ejemplo `-(USD 50.00)`, hasta que registren el pago.
- API: `/api/splits/recurring-expenses/` (CRUD y `POST .../{id}/toggle/`).
  Procesamiento automático al abrir el grupo/listado, por Celery
  (`run-recurring-splits` cada hora) o con `python manage.py run_recurring_splits`.

## Calendario de pagos

Pestaña **Calendario**: vista mensual con servicios, pagos pendientes y
recordatorios (chips de colores), navegación de meses, botón "Hoy",
costo estimado del mes en servicios y lista de próximos eventos.
Endpoint: `GET /api/dashboard/calendar/?month=YYYY-MM`.

## Rendimiento

**Frontend**
- **Liquid Brutal (Calma + paleta retro)** de la skill `liquid-brutal`: variables `--lb-*`, `html[data-lb-estilo="calma"][data-lb-paleta="retro"][data-lb-theme="light|dark"]`, `body.lb`; CSS base → calma → desktop → retro copiados a `src/styles/` y comportamiento en `src/lib/liquid-brutal.js`. Shell de escritorio con sidebar y topbar de vidrio, app móvil con prisma, pager de saldos, acciones redondas, tabbar flotante con gota y hoja «Más»; botones líquidos, segmentados con gota viajera y foco visible.
- Tema claro/oscuro (oscuro por defecto, guardado en `payrole-theme`), botón de privacidad que difumina importes (`lb-hidden-amounts`) y contraste AA verificado en ambos temas con texto y SVG.
- Gráficas SVG propias (`src/components/charts.jsx`, sin Recharts): ~100 KB gzip menos de JS y carga inicial del dashboard un ~43 % más ligera.
- Caché en memoria para GET (`getCached` en `src/api/axios.js`): deduplica peticiones en vuelo, TTL de 10–60 s y se invalida automáticamente con cualquier mutación (POST/PATCH/DELETE).
- **Revalidación automática** (`useAutoRefresh`): dashboard, transacciones, servicios, cambios, pagos, recordatorios, cuentas y calendario se refrescan cada 30–45 s y al volver a la pestaña/enfocar/recuperar red; se pausa con diálogos abiertos. El dashboard muestra "Actualizado HH:MM · se actualiza solo".
- **Catálogos completos**: `getAllCached` recorre páginas (`page_size=100`) para que los selects de cuentas, categorías, métodos y servicios nunca se corten en 10; métodos de pago tienen paginador propio.
- Búsqueda de transacciones con debounce (300 ms) y peticiones cancelables (`AbortSignal`); guardas contra respuestas fuera de orden.
- Chunks vendor separados (`vendor-react`, `vendor-clerk`, `vendor-http`) para cachear entre despliegues; prefetch en reposo de las rutas lazy y `preconnect` a la API.
- **Accesibilidad**: foco visible y contraste AA auditado en ambos temas (0 fallos a 1440/1024/768/390/360 px), modales y hoja «Más» con `inert`/`aria-labelledby`/trampa de foco y retorno de foco, botones e inputs de ≥40 px, cabeceras móviles a ancho completo, movimiento reducido respetado y calendario con tope de 3 eventos/día + "+N más".
- **Gastos compartidos**: páginas `/splits` y `/splits/:groupId` con resumen global por moneda, CRUD de grupos y miembros, gastos con vista previa del reparto y validación, sugerencias de liquidación y pagos entre miembros; enlazado en sidebar, hoja «Más» y rutas lazy.

**Backend**
- `DashboardSummaryView` y `CalendarEventsView` sin N+1: agregados agrupados en SQL (flujo mensual en 1 consulta), totales pendientes por cuenta en 1 consulta y filtros de fecha en base de datos. El resumen del dashboard se resuelve en ~10 consultas constantes.
- Paginación estándar con `page_size` opcional (máx. 100) y orden determinista con desempate por `id` en todos los listados (evita duplicados/faltantes al paginar con fechas repetidas).
- Índices compuestos en transacciones, cuentas, servicios, pagos, recordatorios y tasas (ver migraciones nuevas; ejecutar `python manage.py migrate` al desplegar).
- App `splits` con reparto en centavos (sin perder unidades), agregados por grupo/moneda y suite de pruebas propia (13 tests nuevos; 48 en total).
- Caché de APIs externas (dolarapi 10 min, Binance P2P 5 min, ticker 30 s) con `requests.Session`; `suggest` hace un solo fetch externo por petición.
- `GZipMiddleware`, conexiones persistentes (`CONN_MAX_AGE`), SQLite en modo WAL + `synchronous=NORMAL`, y renderer JSON únicamente en producción.
- Procesos por lotes en recordatorios (`bulk_create`) y operaciones contables atómicas (`transaction.atomic`).
- Caché configurable: `CACHE_URL=redis://…` usa Redis; si no, LocMem.

**Estudio de producto:** [`docs/ESTUDIO_FINANZAS.md`](docs/ESTUDIO_FINANZAS.md) — diagnóstico y roadmap priorizado (ledger de partida doble, transferencias, presupuestos, tarjetas/deudas, importación CSV, reportes, PWA, etc.).

## Notas

- Las tasas muestran siempre su fuente (dolarapi / p2p / último valor guardado).
- Todas las listas largas muestran máximo **10 filas por página** con paginado (API `?page=N` + componente Pager en el frontend).
- El procesamiento de pagos es simulado (92% éxito) — listo para conectar un proveedor real.
- Dominio de producción: **payrole.site** (verificado en Resend para el envío de recordatorios).
