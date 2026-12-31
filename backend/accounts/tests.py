from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework import status
from accounts.models import User
from payments.models import Payment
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

    def test_service_pay_creates_payment_and_advances(self):
        service = Service.objects.create(
            user=self.user, name='Netflix', amount=Decimal('16.99'), currency='USD',
            billing_cycle='monthly', next_payment_date=date.today() + timedelta(days=5),
            account=self.account,
        )
        res = self.client.post(reverse('service-pay', args=[service.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertIn(res.data['status'], ['completed', 'failed'])
        service.refresh_from_db()
        if res.data['status'] == 'completed':
            self.assertGreater(service.next_payment_date, date.today() + timedelta(days=5))

    def test_manual_payment_process_endpoint(self):
        payment = Payment.objects.create(
            user=self.user, account=self.account, amount=Decimal('10.00'),
            currency='USD', description='Manual', status='pending',
        )
        res = self.client.post(reverse('payment-process', args=[payment.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn(res.data['status'], ['completed', 'failed'])

    def test_service_can_be_created_without_account_and_pay_uses_currency_account(self):
        payload = {
            'name': 'Luz', 'amount': '25.00', 'currency': 'USD', 'billing_cycle': 'monthly',
            'next_payment_date': (date.today() + timedelta(days=5)).isoformat(),
        }
        created = self.client.post(reverse('service-list'), payload, format='json')
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.assertIsNone(created.data['account'])

        from unittest import mock
        with mock.patch('payments.services.simulate_outcome', return_value=True):
            res = self.client.post(reverse('service-pay', args=[created.data['id']]), format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(res.data['status'], 'completed')
        self.assertEqual(res.data['account'], self.account.id)
        from transactions.models import Transaction
        self.assertEqual(Transaction.objects.filter(service_link_id=created.data['id']).count(), 1)

    def test_service_pay_repeated_records_each_movement_and_advances_each_time(self):
        service = Service.objects.create(
            user=self.user, name='Internet', amount=Decimal('25.00'), currency='USD',
            billing_cycle='monthly', next_payment_date=date(2026, 12, 31),
        )
        from unittest import mock
        from transactions.models import Transaction
        with mock.patch('payments.services.simulate_outcome', return_value=True):
            first = self.client.post(reverse('service-pay', args=[service.id]), format='json')
            second = self.client.post(reverse('service-pay', args=[service.id]), format='json')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(second.status_code, 201, second.data)
        service.refresh_from_db()
        self.assertEqual(service.next_payment_date, date(2027, 2, 28))
        self.assertEqual(Transaction.objects.filter(service_link=service, user=self.user).count(), 2)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('-50.00'))

    def test_service_pay_without_account_in_currency_returns_clear_error(self):
        service = Service.objects.create(
            user=self.user, name='Servicio VES', amount=Decimal('100.00'), currency='VES',
            billing_cycle='monthly', next_payment_date=date.today() + timedelta(days=3),
        )
        res = self.client.post(reverse('service-pay', args=[service.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('cuenta', res.data['error'].lower())
        self.assertIn('VES', res.data['error'])

    def test_service_account_validation_currency_and_owner(self):
        other = User.objects.create_user(username='u9', email='u9@test.com', password='S3gura#123')
        foreign = other.accounts.create(name='Ajena', account_type='bank', currency='USD')
        base = {
            'name': 'Servicio', 'amount': '10.00', 'currency': 'VES', 'billing_cycle': 'monthly',
            'next_payment_date': date.today().isoformat(),
        }
        wrong_currency = self.client.post(reverse('service-list'), {**base, 'account': self.account.id}, format='json')
        self.assertEqual(wrong_currency.status_code, 400)
        self.assertIn('account', wrong_currency.data)

        foreign_account = self.client.post(
            reverse('service-list'), {**base, 'currency': 'USD', 'account': foreign.id}, format='json'
        )
        self.assertEqual(foreign_account.status_code, 400)
        self.assertIn('account', foreign_account.data)

    def test_payment_requires_account_matching_currency_and_owner(self):
        base = {'amount': '10.00', 'description': 'Manual'}
        no_account = self.client.post(reverse('payment-list'), base, format='json')
        self.assertEqual(no_account.status_code, 400)
        self.assertIn('account', no_account.data)

        mismatch = self.client.post(
            reverse('payment-list'),
            {**base, 'account': self.account.id, 'currency': 'VES'},
            format='json',
        )
        self.assertEqual(mismatch.status_code, 400)
        self.assertIn('currency', mismatch.data)

        ok = self.client.post(
            reverse('payment-list'),
            {**base, 'account': self.account.id},
            format='json',
        )
        self.assertEqual(ok.status_code, 201, ok.data)
        self.assertEqual(ok.data['currency'], 'USD')
        self.assertEqual(ok.data['account_name'], 'Banco')

        other = User.objects.create_user(username='u10', email='u10@test.com', password='S3gura#123')
        foreign = other.accounts.create(name='Ajena', account_type='bank', currency='USD')
        foreign_res = self.client.post(
            reverse('payment-list'),
            {**base, 'account': foreign.id, 'currency': 'USD'},
            format='json',
        )
        self.assertEqual(foreign_res.status_code, 400)
        self.assertIn('account', foreign_res.data)

    def test_me_sync_updates_placeholder_email_from_clerk(self):
        user = User.objects.create_user(
            username='clerk-abc', email='clerk-abc@clerk.payrole.local', password='S3gura#123'
        )
        user.clerk_id = 'user_clerk_abc'
        user.save(update_fields=['clerk_id'])
        client = self.client_class()
        client.force_authenticate(user=user)
        res = client.post('/api/accounts/users/me_sync/', {
            'email': 'real@test.com', 'first_name': 'Ana', 'last_name': 'Pérez',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['merged'])
        user.refresh_from_db()
        self.assertEqual(user.email, 'real@test.com')
        self.assertEqual(user.first_name, 'Ana')
        self.assertEqual(user.last_name, 'Pérez')

    def test_me_sync_merges_legacy_account_with_same_email(self):
        from transactions.models import Category, Transaction
        legacy = User.objects.create_user(
            username='legacy', email='legacy@test.com', password='S3gura#123'
        )
        legacy_account = legacy.accounts.create(name='Banco', account_type='bank', currency='USD', balance=10)
        cat_legacy = Category.objects.create(user=legacy, name='Comida', transaction_type='expense')
        cat_shared = Category.objects.create(user=legacy, name='Servicios', transaction_type='expense')

        placeholder = User.objects.create_user(
            username='clerk-xyz', email='clerk-xyz@clerk.payrole.local', password='S3gura#123'
        )
        placeholder.clerk_id = 'user_clerk_xyz'
        placeholder.save(update_fields=['clerk_id'])
        placeholder_account = placeholder.accounts.create(name='Otra', account_type='cash', currency='USD', balance=5)
        cat_placeholder = Category.objects.create(user=placeholder, name='Servicios', transaction_type='expense')

        Transaction.objects.create(
            user=legacy, account=legacy_account, category=cat_legacy, transaction_type='expense',
            amount=Decimal('12'), description='Vieja', date=timezone.now(), status='completed',
        )
        Transaction.objects.create(
            user=legacy, account=legacy_account, category=cat_shared, transaction_type='expense',
            amount=Decimal('8'), description='Compartida', date=timezone.now(), status='completed',
        )

        client = self.client_class()
        client.force_authenticate(user=placeholder)
        res = client.post('/api/accounts/users/me_sync/', {'email': 'legacy@test.com'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['merged'])
        self.assertEqual(res.data['user']['id'], placeholder.id)
        placeholder.refresh_from_db()
        self.assertEqual(placeholder.email, 'legacy@test.com')
        self.assertFalse(User.objects.filter(pk=legacy.pk).exists())
        self.assertTrue(placeholder.accounts.filter(pk=legacy_account.pk).exists())
        self.assertTrue(placeholder.accounts.filter(pk=placeholder_account.pk).exists())
        self.assertEqual(Transaction.objects.filter(user=placeholder).count(), 2)
        # Categoría duplicada: se reutiliza la del usuario activo
        self.assertEqual(Category.objects.filter(user=placeholder, name='Servicios', transaction_type='expense').count(), 1)
        self.assertEqual(
            Transaction.objects.get(description='Compartida').category_id, cat_placeholder.id,
        )
        self.assertTrue(Category.objects.filter(user=placeholder, name='Comida').exists())

        # Una segunda llamada ya no vuelve a fusionar
        res2 = client.post('/api/accounts/users/me_sync/', {'email': 'legacy@test.com'}, format='json')
        self.assertEqual(res2.status_code, 200)
        self.assertFalse(res2.data['merged'])


    def test_account_payment_fields_validation_and_unique_default(self):
        second = self.client.post(reverse('account-list'), {
            'name': 'Visa', 'account_type': 'card', 'currency': 'USD', 'balance': '0',
            'provider': 'Visa', 'last_four': '4242', 'expiry_date': '11/27', 'is_default': True,
        }, format='json')
        self.assertEqual(second.status_code, 201, second.data)
        self.assertTrue(second.data['is_default'])

        first = self.client.post(reverse('account-list'), {
            'name': 'Banco', 'account_type': 'bank', 'currency': 'USD', 'balance': '100',
            'is_default': True,
        }, format='json')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertFalse(self.client.get(
            reverse('account-detail', args=[second.data['id']]), format='json'
        ).data['is_default'])

        bad_last = self.client.post(reverse('account-list'), {
            'name': 'Otra', 'account_type': 'card', 'currency': 'USD', 'balance': '0', 'last_four': '12',
        }, format='json')
        self.assertEqual(bad_last.status_code, 400)
        bad_expiry = self.client.post(reverse('account-list'), {
            'name': 'Otra', 'account_type': 'card', 'currency': 'USD', 'balance': '0', 'expiry_date': '2027-11',
        }, format='json')
        self.assertEqual(bad_expiry.status_code, 400)


class DailyRateTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u3', email='u3@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)

    def test_upsert_creates_and_updates_today(self):
        from exchanges.models import DailyRate
        res = self.client.post(reverse('daily-rate-upsert'), {'usd_bs': '60.50', 'usdt_bs': '61.10'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        row = DailyRate.objects.get(date=date.today())
        self.assertEqual(row.date, date.today())
        self.assertEqual(float(row.usd_bs), 60.50)

        res = self.client.post(reverse('daily-rate-upsert'), {'usd_bs': '60.90'}, format='json')
        row.refresh_from_db()
        self.assertEqual(row.usd_bs, Decimal('60.90'))
        self.assertEqual(DailyRate.objects.filter(date=date.today()).count(), 1)

    def test_series_deltas(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(date=date.today() - timedelta(days=2), usd_bs='60.00', usdt_bs='60.50')
        DailyRate.objects.create(date=date.today() - timedelta(days=1), usd_bs='60.20', usdt_bs='60.80')
        res = self.client.get(reverse('daily-rate-series') + '?days=30', format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data), 2)
        self.assertEqual(float(res.data[0]['usd_bs']), 60.20)
        self.assertEqual(float(res.data[1]['usd_bs']), 60.00)

    def test_daily_rate_is_global_and_shared(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(date=date.today(), usd_bs='60.00')
        other = User.objects.create_user(username='u4', email='u4@test.com', password='S3gura#123')
        other_client = self.client_class()
        other_client.force_authenticate(user=other)
        res = other_client.get(reverse('daily-rate-list'), format='json')
        self.assertEqual(res.data['count'], 1)
        self.assertEqual(float(res.data['results'][0]['usd_bs']), 60.00)

        # Otro usuario actualiza la misma fila general; no crea una por usuario
        upd = other_client.post(reverse('daily-rate-upsert'), {'usd_bs': '61.50'}, format='json')
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(DailyRate.objects.filter(date=date.today()).count(), 1)
        self.assertEqual(float(DailyRate.objects.get(date=date.today()).usd_bs), 61.50)

    def test_listing_is_paginated(self):
        from exchanges.models import DailyRate
        for i in range(12):
            DailyRate.objects.create(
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
        self.assertEqual(DailyRate.objects.count(), 0)
        with mock.patch('exchanges.services.suggest_daily_rates', return_value={
            'usd_bs': '804.81', 'eur_bs': '932.81', 'usdt_bs': '973.00', 'sources': 'dolarapi + p2p',
        }):
            res = self.client.get(reverse('daily-rate-list'), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        row = DailyRate.objects.get(date=date.today())
        self.assertEqual(float(row.usd_bs), 804.81)
        self.assertEqual(row.notes, 'Captura automática')

    def test_auto_capture_does_not_overwrite_manual(self):
        from unittest import mock
        from exchanges.models import DailyRate
        DailyRate.objects.create(date=date.today(), usd_bs='999.99', sources='manual')
        with mock.patch('exchanges.services.suggest_daily_rates', return_value={
            'usd_bs': '804.81', 'eur_bs': None, 'usdt_bs': None, 'sources': 'dolarapi',
        }):
            res = self.client.get(reverse('daily-rate-list'), format='json')
        row = DailyRate.objects.get(date=date.today())
        self.assertEqual(float(row.usd_bs), 999.99)
        self.assertEqual(DailyRate.objects.filter(date=date.today()).count(), 1)


class CalendarAndEmailTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u5', email='u5@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)

    def test_calendar_returns_month_events(self):
        # Fechas dentro del mes local actual para que el test no dependa del día del año
        Service.objects.create(
            user=self.user, name='Netflix', amount=Decimal('16.99'), currency='USD',
            billing_cycle='monthly', next_payment_date=timezone.localdate(),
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
        from transactions.models import Category
        self.category = Category.objects.create(user=self.user, name='Prueba', transaction_type='expense')

    def tx(self, ttype, amount, state='completed'):
        from transactions.models import Category
        category = self.category
        if ttype == 'income':
            category, _ = Category.objects.get_or_create(
                user=self.user, name='Ingresos', transaction_type='income',
            )
        res = self.client.post(reverse('transaction-list'), {
            'transaction_type': ttype,
            'amount': str(amount),
            'description': 'Prueba',
            'date': timezone.now().isoformat(),
            'status': state,
            'account': self.account.id,
            'category': category.id,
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
            account=self.account,
        )
        from transactions.models import Transaction
        res = self.client.post(reverse('service-pay', args=[service.id]), format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        if res.data['status'] == 'completed':
            self.assertEqual(self.balance(), Decimal('1000') - Decimal('16.99'))
            self.assertEqual(Transaction.objects.filter(description='Pago - Netflix', status='completed').count(), 1)


    def test_edit_transaction_account_and_type_adjusts_both_balances(self):
        from transactions.models import Category
        from accounts.models import Account
        second = Account.objects.create(
            user=self.user, name='Banco 2', account_type='bank', currency='USD', balance=Decimal('500'),
        )
        income_cat = Category.objects.create(user=self.user, name='Ingresos', transaction_type='income')
        tid = self.tx('expense', '200')
        self.assertEqual(self.balance(), Decimal('800'))

        # Cambiar de cuenta: devuelve 200 a la primera y descuenta 200 de la segunda
        res = self.client.patch(reverse('transaction-detail', args=[tid]), {'account': second.id}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.balance(), Decimal('1000'))
        second.refresh_from_db()
        self.assertEqual(second.balance, Decimal('300'))

        # Cambiar de egreso a ingreso: suma 200 en la cuenta nueva
        res = self.client.patch(
            reverse('transaction-detail', args=[tid]),
            {'transaction_type': 'income', 'category': income_cat.id},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        second.refresh_from_db()
        self.assertEqual(second.balance, Decimal('700'))

        # Cambiar monto: ajusta solo la diferencia
        res = self.client.patch(reverse('transaction-detail', args=[tid]), {'amount': '50.00'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        second.refresh_from_db()
        self.assertEqual(second.balance, Decimal('550'))
        self.assertEqual(self.balance(), Decimal('1000'))

    def test_manual_payment_deducts_account_and_creates_expense(self):
        from unittest import mock
        from transactions.models import Transaction
        payment = Payment.objects.create(
            user=self.user, account=self.account, amount=Decimal('10.00'),
            currency='USD', description='Manual', status='pending',
        )
        with mock.patch('payments.services.simulate_outcome', return_value=True):
            res = self.client.post(reverse('payment-process', args=[payment.id]), format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['status'], 'completed')
        self.assertEqual(self.balance(), Decimal('990'))
        tx = Transaction.objects.get(user=self.user, description='Manual')
        self.assertEqual(tx.transaction_type, 'expense')
        self.assertEqual(tx.category.name, 'Pagos')


class ConversionTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='u7', email='u7@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)
        self.usd_acc = self.user.accounts.create(name='Binance', account_type='crypto', currency='USDT', balance=Decimal('500'))
        self.ves_acc = self.user.accounts.create(name='Mercantil', account_type='bank', currency='VES', balance=Decimal('6'))

    def test_total_uses_daily_p2p_rate(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(date=date.today(), usd_bs=Decimal('900.00'), usdt_bs=Decimal('975.00'), eur_bs=Decimal('1040.00'))
        res = self.client.get(reverse('dashboard-summary'), format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['total_balance'], round(500 + 6 / 975, 2))
        self.assertEqual(res.data['conversion']['base'], 'USD')

    def test_total_skips_unconvertible_currency(self):
        from exchanges.models import DailyRate
        DailyRate.objects.create(date=date.today(), usdt_bs=Decimal('975.00'))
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


class InputValidationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='inputval', email='inputval@test.com', password='S3gura#123'
        )
        self.client.force_authenticate(user=self.user)

    def test_account_name_required_and_currency_normalized(self):
        blank = self.client.post('/api/accounts/accounts/', {
            'name': '   ', 'account_type': 'bank', 'currency': 'USD', 'balance': '10',
        }, format='json')
        self.assertEqual(blank.status_code, 400)
        self.assertIn('name', blank.data)
        ok = self.client.post('/api/accounts/accounts/', {
            'name': '  Banco  ', 'account_type': 'bank', 'currency': 'usd', 'balance': '10',
        }, format='json')
        self.assertEqual(ok.status_code, 201, ok.data)
        self.assertEqual(ok.data['name'], 'Banco')
        self.assertEqual(ok.data['currency'], 'USD')

    def test_daily_rate_rejects_negative_invalid_or_empty_rates(self):
        negative = self.client.post(reverse('daily-rate-upsert'), {'usd_bs': '-1'}, format='json')
        self.assertEqual(negative.status_code, 400)
        invalid = self.client.post(reverse('daily-rate-upsert'), {'usd_bs': 'abc'}, format='json')
        self.assertEqual(invalid.status_code, 400)
        empty = self.client.post(reverse('daily-rate-upsert'), {}, format='json')
        self.assertEqual(empty.status_code, 400)

        from exchanges.models import DailyRate
        row = DailyRate.objects.create(date=date.today(), usd_bs=Decimal('60'))
        patch = self.client.patch(reverse('daily-rate-detail', args=[row.id]), {'usd_bs': '0'}, format='json')
        self.assertEqual(patch.status_code, 400)
        self.assertIn('usd_bs', patch.data)
