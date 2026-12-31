# Payrole

Sistema personal para gestionar pagos entrantes y salientes, expensas, servicios, cambios de moneda (crypto ↔ bolívares), pagos con tarjeta/PayPal, gráficas de flujo de dinero y recordatorios.

## Estructura

```
payrole/
├── PRODUCT.md          # Contexto de producto (impeccable)
├── DESIGN.md           # Sistema de diseño (neobrutalista, skill neobrutalist-web)
├── backend/            # Django 5 + Django REST Framework
│   ├── accounts/       # Usuarios (email, registro, password) + cuentas/billeteras
│   ├── transactions/   # Ingresos/gastos + categorías
│   ├── services/       # Servicios recurrentes (ciclos, pagar desde la app)
│   ├── exchanges/      # Pares, tasas (Binance live) + operaciones
│   ├── payments/       # Métodos (tarjeta/PayPal) + pagos procesados
│   ├── reminders/      # Recordatorios (auto-generados + CRUD)
│   └── dashboard/      # Resumen, flujo mensual, próximos pagos
└── frontend/           # React 19 + Vite 8 + CSS neobrutalista propio (Lexend local) + Recharts
    ├── src/index.css   # tokens --nb-* y componentes (sin Tailwind)
    └── src/pages/      # auth, Dashboard, Transactions, Services, Exchanges, Payments, Reminders, Accounts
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
| Recordatorios | Auto-generados por servicios activos + CRUD + dismiss/snooze |
| Dashboard | Balances por moneda, flujo mensual (6 meses), próximos vencimientos con botón "Pagar", movimientos recientes |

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

## Calendario de pagos

Pestaña **Calendario**: vista mensual con servicios, pagos pendientes y
recordatorios (chips de colores), navegación de meses, botón "Hoy",
costo estimado del mes en servicios y lista de próximos eventos.
Endpoint: `GET /api/dashboard/calendar/?month=YYYY-MM`.

## Rendimiento

**Frontend**
- Gráficas SVG propias (`src/components/charts.jsx`, sin Recharts): ~100 KB gzip menos de JS y carga inicial del dashboard un ~43 % más ligera.
- Caché en memoria para GET (`getCached` en `src/api/axios.js`): deduplica peticiones en vuelo, TTL de 10–60 s y se invalida automáticamente con cualquier mutación (POST/PATCH/DELETE).
- Búsqueda de transacciones con debounce (300 ms) y peticiones cancelables (`AbortSignal`); guardas contra respuestas fuera de orden.
- Chunks vendor separados (`vendor-react`, `vendor-clerk`, `vendor-http`) para cachear entre despliegues; prefetch en reposo de las rutas lazy y `preconnect` a la API.

**Backend**
- `DashboardSummaryView` y `CalendarEventsView` sin N+1: agregados agrupados en SQL (flujo mensual en 1 consulta), totales pendientes por cuenta en 1 consulta y filtros de fecha en base de datos. El resumen del dashboard se resuelve en ~10 consultas constantes.
- Índices compuestos en transacciones, cuentas, servicios, pagos, recordatorios y tasas (ver migraciones nuevas; ejecutar `python manage.py migrate` al desplegar).
- Caché de APIs externas (dolarapi 10 min, Binance P2P 5 min, ticker 30 s) con `requests.Session`; `suggest` hace un solo fetch externo por petición.
- `GZipMiddleware`, conexiones persistentes (`CONN_MAX_AGE`), SQLite en modo WAL + `synchronous=NORMAL`, y renderer JSON únicamente en producción.
- Procesos por lotes en recordatorios (`bulk_create`) y operaciones contables atómicas (`transaction.atomic`).
- Caché configurable: `CACHE_URL=redis://…` usa Redis; si no, LocMem.

## Notas

- Las tasas muestran siempre su fuente (dolarapi / p2p / último valor guardado).
- Todas las listas largas muestran máximo **10 filas por página** con paginado (API `?page=N` + componente Pager en el frontend).
- El procesamiento de pagos es simulado (92% éxito) — listo para conectar un proveedor real.
- Dominio de producción: **payrole.site** (verificado en Resend para el envío de recordatorios).
