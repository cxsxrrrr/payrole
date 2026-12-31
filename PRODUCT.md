# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Frontend: React 19 + Vite 8 + Tailwind CSS 3 + React Router 7 + Recharts + Axios.
Backend: Django 5.2 + Django REST Framework + Token auth + Celery/Redis (opcional) + SQLite.

## Users

One primary user (Spanish, Venezuela): the owner, managing personal finances —
incoming/outgoing payments, subscriptions, crypto→bolívares conversions, and
card/PayPal payments to services — from a single app. Multi-user support exists
in the data model but the day-to-day job is single-owner.

## Product Purpose

Centralize every money movement of a personal finance life (income, expenses,
services/subscriptions, currency exchanges, card/PayPal payments, reminders)
into one dashboard with charts and proactive payment reminders. Success: the
owner always knows what is coming, what was paid, and how money flows.

## Positioning

A personal finance command center where crypto→fiat conversions, card/PayPal
outflows, and bill reminders live in one journal instead of scattered apps and
tables. Rates come from real sources (Binance API for crypto; manual/reference
USD→VES) when available, with local/demo fallback so the app always works.

## Operating Context

- Spanish-language UI (Venezuelan context: bolívares, USD, crypto).
- Desktop-first web app; responsive for mobile use.
- Runs locally: Django on 8000, Vite on 5173.
- Reminders driven by Celery beat or a manual management command when Redis is absent.

## Capabilities and Constraints

Confirmed capabilities:
- Accounts/billeteras (bank, cash, crypto, PayPal, card), transactions with categories.
- Services with billing cycles and next payment dates.
- Exchange pairs, rates (Binance live fetch + manual P2P VE quote), exchange operations (buy/sell).
- Payment methods (card/PayPal) and payments to services, auto-processed (simulated).
- Reminders with frequency; dashboard summary + charts.
- Token-based auth: login, register, session persistence.

Explicitly undecided:
- Reminder delivery channel (in-app only vs email) — in-app badge + dashboard for now.
- Deployment target (local dev first; Hostinger shared hosting is a known interest).
- Production database (SQLite for dev; decide at deploy time).

## Brand Commitments

- Product name: Payrole. Spanish UI copy. No logo/brand assets exist yet (the "P" tile in `public/favicon.svg` is the app mark).
- Visual direction (actualizada 2026-12-30): **neobrutalismo** según la skill
  `neobrutalist-web` — fondo crema, bloques de color plano saturado, bordes negros
  gruesos, sombras duras sin blur, esquinas muy redondeadas y una sola tipografía
  variable (Lexend autoalojada). Semántica fija: menta = dinero que entra,
  rojo = dinero que sale, amarillo = acción primaria, lila = servicios, rosa = pagos.
  Sustituye la dirección anterior "dark fintech premium".
- Rates source (pinned): Binance API for crypto pairs + manual P2P VE reference rate.

## Evidence on Hand

- Full Django API exists (models, serializers, viewsets, admin, migrations).
- React app exists with Login + read-only pages for dashboard/transactions/services/exchanges/reminders.
- Superuser `admin@payrole.com` / `admin123` (dev only).
- Metrics in dashboard are real aggregates from the DB.
- No real commercial claims, testimonials, or photos exist — nothing to fabricate.

## Product Principles

1. One journal for every money event — income, expense, exchange, payment.
2. Rates always show their source and age (live vs reference).
3. See the future: upcoming payments and reminders are first-class, not buried.
4. Real data in; demo/fallback only when the network can't answer, clearly labeled.
5. Precision > decoration: balances and graphs must read instantly.

## Accessibility & Inclusion

Target WCAG 2.1 AA: black-on-accent contrast ≥ 4.5:1 (all fills exceed 6:1),
secondary text uses 68% ink on cream (≥ 7:1), visible focus ring everywhere,
skip link, focus-trapped modal/drawer with Escape and focus restore, route-change
focus/title updates, aria-live toasts, and tap targets ≥ 40px (44px primary).
All motion respects `prefers-reduced-motion`.
