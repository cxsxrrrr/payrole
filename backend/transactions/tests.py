from datetime import datetime, timezone as dt_timezone

from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User


class CategoryApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='catuser', email='catuser@test.com', password='S3gura#123'
        )
        self.client.force_authenticate(user=self.user)

    def test_create_category_and_duplicate_validation(self):
        res = self.client.post(reverse('category-list'), {
            'name': 'Comida', 'transaction_type': 'expense', 'color': '#1efc70',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['name'], 'Comida')
        self.assertEqual(res.data['transaction_type'], 'expense')

        dup = self.client.post(reverse('category-list'), {
            'name': 'comida', 'transaction_type': 'expense',
        }, format='json')
        self.assertEqual(dup.status_code, 400)
        self.assertIn('name', dup.data)

        # Mismo nombre en el otro tipo sí se permite
        other_type = self.client.post(reverse('category-list'), {
            'name': 'Comida', 'transaction_type': 'income',
        }, format='json')
        self.assertEqual(other_type.status_code, 201, other_type.data)

        blank = self.client.post(reverse('category-list'), {
            'name': '   ', 'transaction_type': 'expense',
        }, format='json')
        self.assertEqual(blank.status_code, 400)

    def test_categories_are_private_per_user(self):
        self.client.post(reverse('category-list'), {
            'name': 'Privada', 'transaction_type': 'expense',
        }, format='json')
        other = User.objects.create_user(username='otro', email='otro@test.com', password='S3gura#123')
        client = self.client_class()
        client.force_authenticate(user=other)
        self.assertEqual(client.get(reverse('category-list'), format='json').data['count'], 0)

    def test_transaction_requires_category_of_matching_type_and_owner(self):
        account = self.user.accounts.create(name='Banco', account_type='bank', currency='USD', balance=100)
        expense_cat = self.client.post(reverse('category-list'), {
            'name': 'Comida', 'transaction_type': 'expense',
        }, format='json').data
        income_cat = self.client.post(reverse('category-list'), {
            'name': 'Sueldo', 'transaction_type': 'income',
        }, format='json').data
        base = {
            'transaction_type': 'expense',
            'amount': '10.00',
            'description': 'Almuerzo',
            'date': '2026-12-31T12:00:00Z',
            'account': account.id,
            'status': 'completed',
        }
        missing = self.client.post(reverse('transaction-list'), base, format='json')
        self.assertEqual(missing.status_code, 400)
        self.assertIn('category', missing.data)

        mismatch = self.client.post(
            reverse('transaction-list'), {**base, 'category': income_cat['id']}, format='json',
        )
        self.assertEqual(mismatch.status_code, 400)
        self.assertIn('category', mismatch.data)

        ok = self.client.post(
            reverse('transaction-list'), {**base, 'category': expense_cat['id']}, format='json',
        )
        self.assertEqual(ok.status_code, 201, ok.data)
        self.assertEqual(ok.data['category_name'], 'Comida')

        # No se puede usar la categoría de otro usuario
        other = User.objects.create_user(username='otro2', email='otro2@test.com', password='S3gura#123')
        other_cat = other.categories.create(name='Ajena', transaction_type='expense')
        foreign = self.client.post(
            reverse('transaction-list'), {**base, 'category': other_cat.id}, format='json',
        )
        self.assertEqual(foreign.status_code, 400)
        self.assertIn('category', foreign.data)


    def test_category_color_name_update_and_delete(self):
        created = self.client.post(reverse('category-list'), {
            'name': 'Transporte', 'transaction_type': 'expense', 'color': '#3b82f6',
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['color'], '#3b82f6')
        cat_id = created.data['id']

        bad_color = self.client.patch(
            reverse('category-detail', args=[cat_id]), {'color': 'rojo'}, format='json',
        )
        self.assertEqual(bad_color.status_code, 400)
        self.assertIn('color', bad_color.data)

        renamed = self.client.patch(reverse('category-detail', args=[cat_id]), {
            'name': 'Transporte y gasolina', 'color': '#FF00AA',
        }, format='json')
        self.assertEqual(renamed.status_code, 200, renamed.data)
        self.assertEqual(renamed.data['name'], 'Transporte y gasolina')
        self.assertEqual(renamed.data['color'], '#ff00aa')

        # Un gasto existente conserva la transacción pero queda sin categoría al eliminarla.
        account = self.user.accounts.create(
            name='Banco', account_type='bank', currency='USD', balance=100,
        )
        tx = self.client.post(reverse('transaction-list'), {
            'transaction_type': 'expense', 'amount': '10.00', 'description': 'Gasolina',
            'date': '2026-12-31T12:00:00Z', 'account': account.id,
            'category': cat_id, 'status': 'completed',
        }, format='json')
        self.assertEqual(tx.status_code, 201, tx.data)
        self.assertEqual(tx.data['category_color'], '#ff00aa')
        deleted = self.client.delete(reverse('category-detail', args=[cat_id]))
        self.assertEqual(deleted.status_code, 204)
        tx_exists = self.client.get(reverse('transaction-list'), format='json')
        self.assertEqual(tx_exists.data['count'], 1)
        self.assertIsNone(tx_exists.data['results'][0]['category'])
        # La categoría de otro usuario no se puede editar ni eliminar.
        other = User.objects.create_user(username='otrocat', email='otrocat@test.com', password='S3gura#123')
        other_cat = other.categories.create(name='Ajena', transaction_type='expense')
        client = self.client_class()
        client.force_authenticate(user=self.user)
        self.assertEqual(client.patch(
            reverse('category-detail', args=[other_cat.id]), {'name': 'Hack'}, format='json',
        ).status_code, 404)
        self.assertEqual(client.delete(
            reverse('category-detail', args=[other_cat.id]),
        ).status_code, 404)


class RecurringIncomeTests(APITestCase):
    def setUp(self):
        from datetime import date
        from decimal import Decimal
        from accounts.models import Account
        self.today = date.today()
        self.user = User.objects.create_user(
            username='recuser', email='rec@test.com', password='S3gura#123'
        )
        self.other = User.objects.create_user(
            username='otherrec', email='otherrec@test.com', password='S3gura#123'
        )
        self.account = Account.objects.create(
            user=self.user, name='Banco', account_type='bank', currency='USD',
            balance=Decimal('1000'), is_default=True,
        )
        self.other_account = Account.objects.create(
            user=self.other, name='Ajeno', account_type='bank', currency='USD',
            balance=Decimal('500'),
        )
        self.ves_account = Account.objects.create(
            user=self.user, name='VES', account_type='bank', currency='VES',
            balance=Decimal('0'),
        )
        self.client.force_authenticate(user=self.user)
        self.url = '/api/transactions/recurring/'

    def _create(self, **overrides):
        payload = {
            'name': 'Nómina',
            'account': self.account.id,
            'amount': '350.00',
            'currency': 'USD',
            'frequency': 'monthly',
            'next_date': self.today.isoformat(),
            'status': 'active',
        }
        payload.update(overrides)
        return self.client.post(self.url, payload, format='json')

    def test_automatic_due_generation_is_idempotent_and_updates_balance(self):
        from decimal import Decimal
        from transactions.models import Transaction
        res = self._create()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['account_name'], 'Banco')

        # Listar procesa los vencidos y crea la transacción de ingreso
        listing = self.client.get(self.url)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.data['count'], 1)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('1350'))
        tx = Transaction.objects.get(user=self.user)
        self.assertEqual(tx.transaction_type, 'income')
        self.assertEqual(tx.amount, Decimal('350'))
        self.assertEqual(tx.description, 'Nómina')
        self.assertEqual(tx.category.name, 'Ingresos recurrentes')
        self.assertEqual(tx.status, 'completed')
        recurring = listing.data['results'][0]
        self.assertGreater(recurring['next_date'], self.today.isoformat())

        # Segunda consulta no duplica
        self.client.get(self.url)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('1350'))

    def test_dashboard_processes_due_income_automatically(self):
        from decimal import Decimal
        self._create(name='Bono', amount='50.00')
        res = self.client.get('/api/dashboard/summary/', format='json')
        self.assertEqual(res.status_code, 200)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('1050'))
        self.assertEqual(res.data['total_income'], 50.0)

    def test_biweekly_catches_up_missed_occurrences(self):
        from datetime import timedelta
        from decimal import Decimal
        from transactions.models import Transaction
        start = self.today - timedelta(days=15)
        res = self._create(name='Quincena', amount='100.00', frequency='biweekly', next_date=start.isoformat())
        self.assertEqual(res.status_code, 201, res.data)
        listing = self.client.get(self.url).data
        # Ocurrencias: start y start + 14 días (ambas <= hoy)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 2)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('1200'))
        self.assertEqual(
            listing['results'][0]['next_date'],
            (start + timedelta(days=28)).isoformat(),
        )

    def test_paused_is_ignored_until_toggled(self):
        from datetime import timedelta
        from decimal import Decimal
        from transactions.models import Transaction
        res = self._create(status='paused', next_date=(self.today - timedelta(days=1)).isoformat())
        rid = res.data['id']
        self.client.get(self.url)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 0)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('1000'))

        toggled = self.client.post(f'{self.url}{rid}/toggle/')
        self.assertEqual(toggled.status_code, 200)
        self.assertEqual(toggled.data['status'], 'active')
        self.client.get(self.url)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)

    def test_run_action_registers_next_occurrence_immediately(self):
        from datetime import timedelta
        from decimal import Decimal
        from transactions.models import Transaction
        future = self.today + timedelta(days=5)
        res = self._create(next_date=future.isoformat(), frequency='weekly', amount='75.00')
        rid = res.data['id']
        run = self.client.post(f'{self.url}{rid}/run/')
        self.assertEqual(run.status_code, 201, run.data)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('1075'))
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)
        self.assertEqual(run.data['recurring']['next_date'], (future + timedelta(days=7)).isoformat())

    def test_validation_account_owner_currency_and_amount(self):
        foreign = self._create(account=self.other_account.id)
        self.assertEqual(foreign.status_code, 400)
        self.assertIn('account', foreign.data)

        mismatch = self._create(account=self.account.id, currency='VES')
        self.assertEqual(mismatch.status_code, 400)
        self.assertIn('account', mismatch.data)

        zero = self._create(amount='0')
        self.assertEqual(zero.status_code, 400)
        self.assertIn('amount', zero.data)

    def test_next_occurrence_handles_month_end_and_leap_year(self):
        from datetime import date
        from transactions.recurring import next_occurrence
        self.assertEqual(next_occurrence(date(2027, 1, 31), 'monthly'), date(2027, 2, 28))
        self.assertEqual(next_occurrence(date(2028, 2, 29), 'yearly'), date(2029, 2, 28))
        self.assertEqual(next_occurrence(date(2026, 12, 31), 'monthly'), date(2027, 1, 31))
        self.assertEqual(next_occurrence(date(2026, 12, 31), 'weekly'), date(2027, 1, 7))

    def test_generated_income_uses_category_of_recurring(self):
        from transactions.models import Category, RecurringIncome, Transaction
        category = Category.objects.create(
            user=self.user, name='Nómina', transaction_type='income',
        )
        res = self._create()
        rid = res.data['id']
        obj = RecurringIncome.objects.get(pk=rid)
        obj.category = category
        obj.save(update_fields=['category'])
        self.client.get(self.url)
        tx = Transaction.objects.get(user=self.user)
        self.assertEqual(tx.category_id, category.id)

    def test_other_users_recurring_are_isolated(self):
        from transactions.models import RecurringIncome
        RecurringIncome.objects.create(
            user=self.other, name='Ajena', account=self.other_account,
            amount='10.00', currency='USD', frequency='monthly', next_date=self.today,
        )
        listing = self.client.get(self.url).data
        self.assertEqual(listing['count'], 0)
        self.other_account.refresh_from_db()
        self.assertEqual(self.other_account.balance, 500)


