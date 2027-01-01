from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import Account, User
from exchanges.models import DailyRate
from payments.models import Payment
from transactions.models import Transaction
from .billing import compute_service_charge, process_due_services, resolve_service_account
from .models import Service


class ServiceAutoPayTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='svcuser', email='svc@test.com', password='S3gura#123'
        )
        self.today = timezone.localdate()
        self.usd_account = Account.objects.create(
            user=self.user, name='Banco USD', account_type='bank', currency='USD',
            balance=Decimal('1000'), is_default=True,
        )
        self.ves_account = Account.objects.create(
            user=self.user, name='Banco VES', account_type='bank', currency='VES',
            balance=Decimal('50000'),
        )
        DailyRate.objects.create(
            date=self.today,
            usd_bs=Decimal('800'), eur_bs=Decimal('930'), usdt_bs=Decimal('970'),
        )
        self.client.force_authenticate(user=self.user)

    def _service(self, **overrides):
        defaults = {
            'user': self.user,
            'name': 'Netflix',
            'amount': Decimal('10.00'),
            'currency': 'USD',
            'billing_cycle': 'monthly',
            'next_payment_date': self.today,
            'account': self.usd_account,
            'auto_pay': True,
            'rate_source': 'bcv_usd',
        }
        defaults.update(overrides)
        return Service.objects.create(**defaults)

    def test_auto_pay_same_currency_deducts_balance_and_advances_month(self):
        service = self._service()
        charged = process_due_services(user=self.user)
        self.assertEqual(charged, 1)
        self.usd_account.refresh_from_db()
        self.assertEqual(self.usd_account.balance, Decimal('990'))
        payment = Payment.objects.get(user=self.user)
        self.assertEqual(payment.status, 'completed')
        self.assertEqual(payment.amount, Decimal('10'))
        self.assertEqual(payment.currency, 'USD')
        tx = Transaction.objects.get(user=self.user, service_link=service)
        self.assertEqual(tx.transaction_type, 'expense')
        self.assertEqual(tx.amount, Decimal('10'))
        self.assertEqual(tx.category.name, 'Servicios')
        service.refresh_from_db()
        self.assertEqual(service.next_payment_date, self._next_month(self.today))

        # No duplica si se vuelve a ejecutar
        self.assertEqual(process_due_services(user=self.user), 0)
        self.assertEqual(Payment.objects.filter(user=self.user).count(), 1)

    @staticmethod
    def _next_month(value):
        year = value.year + (value.month // 12)
        month = value.month % 12 + 1
        import calendar
        day = min(value.day, calendar.monthrange(year, month)[1])
        return date(year, month, day)

    def test_auto_pay_in_bolivares_uses_selected_rate(self):
        services = [
            self._service(name='BCV Dólar', rate_source='bcv_usd'),
            self._service(name='BCV Euro', rate_source='bcv_eur'),
            self._service(name='Binance', rate_source='binance'),
        ]
        self.assertEqual(all(s.account_id == self.usd_account.id for s in services), True)
        for svc in services:
            svc.account = self.ves_account
            svc.pay_in_bolivares = True
            svc.save(update_fields=['account', 'pay_in_bolivares'])

        charged = process_due_services(user=self.user)
        self.assertEqual(charged, 3)
        self.ves_account.refresh_from_db()
        # 10*800 + 10*930 + 10*970 = 27000; quedan 23000
        self.assertEqual(self.ves_account.balance, Decimal('23000'))
        self.usd_account.refresh_from_db()
        self.assertEqual(self.usd_account.balance, Decimal('1000'))

        payments = {p.service.name: p for p in Payment.objects.filter(user=self.user).select_related('service')}
        self.assertEqual((payments['BCV Dólar'].amount, payments['BCV Dólar'].currency), (Decimal('8000.00'), 'VES'))
        self.assertEqual((payments['BCV Euro'].amount, payments['BCV Euro'].currency), (Decimal('9300.00'), 'VES'))
        self.assertEqual((payments['Binance'].amount, payments['Binance'].currency), (Decimal('9700.00'), 'VES'))
        self.assertIn('BCV Dólar', payments['BCV Dólar'].description)
        self.assertEqual(Transaction.objects.filter(user=self.user, transaction_type='expense').count(), 3)

    def test_selecting_rate_changes_charge_without_changing_service_price(self):
        svc = self._service(
            account=self.ves_account, pay_in_bolivares=True,
            rate_source='binance', next_payment_date=self.today + timedelta(days=5),
        )
        rates = {'usd_bs': Decimal('800'), 'eur_bs': Decimal('930'), 'usdt_bs': Decimal('970')}
        self.assertEqual(resolve_service_account(svc), self.ves_account)
        self.assertEqual(compute_service_charge(svc, self.ves_account, rates)['amount'], Decimal('9700.00'))
        svc.rate_source = 'bcv_eur'
        self.assertEqual(compute_service_charge(svc, self.ves_account, rates)['amount'], Decimal('9300.00'))
        svc.currency = 'VES'
        svc.account = self.ves_account
        svc.rate_source = 'binance'
        # Un servicio en VES no convierte: cobra su monto tal cual
        self.assertEqual(compute_service_charge(svc, self.ves_account, rates)['amount'], Decimal('10.00'))

    def test_auto_pay_disabled_or_paused_is_skipped_but_manual_pay_works(self):
        manual = self._service(name='Manual', auto_pay=False, next_payment_date=self.today - timedelta(days=1))
        paused = self._service(name='Pausado', status='paused', next_payment_date=self.today - timedelta(days=1))
        self.assertEqual(process_due_services(user=self.user), 0)
        self.assertEqual(Payment.objects.filter(user=self.user).count(), 0)
        manual.refresh_from_db()
        self.assertEqual(manual.next_payment_date, self.today - timedelta(days=1))

        with mock.patch('payments.services.simulate_outcome', return_value=True):
            res = self.client.post(reverse('service-pay', args=[manual.id]), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['status'], 'completed')
        manual.refresh_from_db()
        self.assertGreater(manual.next_payment_date, self.today)

    def test_service_without_compatible_account_is_skipped(self):
        other_user = User.objects.create_user(username='sincta', email='sincta@test.com', password='S3gura#123')
        Account.objects.create(
            user=other_user, name='Solo EUR', account_type='bank', currency='EUR', balance=Decimal('100'),
        )
        svc = Service.objects.create(
            user=other_user, name='Raro', amount=Decimal('10'), currency='USD',
            billing_cycle='monthly', next_payment_date=self.today, auto_pay=True,
        )
        self.assertEqual(process_due_services(user=other_user), 0)
        svc.refresh_from_db()
        self.assertEqual(svc.next_payment_date, self.today)

    def test_service_list_processes_due_services_automatically(self):
        self._service()
        res = self.client.get(reverse('service-list'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['count'], 1)
        self.usd_account.refresh_from_db()
        self.assertEqual(self.usd_account.balance, Decimal('990'))
        self.assertEqual(Payment.objects.filter(user=self.user, status='completed').count(), 1)
        service = res.data['results'][0]
        self.assertGreater(service['next_payment_date'], self.today.isoformat())
        self.assertEqual(service['account_currency'], 'USD')
        self.assertEqual(service['rate_source_display'], 'BCV Dólar')

    def test_pay_in_bolivares_allows_usd_and_usdt_accounts(self):
        usdt_account = Account.objects.create(
            user=self.user, name='Binance USDT', account_type='crypto',
            currency='USDT', balance=Decimal('100'),
        )
        rates = {'usd_bs': Decimal('800'), 'eur_bs': Decimal('930'), 'usdt_bs': Decimal('970')}

        # Servicio USD pagado desde una cuenta USD: mantiene el monto en USD y
        # registra el equivalente en Bs con la tasa elegida.
        svc_usd = self._service(
            name='USD directo', account=self.usd_account, pay_in_bolivares=True,
            rate_source='bcv_usd', next_payment_date=self.today + timedelta(days=5),
        )
        charge = compute_service_charge(svc_usd, self.usd_account, rates)
        self.assertEqual(charge['amount'], Decimal('10'))
        self.assertEqual(charge['currency'], 'USD')
        self.assertEqual(charge['rate'], Decimal('800'))
        self.assertEqual(charge['bs_amount'], Decimal('8000.00'))

        # Servicio USD pagado desde una cuenta USDT con tasa Binance: 10 * 970 / 970 = 10 USDT.
        svc_usdt = self._service(
            name='Binance USDT', account=usdt_account, pay_in_bolivares=True,
            rate_source='binance', next_payment_date=self.today + timedelta(days=5),
        )
        self.assertEqual(resolve_service_account(svc_usdt), usdt_account)
        charge = compute_service_charge(svc_usdt, usdt_account, rates)
        self.assertEqual(charge['amount'], Decimal('10'))
        self.assertEqual(charge['currency'], 'USDT')
        self.assertEqual(charge['bs_amount'], Decimal('9700.00'))

        # Si usa tasa BCV Dólar desde USDT, convierte los Bs a USDT con la tasa P2P:
        # 10 * 800 = 8000 Bs; 8000 / 970 = 8.25 USDT.
        svc_cross = self._service(
            name='USDT BCV', account=usdt_account, pay_in_bolivares=True,
            rate_source='bcv_usd', next_payment_date=self.today + timedelta(days=5),
        )
        charge = compute_service_charge(svc_cross, usdt_account, rates)
        self.assertEqual(charge['amount'], Decimal('8.25'))
        self.assertEqual(charge['currency'], 'USDT')

        # Sin cuenta asignada usa la predeterminada si es compatible (USD/USDT/VES).
        svc_default = self._service(
            name='Default', account=None, pay_in_bolivares=True, rate_source='binance',
            next_payment_date=self.today + timedelta(days=5),
        )
        self.assertEqual(resolve_service_account(svc_default), self.usd_account)

    def test_auto_pay_in_bolivares_from_usdt_account_deducts_usdt(self):
        usdt_account = Account.objects.create(
            user=self.user, name='Binance USDT', account_type='crypto',
            currency='USDT', balance=Decimal('100'),
        )
        svc = self._service(
            name='Auto USDT', account=usdt_account, pay_in_bolivares=True,
            rate_source='binance', next_payment_date=self.today,
        )
        charged = process_due_services(user=self.user)
        self.assertEqual(charged, 1)
        usdt_account.refresh_from_db()
        self.assertEqual(usdt_account.balance, Decimal('90'))
        payment = Payment.objects.get(service=svc)
        self.assertEqual((payment.amount, payment.currency), (Decimal('10.00'), 'USDT'))
        self.assertIn('Binance', payment.description)
        tx = Transaction.objects.get(service_link=svc)
        self.assertEqual((tx.amount, tx.account_id), (Decimal('10'), usdt_account.id))

    def test_serializer_accepts_usd_and_usdt_accounts_when_paying_in_bolivares(self):
        usdt_account = Account.objects.create(
            user=self.user, name='Binance USDT', account_type='crypto',
            currency='USDT', balance=Decimal('100'),
        )
        base = {
            'name': 'Servicio Bs', 'amount': '10.00', 'currency': 'USD',
            'billing_cycle': 'monthly', 'next_payment_date': self.today.isoformat(),
            'rate_source': 'binance', 'auto_pay': True, 'pay_in_bolivares': True,
        }
        usd_ok = self.client.post(
            reverse('service-list'), {**base, 'account': self.usd_account.id}, format='json',
        )
        self.assertEqual(usd_ok.status_code, 201, usd_ok.data)
        usdt_ok = self.client.post(
            reverse('service-list'), {**base, 'account': usdt_account.id}, format='json',
        )
        self.assertEqual(usdt_ok.status_code, 201, usdt_ok.data)
        self.assertEqual(usdt_ok.data['account_currency'], 'USDT')

    def test_manual_pay_from_bolivar_account_converts_at_selected_rate(self):
        svc = self._service(
            account=self.ves_account, pay_in_bolivares=True, rate_source='binance',
            next_payment_date=self.today + timedelta(days=3),
        )
        with mock.patch('payments.services.simulate_outcome', return_value=True):
            res = self.client.post(reverse('service-pay', args=[svc.id]), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['status'], 'completed')
        self.assertEqual(Decimal(res.data['amount']), Decimal('9700.00'))
        self.assertEqual(res.data['currency'], 'VES')
        self.ves_account.refresh_from_db()
        self.assertEqual(self.ves_account.balance, Decimal('40300'))
        svc.refresh_from_db()
        self.assertEqual(svc.next_payment_date, self._next_month(self.today + timedelta(days=3)))

    def test_monthly_yearly_clamping_and_one_time_cancel(self):
        import calendar
        from payments.services import advance_cycle_date
        jan31 = self._service(name='Fin mes', next_payment_date=date(2027, 1, 31), auto_pay=False)
        advance_cycle_date(jan31)
        jan31.refresh_from_db()
        self.assertEqual(jan31.next_payment_date, date(2027, 2, 28))

        leap = self._service(
            name='Anual', billing_cycle='yearly',
            next_payment_date=date(2028, 2, 29), auto_pay=False,
        )
        advance_cycle_date(leap)
        leap.refresh_from_db()
        self.assertEqual(leap.next_payment_date, date(2029, 2, 28))

        once = self._service(name='Una vez', billing_cycle='one_time', auto_pay=False)
        advance_cycle_date(once)
        once.refresh_from_db()
        self.assertEqual(once.status, 'cancelled')

    def test_serializer_accepts_ves_account_for_usd_service_but_rejects_other_currency(self):
        payload = {
            'name': 'Servicio Bs', 'amount': '10.00', 'currency': 'USD',
            'billing_cycle': 'monthly', 'next_payment_date': self.today.isoformat(),
            'account': self.ves_account.id, 'rate_source': 'binance', 'auto_pay': True,
            'pay_in_bolivares': True,
        }
        ok = self.client.post(reverse('service-list'), payload, format='json')
        self.assertEqual(ok.status_code, 201, ok.data)
        self.assertEqual(ok.data['account_currency'], 'VES')

        eur_account = Account.objects.create(
            user=self.user, name='EUR', account_type='bank', currency='EUR', balance=Decimal('100'),
        )
        bad = self.client.post(reverse('service-list'), {**payload, 'account': eur_account.id}, format='json')
        self.assertEqual(bad.status_code, 400)
        self.assertIn('account', bad.data)

        not_bolivares = self.client.post(
            reverse('service-list'), {**payload, 'pay_in_bolivares': False}, format='json',
        )
        self.assertEqual(not_bolivares.status_code, 400)
        self.assertIn('account', not_bolivares.data)

    def test_service_creation_auto_pay_defaults_enabled(self):
        payload = {
            'name': 'Spotify', 'amount': '5.00', 'currency': 'USD',
            'billing_cycle': 'monthly', 'next_payment_date': (self.today + timedelta(days=10)).isoformat(),
            'account': self.usd_account.id,
        }
        res = self.client.post(reverse('service-list'), payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(res.data['auto_pay'])
        self.assertEqual(res.data['rate_source'], 'bcv_usd')

    def test_auto_reminder_is_three_days_before_and_updates_on_date_change(self):
        from datetime import timedelta
        from reminders.models import Reminder
        due = self.today + timedelta(days=10)
        res = self.client.post(reverse('service-list'), {
            'name': 'Cine', 'amount': '5.00', 'currency': 'USD',
            'billing_cycle': 'monthly', 'next_payment_date': due.isoformat(),
            'account': self.usd_account.id,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        service_id = res.data['id']
        reminder = Reminder.objects.get(service_id=service_id, status='pending')
        local_due = timezone.localtime(reminder.due_date)
        self.assertEqual(local_due.date(), due - timedelta(days=3))
        self.assertEqual((local_due.hour, local_due.minute), (9, 0))

        new_due = self.today + timedelta(days=20)
        upd = self.client.patch(reverse('service-detail', args=[service_id]), {
            'next_payment_date': new_due.isoformat(),
        }, format='json')
        self.assertEqual(upd.status_code, 200, upd.data)
        reminder.refresh_from_db()
        self.assertEqual(timezone.localtime(reminder.due_date).date(), new_due - timedelta(days=3))
        self.assertEqual(Reminder.objects.filter(service_id=service_id, status='pending').count(), 1)

    def test_service_validation_amount_name_and_inactive_account(self):
        payload = {
            'name': 'Spotify', 'amount': '5.00', 'currency': 'USD',
            'billing_cycle': 'monthly', 'next_payment_date': self.today.isoformat(),
            'account': self.usd_account.id,
        }
        zero = self.client.post(reverse('service-list'), {**payload, 'amount': '0'}, format='json')
        self.assertEqual(zero.status_code, 400)
        self.assertIn('amount', zero.data)
        blank = self.client.post(reverse('service-list'), {**payload, 'name': '   '}, format='json')
        self.assertEqual(blank.status_code, 400)
        self.assertIn('name', blank.data)
        self.usd_account.is_active = False
        self.usd_account.save(update_fields=['is_active'])
        inactive = self.client.post(reverse('service-list'), payload, format='json')
        self.assertEqual(inactive.status_code, 400)
        self.assertIn('account', inactive.data)

    def test_auto_pay_isolated_between_users(self):
        other_user = User.objects.create_user(username='otro8', email='otro8@test.com', password='S3gura#123')
        other_account = Account.objects.create(
            user=other_user, name='Otro USD', account_type='bank', currency='USD', balance=Decimal('200'),
        )
        Service.objects.create(
            user=other_user, name='Ajeno', amount=Decimal('20'), currency='USD',
            billing_cycle='monthly', next_payment_date=self.today, account=other_account, auto_pay=True,
        )
        self._service()
        self.assertEqual(process_due_services(user=self.user), 1)
        other_account.refresh_from_db()
        self.assertEqual(other_account.balance, Decimal('200'))
        self.assertEqual(Payment.objects.filter(user=other_user).count(), 0)
