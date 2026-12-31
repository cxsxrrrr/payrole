from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from exchanges.models import DailyRate
from payments.models import Payment
from reminders.models import Reminder
from services.models import Service
from transactions.models import PartialPayment, Transaction


class QueryEfficiencyTests(APITestCase):
    """Blinda contra N+1 y verifica agregados de los endpoints más pesados."""

    def setUp(self):
        self.user = User.objects.create_user(username='perf', email='perf@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)

        today = timezone.localdate()
        DailyRate.objects.create(
            user=self.user, date=today,
            usd_bs=Decimal('800'), eur_bs=Decimal('930'), usdt_bs=Decimal('970'),
        )

        self.accounts = [
            self.user.accounts.create(name=f'Cuenta {i}', account_type='bank', currency=currency, balance=Decimal('1000'))
            for i, currency in enumerate(['USD', 'USD', 'VES', 'USDT', 'EUR'])
        ]
        payment_account = self.accounts[0]

        # Fechas relativas al inicio del mes local actual y del anterior
        current = timezone.localtime(timezone.now()).replace(day=1, hour=12, minute=0, second=0, microsecond=0)
        prev_year, prev_month = current.year, current.month - 1
        if prev_month == 0:
            prev_year, prev_month = prev_year - 1, 12
        previous = current.replace(year=prev_year, month=prev_month)

        def tx(account, ttype, amount, when, status='completed', description='Mov'):
            return Transaction.objects.create(
                user=self.user, account=account, transaction_type=ttype,
                amount=Decimal(str(amount)), description=description,
                date=when, status=status,
            )

        # Mes actual: gasto 100 USD e ingreso 150 USD
        tx(self.accounts[0], 'expense', 100, current)
        tx(self.accounts[1], 'income', 150, current)
        # Mes anterior: gasto 40 USD e ingreso 9700 VES (= 10 USD con usdt_bs=970)
        tx(self.accounts[0], 'expense', 40, previous)
        tx(self.accounts[2], 'income', 9700, previous)
        # Movimientos extra para volumen (no alteran los dos últimos meses)
        for i in range(4):
            tx(self.accounts[i % len(self.accounts)], 'income' if i % 2 else 'expense', 10, previous - timedelta(days=40 * (i + 1)))

        # Pendientes con abonos parciales: 50 - 10 = 40 restantes
        for i, ttype in enumerate(['expense', 'income', 'expense']):
            pending = tx(self.accounts[i], ttype, 50, timezone.now(), status='pending', description=f'Pendiente {i}')
            PartialPayment.objects.create(user=self.user, transaction=pending, amount=Decimal('10'))

        Service.objects.create(
            user=self.user, name='Netflix', amount=Decimal('10'), currency='USD',
            billing_cycle='monthly', next_payment_date=today, account=payment_account,
            auto_pay=False,
        )
        Service.objects.create(
            user=self.user, name='Spotify', amount=Decimal('12'), currency='USD',
            billing_cycle='monthly', next_payment_date=today, account=payment_account,
            auto_pay=False,
        )
        Payment.objects.create(
            user=self.user, account=payment_account, amount=Decimal('20'),
            currency='USD', description='Pago pendiente', status='pending',
        )
        Reminder.objects.create(
            user=self.user, title='Recordatorio', due_date=timezone.now(), status='pending',
        )

    def test_dashboard_summary_values_and_query_count(self):
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        # 14 = consultas constantes del resumen + recurrentes + servicios automáticos
        self.assertLessEqual(len(queries), 14, [q['sql'] for q in queries])

        flow = res.data['monthly_flow']
        self.assertEqual(len(flow), 6)
        self.assertEqual(flow[-1]['income'], 150.0)
        self.assertEqual(flow[-1]['expense'], 100.0)
        self.assertEqual(flow[-2]['income'], 10.0)   # 9700 VES / 970 usdt_bs
        self.assertEqual(flow[-2]['expense'], 40.0)
        self.assertEqual(res.data['total_income'], 180.0)
        self.assertEqual(res.data['total_expense'], 150.01)  # incluye 10 VES / 970 = 0.0103
        self.assertEqual(res.data['expenses_by_category'], [
            {'id': None, 'name': 'Sin categoría', 'color': '', 'total': 150.01},
        ])
        self.assertGreaterEqual(len(res.data['expenses_category_months']), 2)
        current_key = timezone.localdate().strftime('%Y-%m')
        current_month = next(m for m in res.data['expenses_category_months'] if m['month'] == current_key)
        self.assertEqual(current_month['total'], 100.0)
        self.assertEqual(current_month['categories'][0]['total'], 100.0)

        expected_balance = round(
            1000 + 1000 + 1000 / 970 + 1000 + (1000 * 930 / 970), 2
        )
        self.assertEqual(res.data['total_balance'], expected_balance)
        self.assertEqual(res.data['accounts_count'], 5)
        usd = res.data['balances_by_currency']['USD']
        self.assertEqual((usd['pending_in'], usd['pending_out']), (40.0, 40.0))
        self.assertEqual(res.data['balances_by_currency']['VES']['pending_out'], 40.0)

    def test_dashboard_query_count_does_not_grow_with_data(self):
        extra = [
            self.user.accounts.create(name=f'Extra {i}', account_type='cash', currency='USD', balance=Decimal('10'))
            for i in range(10)
        ]
        Transaction.objects.bulk_create([
            Transaction(
                user=self.user, account=extra[i % len(extra)],
                transaction_type='expense', amount=Decimal('5'), description=f'Bulk {i}',
                date=timezone.now() - timedelta(days=i), status='completed',
            )
            for i in range(40)
        ])
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 14, [q['sql'] for q in queries])

    def test_accounts_list_query_count_and_pending_totals(self):
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('account-list'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['count'], 5)
        self.assertLessEqual(len(queries), 5, [q['sql'] for q in queries])
        by_name = {row['name']: row for row in res.data['results']}
        self.assertEqual(by_name['Cuenta 0']['pending_out'], 40.0)
        self.assertEqual(by_name['Cuenta 0']['pending_in'], 0.0)
        self.assertEqual(by_name['Cuenta 1']['pending_in'], 40.0)
        self.assertEqual(by_name['Cuenta 2']['pending_out'], 40.0)

    def test_calendar_query_count_is_constant(self):
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('calendar-events'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 5, [q['sql'] for q in queries])
        kinds = {event['kind'] for event in res.data['events']}
        self.assertTrue({'service', 'payment', 'reminder'}.issubset(kinds), kinds)
        self.assertEqual(res.data['service_month_cost'], 22.0)

    def test_calendar_with_many_events_stays_constant(self):
        today = timezone.localdate()
        Service.objects.bulk_create([
            Service(
                user=self.user, name=f'Servicio extra {i}', amount=Decimal('1'), currency='USD',
                billing_cycle='monthly', next_payment_date=today,
            )
            for i in range(40)
        ])
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('calendar-events'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 5, [q['sql'] for q in queries])
        self.assertGreaterEqual(len(res.data['events']), 42)

    def test_upcoming_only_includes_near_due_items(self):
        today = timezone.localdate()
        Service.objects.create(
            user=self.user, name='Servicio cercano', amount=Decimal('5'), currency='USD',
            billing_cycle='monthly', next_payment_date=today + timedelta(days=5),
        )
        Service.objects.create(
            user=self.user, name='Servicio lejano', amount=Decimal('25'), currency='USD',
            billing_cycle='monthly', next_payment_date=today + timedelta(days=61),
        )
        res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        labels = [item['label'] for item in res.data['upcoming']]
        self.assertIn('Servicio cercano', labels)
        self.assertNotIn('Servicio lejano', labels)
        self.assertTrue(all(item['date'] <= (today + timedelta(days=15)).isoformat() for item in res.data['upcoming']))
        # El calendario mensual sigue mostrando los eventos lejanos de su mes
        cal = self.client.get(reverse('calendar-events'), format='json')
        self.assertEqual(cal.status_code, 200)

    def test_process_due_reminders_is_bulk_and_idempotent(self):
        from reminders.services import process_due_reminders
        created = process_due_reminders()
        self.assertEqual(created, 2)
        self.assertEqual(Reminder.objects.filter(service__isnull=False).count(), 2)
        self.assertEqual(process_due_reminders(), 0)