class TransactionValidationTests(APITestCase):
    def setUp(self):
        from decimal import Decimal
        from accounts.models import Account
        self.user = User.objects.create_user(
            username='valuser', email='val@test.com', password='S3gura#123'
        )
        self.account = Account.objects.create(
            user=self.user, name='Banco', account_type='bank', currency='USD',
            balance=Decimal('100'),
        )
        category = self.user.categories.create(name='Comida', transaction_type='expense')
        self.client.force_authenticate(user=self.user)
        self.base = {
            'transaction_type': 'expense',
            'amount': '10.00',
            'description': 'Almuerzo',
            'date': '2026-12-31T12:00:00Z',
            'account': self.account.id,
            'category': category.id,
            'status': 'completed',
        }

    def test_transaction_rejects_non_positive_amount_and_blank_description(self):
        zero = self.client.post('/api/transactions/transactions/', {**self.base, 'amount': '0'}, format='json')
        self.assertEqual(zero.status_code, 400)
        self.assertIn('amount', zero.data)
        negative = self.client.post('/api/transactions/transactions/', {**self.base, 'amount': '-5'}, format='json')
        self.assertEqual(negative.status_code, 400)
        self.assertIn('amount', negative.data)
        blank = self.client.post('/api/transactions/transactions/', {**self.base, 'description': '   '}, format='json')
        self.assertEqual(blank.status_code, 400)
        self.assertIn('description', blank.data)

    def test_recurring_income_rejects_inactive_account(self):
        self.account.is_active = False
        self.account.save(update_fields=['is_active'])
        res = self.client.post('/api/transactions/recurring/', {
            'name': 'Nómina', 'account': self.account.id, 'amount': '100.00',
            'currency': 'USD', 'frequency': 'monthly', 'next_date': '2026-12-31',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('account', res.data)

    def test_create_income_with_recurring_frequency_in_one_step(self):
        from datetime import date
        from decimal import Decimal
        from django.utils import timezone
        from transactions.models import RecurringIncome, Transaction
        from transactions.recurring import next_occurrence
        income_cat = self.user.categories.create(name='Nómina', transaction_type='income')
        payload = {
            **self.base,
            'transaction_type': 'income',
            'category': income_cat.id,
            'description': 'Nómina quincenal',
            'amount': '350.00',
            'date': timezone.now().isoformat(),
            'recurring_frequency': 'monthly',
        }
        res = self.client.post('/api/transactions/transactions/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('450'))
        recurring = RecurringIncome.objects.get(user=self.user)
        self.assertEqual(recurring.name, 'Nómina quincenal')
        self.assertEqual(recurring.account_id, self.account.id)
        self.assertEqual(recurring.category_id, income_cat.id)
        self.assertEqual(recurring.amount, Decimal('350'))
        self.assertEqual(recurring.currency, 'USD')
        self.assertEqual(recurring.frequency, 'monthly')
        self.assertEqual(recurring.next_date, next_occurrence(timezone.localdate(), 'monthly'))
        self.assertEqual(recurring.status, 'active')

    def test_recurring_next_date_uses_payment_date_day(self):
        from transactions.models import RecurringIncome
        income_cat = self.user.categories.create(name='Pago cliente', transaction_type='income')
        payload = {
            **self.base,
            'transaction_type': 'income',
            'category': income_cat.id,
            'description': 'Pago cliente',
            'amount': '350.00',
            'date': '2026-12-25T12:00:00Z',
            'recurring_frequency': 'monthly',
        }
        res = self.client.post('/api/transactions/transactions/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        recurring = RecurringIncome.objects.get(user=self.user)
        self.assertEqual(recurring.next_date.isoformat(), '2027-01-25')

    def test_expense_or_invalid_frequency_cannot_be_recurring(self):
        res = self.client.post('/api/transactions/transactions/', {
            **self.base, 'recurring_frequency': 'monthly',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('recurring_frequency', res.data)

        income_cat = self.user.categories.create(name='Bono', transaction_type='income')
        bad = self.client.post('/api/transactions/transactions/', {
            **self.base, 'transaction_type': 'income', 'category': income_cat.id,
            'recurring_frequency': 'hourly',
        }, format='json')
        self.assertEqual(bad.status_code, 400)
        self.assertIn('recurring_frequency', bad.data)
