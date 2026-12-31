from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework import status
from accounts.models import User
from payments.models import PaymentMethod, Payment
from services.models import Service
from exchanges.models import CurrencyPair
from exchanges.services import build_board, resolve_rate
from datetime import date, timedelta
from decimal import Decimal


class AuthTests(APITestCase):
    def test_register_login_flow(self):
        res = self.client.post(reverse('register'), {
            'email': 'nuevo@test.com', 'username': 'nuevo',
            'password': 'S3gura#123', 'confirm_password': 'S3gura#123',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertIn('token', res.data)

        res = self.client.post(reverse('login'), {'email': 'nuevo@test.com', 'password': 'S3gura#123'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn('token', res.data)

    def test_register_mismatch_password(self):
        res = self.client.post(reverse('register'), {
            'email': 'nuevo2@test.com', 'username': 'nuevo2',
            'password': 'S3gura#123', 'confirm_password': 'otra',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_requires_auth(self):
        res = self.client.post(reverse('login'), {'email': 'x@x.com', 'password': 'nope'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)


class PaymentFlowTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u1', email='u1@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        self.account = self.user.accounts.create(name='Banco', account_type='bank', currency='USD')
        self.method = PaymentMethod.objects.create(user=self.user, method_type='card', name='Visa', is_default=True)

    def test_service_pay_creates_payment_and_advances(self):
        service = Service.objects.create(
            user=self.user, name='Netflix', amount=Decimal('16.99'), currency='USD',
            billing_cycle='monthly', next_payment_date=date.today() + timedelta(days=5),
            payment_method=self.method,
        )
        res = self.client.post(reverse('service-pay', args=[service.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertIn(res.data['status'], ['completed', 'failed'])
        service.refresh_from_db()
        if res.data['status'] == 'completed':
            self.assertGreater(service.next_payment_date, date.today() + timedelta(days=5))

    def test_manual_payment_process_endpoint(self):
        payment = Payment.objects.create(
            user=self.user, payment_method=self.method, amount=Decimal('10.00'),
            currency='USD', description='Manual', status='pending',
        )
        res = self.client.post(reverse('payment-process', args=[payment.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn(res.data['status'], ['completed', 'failed'])


class DailyRateTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u3', email='u3@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)

    def test_upsert_creates_and_updates_today(self):
        from exchanges.models import DailyRate
        res = self.client.post(reverse('daily-rate-upsert'), {'usd_bs': '60.50', 'usdt_bs': '61.10'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        row = DailyRate.objects.get(user=self.user)
        self.assertEqual(row.date, date.today())
        self.assertEqual(float(row.usd_bs), 60.50)

        res = self.client.post(reverse('daily-rate-upsert'), {'usd_bs': '60.90'}, format='json')
        row.refresh_from_db()
        self.assertEqual(row.usd_bs, Decimal('60.90'))
        self.assertEqual(DailyRate.objects.filter(user=self.user, date=date.today()).count(), 1)

    def test_series_deltas(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(user=self.user, date=date.today() - timedelta(days=2), usd_bs='60.00', usdt_bs='60.50')
        DailyRate.objects.create(user=self.user, date=date.today() - timedelta(days=1), usd_bs='60.20', usdt_bs='60.80')
        res = self.client.get(reverse('daily-rate-series') + '?days=30', format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data), 2)
        self.assertEqual(float(res.data[0]['usd_bs']), 60.20)
        self.assertEqual(float(res.data[1]['usd_bs']), 60.00)

    def test_daily_rate_is_per_user(self):
        from exchanges.models import DailyRate
        other = User.objects.create_user(username='u4', email='u4@test.com', password='S3gura#123')
        DailyRate.objects.create(user=other, date=date.today(), usd_bs='99.99')
        DailyRate.objects.create(user=self.user, date=date.today(), usd_bs='60.00')
        res = self.client.get(reverse('daily-rate-list'), format='json')
        self.assertEqual(res.data['count'], 1)
        self.assertEqual(float(res.data['results'][0]['usd_bs']), 60.00)

    def test_listing_is_paginated(self):
        from exchanges.models import DailyRate
        for i in range(12):
            DailyRate.objects.create(
                user=self.user,
                date=date.today() - timedelta(days=i),
                usd_bs='60.00',
                usdt_bs='60.50',
            )
        res = self.client.get(reverse('daily-rate-list'), format='json')
        self.assertEqual(len(res.data['results']), 10)
        self.assertEqual(res.data['count'], 12)
        res2 = self.client.get(reverse('daily-rate-list') + '?page=2', format='json')
        self.assertEqual(len(res2.data['results']), 2)

    def test_upsert_allows_blank_values(self):
        res = self.client.post(reverse('daily-rate-upsert'), {'eur_bs': '66.20'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIsNone(res.data['usd_bs'])

    def test_suggest_rounds_to_two_decimals(self):
        from unittest import mock
        from exchanges.services import suggest_daily_rates
        from decimal import Decimal as D
        with mock.patch('exchanges.services.fetch_dolarapi_rate', side_effect=[D('804.8109'), D('932.80802553')]), \
             mock.patch('exchanges.services.fetch_binance_p2p_usdt_ves', return_value=D('973.0054')):
            res = suggest_daily_rates(self.user)
        self.assertEqual(res['usd_bs'], '804.81')
        self.assertEqual(res['eur_bs'], '932.81')
        self.assertEqual(res['usdt_bs'], '973.01')

    def test_auto_capture_happens_on_list(self):
        from unittest import mock
        from exchanges.models import DailyRate
        self.assertEqual(DailyRate.objects.filter(user=self.user).count(), 0)
        with mock.patch('exchanges.services.suggest_daily_rates', return_value={
            'usd_bs': '804.81', 'eur_bs': '932.81', 'usdt_bs': '973.00', 'sources': 'dolarapi + p2p',
        }):
            res = self.client.get(reverse('daily-rate-list'), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        row = DailyRate.objects.get(user=self.user, date=date.today())
        self.assertEqual(float(row.usd_bs), 804.81)
        self.assertEqual(row.notes, 'Captura automática')

    def test_auto_capture_does_not_overwrite_manual(self):
        from unittest import mock
        from exchanges.models import DailyRate
        DailyRate.objects.create(user=self.user, date=date.today(), usd_bs='999.99', sources='manual')
        with mock.patch('exchanges.services.suggest_daily_rates', return_value={
            'usd_bs': '804.81', 'eur_bs': None, 'usdt_bs': None, 'sources': 'dolarapi',
        }):
            res = self.client.get(reverse('daily-rate-list'), format='json')
        row = DailyRate.objects.get(user=self.user, date=date.today())
        self.assertEqual(float(row.usd_bs), 999.99)
        self.assertEqual(DailyRate.objects.filter(user=self.user, date=date.today()).count(), 1)


class CalendarAndEmailTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u5', email='u5@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        self.method = PaymentMethod.objects.create(user=self.user, method_type='card', name='Visa', is_default=True)

    def test_calendar_returns_month_events(self):
        # Fechas dentro del mes local actual para que el test no dependa del día del año
        Service.objects.create(
            user=self.user, name='Netflix', amount=Decimal('16.99'), currency='USD',
            billing_cycle='monthly', next_payment_date=timezone.localdate(),
            payment_method=self.method,
        )
        from reminders.models import Reminder
        Reminder.objects.create(
            user=self.user,
            title='Pago Netflix',
            due_date=timezone.now(),
            status='pending',
        )
        res = self.client.get(reverse('calendar-events'), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        kinds = {e['kind'] for e in res.data['events']}
        self.assertIn('service', kinds)
        self.assertIn('reminder', kinds)
        self.assertEqual(float(res.data['service_month_cost']), 16.99)

    def test_send_email_marked_sent_on_success(self):
        from unittest import mock
        from reminders.models import Reminder
        reminder = Reminder.objects.create(
            user=self.user, title='Pago Netflix',
            due_date=timezone.now() + timedelta(hours=1), status='pending',
        )
        with mock.patch('reminders.services.requests.post') as post_mock, \
             mock.patch('reminders.services.settings.RESEND_API_KEY', 're_key'):
            post_mock.return_value.status_code = 200
            res = self.client.post(reverse('reminder-send-email', args=[reminder.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        reminder.refresh_from_db()
        self.assertEqual(reminder.status, 'sent')

    def test_send_email_not_configured(self):
        from unittest import mock
        from reminders.models import Reminder
        reminder = Reminder.objects.create(
            user=self.user, title='Pago Netflix',
            due_date=timezone.now() + timedelta(hours=1), status='pending',
        )
        with mock.patch('reminders.services.requests.post') as post_mock, \
             mock.patch('reminders.services.settings.RESEND_API_KEY', ''):
            res = self.client.post(reverse('reminder-send-email', args=[reminder.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        reminder.refresh_from_db()
        self.assertEqual(reminder.status, 'pending')
        post_mock.assert_not_called()


class LedgerBalanceTests(APITestCase):
    """El saldo de la cuenta refleja cada movimiento al instante."""

    def setUp(self):
        self.user = User.objects.create_user(username='u6', email='u6@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        self.account = self.user.accounts.create(name='Banco', account_type='bank', currency='USD', balance=Decimal('1000'))
        self.method = PaymentMethod.objects.create(user=self.user, method_type='card', name='Visa', is_default=True)

    def tx(self, ttype, amount, state='completed'):
        res = self.client.post(reverse('transaction-list'), {
            'transaction_type': ttype,
            'amount': str(amount),
            'description': 'Prueba',
            'date': timezone.now().isoformat(),
            'status': state,
            'account': self.account.id,
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        return res.data['id']

    def balance(self):
        self.account.refresh_from_db()
        return self.account.balance

    def test_income_and_expense_reflect_instantly(self):
        self.tx('income', '500')
        self.assertEqual(self.balance(), Decimal('1500'))
        self.tx('expense', '200')
        self.assertEqual(self.balance(), Decimal('1300'))

    def test_pending_income_does_not_move_until_paid(self):
        tid = self.tx('income', '1000', state='pending')
        self.assertEqual(self.balance(), Decimal('1000'))

        res = self.client.post(reverse('transaction-partial-payments', args=[tid]), {'amount': '400'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(float(res.data['transaction']['remaining']), 600.0)
        self.assertEqual(self.balance(), Decimal('1400'))

        res = self.client.post(reverse('transaction-partial-payments', args=[tid]), {'amount': '600'}, format='json')
        self.assertEqual(res.data['transaction']['status'], 'completed')
        self.assertEqual(self.balance(), Decimal('2000'))

    def test_partial_rejects_overpay(self):
        tid = self.tx('expense', '300', state='pending')
        self.assertEqual(self.balance(), Decimal('1000'))
        res = self.client.post(reverse('transaction-partial-payments', args=[tid]), {'amount': '301'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self.balance(), Decimal('1000'))
        res = self.client.post(reverse('transaction-partial-payments', args=[tid]), {'amount': '120'}, format='json')
        self.assertEqual(self.balance(), Decimal('880'))
        self.assertEqual(float(res.data['transaction']['remaining']), 180.0)
        res = self.client.post(reverse('transaction-partial-payments', args=[tid]), {'amount': '180'}, format='json')
        self.assertEqual(self.balance(), Decimal('700'))
        self.assertEqual(res.data['transaction']['status'], 'completed')

    def test_cancel_reverses(self):
        tid = self.tx('income', '500')
        self.assertEqual(self.balance(), Decimal('1500'))
        res = self.client.patch(reverse('transaction-detail', args=[tid]), {'status': 'cancelled'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(self.balance(), Decimal('1000'))

    def test_service_pay_reflects_in_account(self):
        service = Service.objects.create(
            user=self.user, name='Netflix', amount=Decimal('16.99'), currency='USD',
            billing_cycle='monthly', next_payment_date=date.today() + timedelta(days=5),
            payment_method=self.method,
        )
        from transactions.models import Transaction
        res = self.client.post(reverse('service-pay', args=[service.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        if res.data['status'] == 'completed':
            self.assertEqual(self.balance(), Decimal('1000') - Decimal('16.99'))
            self.assertEqual(Transaction.objects.filter(description='Pago - Netflix', status='completed').count(), 1)


class ConversionTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u7', email='u7@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        self.usd_acc = self.user.accounts.create(name='Binance', account_type='crypto', currency='USDT', balance=Decimal('500'))
        self.ves_acc = self.user.accounts.create(name='Mercantil', account_type='bank', currency='VES', balance=Decimal('6'))

    def test_total_uses_daily_p2p_rate(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(user=self.user, date=date.today(), usd_bs=Decimal('900.00'), usdt_bs=Decimal('975.00'), eur_bs=Decimal('1040.00'))
        res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['total_balance'], round(500 + 6 / 975, 2))
        self.assertEqual(res.data['conversion']['base'], 'USD')

    def test_total_skips_unconvertible_currency(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(user=self.user, date=date.today(), usdt_bs=Decimal('975.00'))
        self.user.accounts.create(name='XAU', account_type='other', currency='XAU', balance=Decimal('2'))
        res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['total_balance'], round(500 + 6 / 975, 2))


class ExchangeTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u2', email='u2@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)

    def test_board_has_demo_fallback(self):
        CurrencyPair.objects.create(base_currency='BTC', quote_currency='USDT', source='live', auto_refresh=False)
        board = build_board()
        self.assertEqual(len(board), 1)
        self.assertEqual(board[0]['source'], 'demo')

    def test_resolve_endpoint(self):
        pair = CurrencyPair.objects.create(base_currency='BTC', quote_currency='USDT', source='live', auto_refresh=False)
        from exchanges.models import ExchangeRate
        ExchangeRate.objects.create(pair=pair, rate=Decimal('64000.00'), source='manual')
        res = self.client.post(reverse('exchange-rate-resolve'), {'pair': 'BTC/USDT', 'amount': '0.5'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(res.data['total']), Decimal('32000.00'))

    def test_resolve_rate_demo(self):
        total = resolve_rate('BTC/USDT', Decimal('2'))
        self.assertEqual(total, Decimal('128000.00'))