class CategoryBreakdownTests(APITestCase):
    def setUp(self):
        from accounts.models import Account
        from transactions.models import Category, Transaction
        self.user = User.objects.create_user(username='cat', email='cat@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        today = timezone.localdate()
        DailyRate.objects.create(
            user=self.user, date=today,
            usd_bs=Decimal('800'), eur_bs=Decimal('930'), usdt_bs=Decimal('970'),
        )
        usd = Account.objects.create(user=self.user, name='USD', account_type='bank', currency='USD')
        ves = Account.objects.create(user=self.user, name='VES', account_type='bank', currency='VES')
        self.comida = Category.objects.create(user=self.user, name='Comida', transaction_type='expense', color='#1efc70')
        self.servicios = Category.objects.create(user=self.user, name='Servicios', transaction_type='expense', color='#92fcf8')
        now = timezone.now()
        prev = now - timedelta(days=40)
        Transaction.objects.create(
            user=self.user, account=usd, category=self.comida, transaction_type='expense',
            amount=Decimal('100'), description='Cena', date=now, status='completed',
        )
        Transaction.objects.create(
            user=self.user, account=ves, category=self.comida, transaction_type='expense',
            amount=Decimal('970'), description='Merienda', date=now, status='completed',
        )
        Transaction.objects.create(
            user=self.user, account=ves, category=self.servicios, transaction_type='expense',
            amount=Decimal('9700'), description='Luz', date=now, status='completed',
        )
        # No cuentan: ingreso, pendiente, mes anterior, otra categoría de ingreso
        Transaction.objects.create(
            user=self.user, account=usd, category=self.comida, transaction_type='income',
            amount=Decimal('500'), description='Ingreso', date=now, status='completed',
        )
        Transaction.objects.create(
            user=self.user, account=usd, category=self.servicios, transaction_type='expense',
            amount=Decimal('50'), description='Pendiente', date=now, status='pending',
        )
        Transaction.objects.create(
            user=self.user, account=usd, category=self.servicios, transaction_type='expense',
            amount=Decimal('200'), description='Viejo', date=prev, status='completed',
        )

    def test_expenses_by_category_all_time_and_by_month_converted_to_usd(self):
        res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        items = res.data['expenses_by_category']
        self.assertEqual([i['name'] for i in items], ['Servicios', 'Comida'])
        self.assertEqual(items[0]['total'], 210.0)  # 9700 VES + 200 USD (mes anterior)
        self.assertEqual(items[0]['color'], '#92fcf8')
        self.assertEqual(items[1]['total'], 101.0)  # 100 USD + 970 VES
        self.assertEqual(items[1]['color'], '#1efc70')

        months = res.data['expenses_category_months']
        self.assertEqual(len(months), 2)
        current_key = timezone.localdate().strftime('%Y-%m')
        self.assertEqual(months[0]['month'], current_key)
        self.assertEqual(months[0]['total'], 111.0)
        self.assertEqual([c['name'] for c in months[0]['categories']], ['Comida', 'Servicios'])
        self.assertEqual(months[0]['categories'][0]['total'], 101.0)
        self.assertEqual(months[0]['categories'][1]['total'], 10.0)
        self.assertEqual(months[1]['total'], 200.0)
        self.assertEqual(months[1]['categories'][0]['name'], 'Servicios')


class PaginationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='pager', email='pager@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        self.account = self.user.accounts.create(name='Banco', account_type='bank', currency='USD', balance=0)

    def test_transactions_pagination_is_stable_with_tied_dates(self):
        same_date = timezone.now()
        Transaction.objects.bulk_create([
            Transaction(
                user=self.user, account=self.account, transaction_type='expense',
                amount=Decimal('1'), description=f'Tx {i}', date=same_date, status='completed',
            )
            for i in range(25)
        ])
        seen = []
        for page in (1, 2, 3):
            res = self.client.get(reverse('transaction-list'), {'page': page}, format='json')
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.data['count'], 25)
            seen.extend(row['id'] for row in res.data['results'])
        self.assertEqual(len(seen), 25)
        self.assertEqual(len(set(seen)), 25)

    def test_page_size_param_allows_full_catalogs(self):
        for i in range(15):
            self.user.accounts.create(name=f'Cuenta {i}', account_type='cash', currency='USD', balance=0)
        res = self.client.get(reverse('account-list'), {'page_size': 100}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['count'], 16)
        self.assertEqual(len(res.data['results']), 16)
        # El máximo permitido es 100 (no explota con valores absurdos)
        res = self.client.get(reverse('account-list'), {'page_size': 5000}, format='json')
        self.assertEqual(len(res.data['results']), 16)

    def test_dashboard_exposes_generated_at(self):
        res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertIn('generated_at', res.data)
