from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.db.models import Sum, Q
from django.utils import timezone
from datetime import date, timedelta
from collections import defaultdict
from decimal import Decimal

from accounts.models import Account
from transactions.models import Transaction
from services.models import Service
from reminders.models import Reminder
from payments.models import Payment
from exchanges.services import capture_today_if_missing, usd_equivalent


MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']


def _to_usd(user, amount, currency):
    converted = usd_equivalent(user, amount, currency)
    return float(converted) if converted is not None else 0.0


def _converted_aggregate(user, qs):
    """Aggregate por moneda y convierte cada bloque a USD equivalente."""
    total = 0.0
    for row in qs.values('account__currency').annotate(total=Sum('amount')):
        total += _to_usd(user, row['total'], row['account__currency'])
    return total


class CalendarEventsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        month_param = request.query_params.get('month')
        if month_param:
            year, month = (int(x) for x in month_param.split('-')[:2])
            start = date(year, month, 1)
            end = date(year + (month + 1 - 1) // 12, (month + 1 - 1) % 12 + 1, 1)
        else:
            start = timezone.localdate().replace(day=1)
            end = (start + timedelta(days=32)).replace(day=1)

        events = []

        for service in Service.objects.filter(
            user=user, status='active',
            next_payment_date__gte=start, next_payment_date__lt=end,
        ):
            events.append({
                'date': service.next_payment_date.isoformat(),
                'kind': 'service',
                'id': service.id,
                'label': service.name,
                'amount': float(service.amount),
                'currency': service.currency,
            })

        for payment in Payment.objects.filter(
            user=user, status__in=['pending', 'processing'],
        ).select_related('payment_method'):
            created = timezone.localtime(payment.created_at).date()
            if start <= created < end:
                events.append({
                    'date': created.isoformat(),
                    'kind': 'payment',
                    'id': payment.id,
                    'label': payment.description or f"Pago {payment.payment_method.name}",
                    'amount': float(payment.amount),
                    'currency': payment.currency,
                })

        for reminder in Reminder.objects.filter(user=user, status__in=['pending', 'sent']).select_related('service'):
            due = timezone.localtime(reminder.due_date).date()
            if start <= due < end:
                overdue = reminder.status == 'pending' and reminder.due_date <= timezone.now()
                events.append({
                    'date': due.isoformat(),
                    'kind': 'reminder',
                    'id': reminder.id,
                    'label': reminder.title,
                    'amount': float(reminder.service.amount) if reminder.service else None,
                    'currency': reminder.service.currency if reminder.service else None,
                    'overdue': overdue,
                    'status': reminder.status,
                })

        events.sort(key=lambda e: (e['date'], e['kind']))

        service_month_cost = sum(
            float(s.amount) for s in Service.objects.filter(
                user=user, status='active',
                next_payment_date__gte=start, next_payment_date__lt=end,
            )
        )

        return Response({
            'month': start.isoformat(),
            'events': events,
            'service_month_cost': service_month_cost,
            'month_name': f"{MONTH_NAMES[start.month - 1]} {start.year}",
        })


class DashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        now = timezone.now()
        capture_today_if_missing(user)

        accounts = Account.objects.filter(user=user)
        total_balance = sum(_to_usd(user, a.balance, a.currency) for a in accounts)
        balances_by_currency = defaultdict(lambda: {'balance': 0.0, 'count': 0, 'pending_in': 0.0, 'pending_out': 0.0})
        from transactions.services import pending_totals
        for a in accounts:
            balances_by_currency[a.currency]['balance'] += float(a.balance)
            balances_by_currency[a.currency]['count'] += 1
            pending = pending_totals(a)
            balances_by_currency[a.currency]['pending_in'] += float(pending['pending_in'])
            balances_by_currency[a.currency]['pending_out'] += float(pending['pending_out'])

        income = _converted_aggregate(user, Transaction.objects.filter(
            user=user, transaction_type='income', status='completed'))
        expense = _converted_aggregate(user, Transaction.objects.filter(
            user=user, transaction_type='expense', status='completed'))
        net_flow = income - expense
        monthly_flow = self._monthly_flow(user)

        upcoming_services = Service.objects.filter(
            user=user, status='active',
        ).exclude(next_payment_date__lt=now.date()).order_by('next_payment_date')[:30]

        pending_payments = Payment.objects.filter(
            user=user, status__in=['pending', 'processing']
        ).order_by('created_at')[:30]

        pending_reminders = Reminder.objects.filter(user=user, status='pending').order_by('due_date')[:30]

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
                'label': p.description or f"Pago {p.payment_method.name}",
                'amount': float(p.amount),
                'currency': p.currency,
                'date': p.created_at.date().isoformat(),
                'status': p.status,
            })
        for r in pending_reminders:
            upcoming.append({
                'kind': 'reminder',
                'id': r.id,
                'label': r.title,
                'amount': None,
                'currency': None,
                'date': r.due_date.date().isoformat(),
                'status': 'overdue' if r.due_date <= now else 'pending',
            })
        upcoming.sort(key=lambda x: x['date'])
        upcoming = upcoming[:8]

        recent_transactions = Transaction.objects.filter(user=user).order_by('-date')[:6]

        return Response({
            'total_balance': round(total_balance, 2),
            'total_income': round(float(income), 2),
            'total_expense': round(float(expense), 2),
            'net_flow': round(float(net_flow), 2),
            'accounts_count': accounts.count(),
            'upcoming_services': upcoming_services.count(),
            'pending_reminders': pending_reminders.count(),
            'balances_by_currency': dict(
                {k: {'balance': round(v['balance'], 4), 'count': v['count']} for k, v in balances_by_currency.items()}
            ),
            'monthly_flow': monthly_flow,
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
    def _monthly_flow(user):
        from datetime import datetime, time as dtime
        from django.utils import timezone as tz
        today = timezone.now().date()
        window = today.replace(day=1)
        months = []
        for i in range(5, -1, -1):
            year = window.year
            month_index = window.month - i
            start = date(year, month_index, 1) if month_index >= 1 else None
            if start is None:
                continue
            end = date(start.year + (start.month + 1 - 1) // 12, (start.month + 1 - 1) % 12 + 1, 1)
            start_dt = tz.make_aware(datetime.combine(start, dtime.min))
            end_dt = tz.make_aware(datetime.combine(end, dtime.min))
            qs = Transaction.objects.filter(
                user=user, status='completed', date__gte=start_dt, date__lt=end_dt
            )
            income = _converted_aggregate(user, qs.filter(transaction_type='income'))
            expense = _converted_aggregate(user, qs.filter(transaction_type='expense'))
            months.append({
                'month': MONTH_NAMES[start.month - 1],
                'income': round(income, 2),
                'expense': round(expense, 2),
            })
        return months
