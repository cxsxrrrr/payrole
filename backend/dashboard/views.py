from collections import defaultdict
from datetime import date, datetime, time as dtime, timedelta

from django.db.models import Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Account
from exchanges.services import capture_today_if_missing, reference_rates
from payments.models import Payment
from reminders.models import Reminder
from savings.models import SavingsEntry
from services.models import Service
from transactions.models import Transaction
from transactions.services import pending_totals_by_account


MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
# Solo se muestran en «Próximos vencimientos» los que caen dentro de esta ventana
# (los vencidos siempre entran). Lo que falta meses no debe alertar todavía.
UPCOMING_HORIZON_DAYS = 15


def _to_usd(amount, currency, rates):
    """Convierte un monto a USD usando tasas ya cargadas (sin tocar la BD)."""
    if amount is None:
        return 0.0
    currency = (currency or '').upper()
    if currency in ('USD', 'USDT'):
        return float(amount)
    if currency == 'VES':
        rate = rates.get('usdt_bs')
        return float(amount / rate) if rate else 0.0
    if currency == 'EUR':
        rate = rates.get('usdt_bs')
        eur = rates.get('eur_bs')
        return float(amount * eur / rate) if (rate and eur) else 0.0
    return 0.0


def _shift_month(year, month, delta):
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _month_bounds(year, month):
    next_year, next_month = _shift_month(year, month, 1)
    return date(year, month, 1), date(next_year, next_month, 1)


def _aware_min(date_value, tz):
    return timezone.make_aware(datetime.combine(date_value, dtime.min), tz)


class CalendarEventsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        month_param = request.query_params.get('month')
        if month_param:
            try:
                year, month = (int(x) for x in month_param.split('-')[:2])
                start = date(year, month, 1)
            except (TypeError, ValueError):
                return Response(
                    {'error': 'Formato de mes inválido. Usa YYYY-MM.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            start = timezone.localdate().replace(day=1)
        end = (start + timedelta(days=32)).replace(day=1)
        tz = timezone.get_current_timezone()
        start_dt = _aware_min(start, tz)
        end_dt = _aware_min(end, tz)
        now = timezone.now()

        events = []
        service_month_cost = 0.0

        services = Service.objects.filter(
            user=user, status='active',
            next_payment_date__gte=start, next_payment_date__lt=end,
        ).only('id', 'name', 'amount', 'currency', 'next_payment_date')
        for service in services:
            amount = float(service.amount)
            service_month_cost += amount
            events.append({
                'date': service.next_payment_date.isoformat(),
                'kind': 'service',
                'id': service.id,
                'label': service.name,
                'amount': amount,
                'currency': service.currency,
            })

        payments = Payment.objects.filter(
            user=user, status__in=['pending', 'processing'],
            created_at__gte=start_dt, created_at__lt=end_dt,
        ).select_related('account')
        for payment in payments:
            created = timezone.localtime(payment.created_at).date()
            events.append({
                'date': created.isoformat(),
                'kind': 'payment',
                'id': payment.id,
                'label': payment.description or (f"Pago {payment.account.name}" if payment.account else 'Pago'),
                'amount': float(payment.amount),
                'currency': payment.currency,
            })

        reminders = Reminder.objects.filter(
            user=user, status__in=['pending', 'sent'],
            due_date__gte=start_dt, due_date__lt=end_dt,
        ).select_related('service')
        for reminder in reminders:
            due = timezone.localtime(reminder.due_date).date()
            events.append({
                'date': due.isoformat(),
                'kind': 'reminder',
                'id': reminder.id,
                'label': reminder.title,
                'amount': float(reminder.service.amount) if reminder.service else None,
                'currency': reminder.service.currency if reminder.service else None,
                'overdue': reminder.status == 'pending' and reminder.due_date <= now,
                'status': reminder.status,
            })

        events.sort(key=lambda e: (e['date'], e['kind']))

        return Response({
            'month': start.isoformat(),
            'events': events,
            'service_month_cost': service_month_cost,
            'month_name': f"{MONTH_NAMES[start.month - 1]} {start.year}",
        })


class DashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from services.billing import process_due_services
        from transactions.recurring import process_due_recurring_incomes

        user = request.user
        process_due_recurring_incomes(user=user)
        process_due_services(user=user)
        now = timezone.now()
        capture_today_if_missing(user)
        rates = reference_rates(user)

        accounts = list(Account.objects.filter(user=user).only('id', 'currency', 'balance'))
        pending_by_account = pending_totals_by_account(user)

        balances_by_currency = defaultdict(
            lambda: {
                'balance': 0.0, 'savings': 0.0, 'count': 0,
                'pending_in': 0.0, 'pending_out': 0.0,
            }
        )
        total_balance = 0.0
        for account in accounts:
            total_balance += _to_usd(account.balance, account.currency, rates)
            block = balances_by_currency[account.currency]
            block['balance'] += float(account.balance)
            block['count'] += 1
            pending = pending_by_account.get(account.id)
            if pending:
                block['pending_in'] += float(pending['pending_in'])
                block['pending_out'] += float(pending['pending_out'])

        # Ahorros bloqueados: el dinero apartado en metas sigue siendo parte del
        # patrimonio (se muestra en el dashboard) pero ya no está en las cuentas
        # disponibles para gastar.
        savings_by_currency = {}
        savings_total = 0.0
        savings_rows = (
            SavingsEntry.objects.filter(goal__user=user)
            .values('goal__currency')
            .annotate(total=Sum('amount'))
        )
        for row in savings_rows:
            amount = float(row['total'] or 0)
            if amount <= 0:
                continue
            currency = (row['goal__currency'] or 'USD').upper()
            savings_by_currency[currency] = savings_by_currency.get(currency, 0.0) + amount
            savings_total += _to_usd(amount, currency, rates)
        for currency, amount in savings_by_currency.items():
            block = balances_by_currency[currency]
            block['savings'] += amount
            block['balance'] += amount
        total_balance += savings_total

        # Totales históricos: una sola consulta agrupada por tipo y moneda.
        income = 0.0
        expense = 0.0
        flow_rows = (
            Transaction.objects.filter(user=user, status='completed')
            .values('transaction_type', 'account__currency')
            .annotate(total=Sum('amount'))
        )
        for row in flow_rows:
            usd = _to_usd(row['total'], row['account__currency'], rates)
            if row['transaction_type'] == 'income':
                income += usd
            elif row['transaction_type'] == 'expense':
                expense += usd
        net_flow = income - expense

        monthly_flow = self._monthly_flow(user, rates)
        expenses_by_category, expenses_category_months = self._expenses_by_category(user, rates)

        upcoming_services = list(
            Service.objects.filter(user=user, status='active')
            .exclude(next_payment_date__lt=now.date())
            .order_by('next_payment_date')
            .only('id', 'name', 'amount', 'currency', 'next_payment_date')[:30]
        )
        pending_payments = list(
            Payment.objects.filter(user=user, status__in=['pending', 'processing'])
            .select_related('account')
            .order_by('created_at')[:30]
        )
        pending_reminders = list(
            Reminder.objects.filter(user=user, status='pending')
            .order_by('due_date')
            .only('id', 'title', 'due_date')[:30]
        )

        upcoming = []
        for s in upcoming_services:
            upcoming.append({
                'kind': 'service',
                'id': s.id,
                'label': s.name,
                'amount': float(s.amount),
                'currency': s.currency,
                'date': s.next_payment_date.isoformat(),
            })
        for p in pending_payments:
            upcoming.append({
                'kind': 'payment',
                'id': p.id,
                'label': p.description or (f"Pago {p.account.name}" if p.account else 'Pago'),
                'amount': float(p.amount),
                'currency': p.currency,
                'date': timezone.localtime(p.created_at).date().isoformat(),
                'status': p.status,
            })
        for r in pending_reminders:
            upcoming.append({
                'kind': 'reminder',
                'id': r.id,
                'label': r.title,
                'amount': None,
                'currency': None,
                'date': timezone.localtime(r.due_date).date().isoformat(),
                'status': 'overdue' if r.due_date <= now else 'pending',
            })
        horizon = (now.date() + timedelta(days=UPCOMING_HORIZON_DAYS)).isoformat()
        upcoming = [item for item in upcoming if item['date'] <= horizon]
        upcoming.sort(key=lambda x: (x['date'], x['kind'], x['id']))
        upcoming = upcoming[:8]

        recent_transactions = list(
            Transaction.objects.filter(user=user)
            .select_related('account')
            .order_by('-date', '-id')[:6]
        )

        return Response({
            'generated_at': timezone.now().isoformat(),
            'total_balance': round(total_balance, 2),
            'savings_total': round(savings_total, 2),
            'savings_by_currency': {
                currency: round(amount, 4) for currency, amount in savings_by_currency.items()
            },
            'total_income': round(income, 2),
            'total_expense': round(expense, 2),
            'net_flow': round(net_flow, 2),
            'accounts_count': len(accounts),
            'upcoming_services': len(upcoming_services),
            'pending_reminders': len(pending_reminders),
            'balances_by_currency': {
                currency: {
                    'balance': round(block['balance'], 4),
                    'savings': round(block['savings'], 4),
                    'count': block['count'],
                    'pending_in': round(block['pending_in'], 4),
                    'pending_out': round(block['pending_out'], 4),
                }
                for currency, block in balances_by_currency.items()
            },
            'monthly_flow': monthly_flow,
            'expenses_by_category': expenses_by_category,
            'expenses_category_months': expenses_category_months,
            'upcoming': upcoming,
            'conversion': {
                'base': 'USD',
                'note': 'Totales convertidos a USD equivalents con las tasas del día (P2P para Bs, contado de último registro diario).',
            },
            'recent_transactions': [
                {
                    'id': t.id,
                    'type': t.transaction_type,
                    'amount': float(t.amount),
                    'currency': t.account.currency,
                    'description': t.description,
                    'date': t.date.isoformat(),
                }
                for t in recent_transactions
            ],
        })

    @staticmethod
    def _expenses_by_category(user, rates):
        """Gastos completados agrupados por categoría: histórico y por mes (USD)."""
        tz = timezone.get_current_timezone()
        rows = (
            Transaction.objects.filter(
                user=user, status='completed', transaction_type='expense',
            )
            .annotate(month=TruncMonth('date'))
            .values('month', 'category_id', 'category__name', 'category__color', 'account__currency')
            .annotate(total=Sum('amount'))
        )
        all_groups = {}
        month_groups = {}
        for row in rows:
            amount = _to_usd(row['total'], row['account__currency'], rates)
            if amount <= 0:
                continue
            month_value = row['month']
            if month_value is None:
                continue
            if isinstance(month_value, datetime) and timezone.is_aware(month_value):
                month_value = timezone.localtime(month_value, tz)
            month_key = f"{month_value.year:04d}-{month_value.month:02d}"
            month_label = f"{MONTH_NAMES[month_value.month - 1]} {month_value.year}"
            key = row['category_id']
            name = row['category__name'] or 'Sin categoría'
            color = row['category__color'] or ''

            if key not in all_groups:
                all_groups[key] = {'id': key, 'name': name, 'color': color, 'total': 0.0}
            all_groups[key]['total'] += amount

            block = month_groups.setdefault(
                month_key,
                {'month': month_key, 'label': month_label, 'categories': {}, 'total': 0.0},
            )
            cats = block['categories']
            if key not in cats:
                cats[key] = {'id': key, 'name': name, 'color': color, 'total': 0.0}
            cats[key]['total'] += amount
            block['total'] += amount

        def finish(groups):
            items = sorted(groups.values(), key=lambda item: (-item['total'], item['name']))
            for item in items:
                item['total'] = round(item['total'], 2)
            return items

        all_items = finish(all_groups)
        months = []
        for month_key in sorted(month_groups.keys(), reverse=True):
            block = month_groups[month_key]
            months.append({
                'month': block['month'],
                'label': block['label'],
                'total': round(block['total'], 2),
                'categories': finish(block['categories']),
            })
        return all_items, months

    @staticmethod
    def _monthly_flow(user, rates):
        """Flujo de los últimos 6 meses en UNA sola consulta agrupada por mes/tipo/moneda."""
        today = timezone.localdate()
        tz = timezone.get_current_timezone()
        months = []
        for i in range(5, -1, -1):
            year, month = _shift_month(today.year, today.month, -i)
            start, end = _month_bounds(year, month)
            months.append((year, month, _aware_min(start, tz), _aware_min(end, tz)))

        range_start = months[0][2]
        range_end = months[-1][3]
        rows = (
            Transaction.objects.filter(
                user=user, status='completed', date__gte=range_start, date__lt=range_end,
            )
            .annotate(month=TruncMonth('date'))
            .values('month', 'transaction_type', 'account__currency')
            .annotate(total=Sum('amount'))
        )

        bucket = defaultdict(lambda: [0.0, 0.0])
        for row in rows:
            month_value = row['month']
            if isinstance(month_value, datetime):
                month_value = timezone.localtime(month_value)
            key = (month_value.year, month_value.month)
            usd = _to_usd(row['total'], row['account__currency'], rates)
            if row['transaction_type'] == 'income':
                bucket[key][0] += usd
            elif row['transaction_type'] == 'expense':
                bucket[key][1] += usd

        return [
            {
                'month': MONTH_NAMES[month - 1],
                'income': round(bucket[(year, month)][0], 2),
                'expense': round(bucket[(year, month)][1], 2),
            }
            for year, month, _start, _end in months
        ]
