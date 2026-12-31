from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Account, User
from .models import SavingsEntry, SavingsGoal, SavingsSettings
from .services import simulate_savings


class SavingsGoalApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='ana', email='ana@example.com', password='x')
        self.other = User.objects.create_user(username='luis', email='luis@example.com', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _create_goal(self, **overrides):
        payload = {
            'name': 'PC nueva',
            'description': 'Para trabajar y jugar',
            'target_amount': '1500.00',
            'currency': 'usd',
            'target_date': '2027-06-30',
            'emoji': '💻',
            'priority': 'high',
        }
        payload.update(overrides)
        return self.client.post('/api/savings/goals/', payload, format='json')

    def test_create_goal_and_initial_progress(self):
        res = self._create_goal()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['currency'], 'USD')
        self.assertEqual(res.data['saved_amount'], 0.0)
        self.assertEqual(res.data['remaining'], 1500.0)
        self.assertEqual(res.data['progress'], 0.0)
        self.assertFalse(res.data['is_reached'])

    def test_goal_validation(self):
        res = self._create_goal(target_amount='0')
        self.assertEqual(res.status_code, 400)

    def test_entries_update_progress_and_auto_complete(self):
        goal = self._create_goal().data
        url = '/api/savings/entries/'
        res = self.client.post(url, {
            'goal': goal['id'], 'amount': '400.00', 'note': 'Primer abono', 'date': '2026-12-31',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)

        detail = self.client.get(f"/api/savings/goals/{goal['id']}/")
        self.assertEqual(detail.data['saved_amount'], 400.0)
        self.assertEqual(detail.data['remaining'], 1100.0)
        self.assertEqual(detail.data['progress'], 26.7)
        self.assertEqual(detail.data['entries_count'], 1)

        res2 = self.client.post(url, {
            'goal': goal['id'], 'amount': '1100.00', 'note': 'Completar', 'date': '2027-01-05',
        }, format='json')
        self.assertEqual(res2.status_code, 201, res2.data)
        detail = self.client.get(f"/api/savings/goals/{goal['id']}/")
        self.assertEqual(detail.data['saved_amount'], 1500.0)
        self.assertEqual(detail.data['progress'], 100.0)
        self.assertTrue(detail.data['is_reached'])
        self.assertEqual(detail.data['status'], 'completed')

    def test_withdraw_cannot_exceed_saved(self):
        goal = self._create_goal().data
        self.client.post('/api/savings/entries/', {
            'goal': goal['id'], 'amount': '100.00', 'date': '2026-12-31',
        }, format='json')
        res = self.client.post('/api/savings/entries/', {
            'goal': goal['id'], 'amount': '-150.00', 'date': '2026-12-31',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('amount', res.data)
        self.assertEqual(SavingsEntry.objects.filter(goal_id=goal['id']).count(), 1)

        ok = self.client.post('/api/savings/entries/', {
            'goal': goal['id'], 'amount': '-40.00', 'note': 'Retiro', 'date': '2026-12-31',
        }, format='json')
        self.assertEqual(ok.status_code, 201, ok.data)
        detail = self.client.get(f"/api/savings/goals/{goal['id']}/")
        self.assertEqual(detail.data['saved_amount'], 60.0)

    def test_entries_list_filtered_and_delete(self):
        goal = self._create_goal().data
        res = self.client.post('/api/savings/entries/', {
            'goal': goal['id'], 'amount': '50.00', 'date': '2026-12-31',
        }, format='json')
        entry_id = res.data['id']
        listing = self.client.get(f"/api/savings/entries/?goal={goal['id']}")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 1)
        self.assertEqual(listing.data[0]['goal_name'], 'PC nueva')
        deleted = self.client.delete(f'/api/savings/entries/{entry_id}/')
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(SavingsEntry.objects.count(), 0)

    def test_cannot_use_other_users_goal(self):
        other_goal = SavingsGoal.objects.create(
            user=self.other, name='Viaje', target_amount='800.00', currency='USD',
        )
        res = self.client.post('/api/savings/entries/', {
            'goal': other_goal.id, 'amount': '50.00', 'date': date.today().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.client.get('/api/savings/goals/').data['count'], 0)
        self.assertEqual(SavingsEntry.objects.count(), 0)

    def test_goal_crud_update_and_delete(self):
        goal = self._create_goal().data
        res = self.client.patch(f"/api/savings/goals/{goal['id']}/", {
            'name': 'Laptop', 'target_amount': '1200.00', 'status': 'completed',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['name'], 'Laptop')
        self.assertEqual(res.data['status'], 'completed')
        deleted = self.client.delete(f"/api/savings/goals/{goal['id']}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(SavingsGoal.objects.filter(pk=goal['id']).exists())


class SavingsAccountIntegrationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='ana', email='ana@example.com', password='x')
        self.other = User.objects.create_user(username='luis', email='luis@example.com', password='x')
        self.bank = Account.objects.create(
            user=self.user, name='Banco USD', account_type='bank', currency='USD', balance='1000.00',
        )
        self.ves_account = Account.objects.create(
            user=self.user, name='Banco VES', account_type='bank', currency='VES', balance='0.00',
        )
        self.other_account = Account.objects.create(
            user=self.other, name='Ajeno', account_type='bank', currency='USD', balance='900.00',
        )
        self.goal = SavingsGoal.objects.create(
            user=self.user, name='PC nueva', target_amount='1500.00', currency='USD',
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _deposit(self, amount, account=None, goal=None):
        payload = {
            'goal': (goal or self.goal).id,
            'amount': amount,
            'date': '2026-12-31',
        }
        if account is not None:
            payload['account'] = account.id
        return self.client.post('/api/savings/entries/', payload, format='json')

    def test_deposit_from_account_deducts_balance_and_locks_savings(self):
        res = self._deposit('400.00', self.bank)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['account_name'], 'Banco USD')
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 600)

        goal = self.client.get(f'/api/savings/goals/{self.goal.id}/').data
        self.assertEqual(goal['saved_amount'], 400.0)

        dash = self.client.get('/api/dashboard/summary/', format='json').data
        self.assertEqual(dash['savings_total'], 400.0)
        self.assertEqual(dash['savings_by_currency']['USD'], 400.0)
        self.assertEqual(dash['balances_by_currency']['USD']['savings'], 400.0)
        # Balance total = 600 disponible + 400 ahorrados (no se pierde dinero)
        self.assertEqual(dash['total_balance'], 1000.0)
        usd = dash['balances_by_currency']['USD']
        self.assertEqual(usd['balance'], 1000.0)
        # Mover dinero a ahorro no cuenta como egreso en las gráficas de flujo
        self.assertEqual(dash['total_expense'], 0.0)
        self.assertEqual(dash['total_income'], 0.0)
        self.assertTrue(all(row['expense'] == 0 for row in dash['monthly_flow']))

    def test_deposit_rejects_insufficient_balance_and_wrong_accounts(self):
        res = self._deposit('2000.00', self.bank)
        self.assertEqual(res.status_code, 400)
        self.assertIn('account', res.data)
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 1000)
        self.assertEqual(SavingsEntry.objects.count(), 0)

        wrong_currency = self._deposit('100.00', self.ves_account)
        self.assertEqual(wrong_currency.status_code, 400)
        self.assertIn('account', wrong_currency.data)

        other_user = self._deposit('100.00', self.other_account)
        self.assertEqual(other_user.status_code, 400)
        self.other_account.refresh_from_db()
        self.assertEqual(self.other_account.balance, 900)

    def test_withdraw_to_account_and_delete_entry_and_goal_reverse_balances(self):
        self.assertEqual(self._deposit('300.00', self.bank).status_code, 201)
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 700)

        withdraw = self._deposit('-100.00', self.bank)
        self.assertEqual(withdraw.status_code, 201, withdraw.data)
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 800)
        entry_id = withdraw.data['id']

        # Eliminar el retiro vuelve a bloquear ese dinero en la meta
        deleted = self.client.delete(f'/api/savings/entries/{entry_id}/')
        self.assertEqual(deleted.status_code, 204)
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 700)
        goal = self.client.get(f'/api/savings/goals/{self.goal.id}/').data
        self.assertEqual(goal['saved_amount'], 300.0)

        # Eliminar la meta devuelve los abonos a la cuenta de origen
        deleted_goal = self.client.delete(f'/api/savings/goals/{self.goal.id}/')
        self.assertEqual(deleted_goal.status_code, 204)
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 1000)
        dash = self.client.get('/api/dashboard/summary/', format='json').data
        self.assertEqual(dash['savings_total'], 0.0)
        self.assertEqual(dash['total_balance'], 1000.0)

    def test_inactive_account_is_rejected(self):
        self.bank.is_active = False
        self.bank.save(update_fields=['is_active'])
        res = self._deposit('100.00', self.bank)
        self.assertEqual(res.status_code, 400)
        self.assertIn('account', res.data)
        self.assertEqual(SavingsEntry.objects.count(), 0)

    def test_delete_deposit_entry_returns_money_to_account(self):
        res = self._deposit('250.00', self.bank)
        self.assertEqual(res.status_code, 201, res.data)
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 750)
        self.client.delete(f"/api/savings/entries/{res.data['id']}/")
        self.bank.refresh_from_db()
        self.assertEqual(self.bank.balance, 1000)


class SavingsSimulatorApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='ana', email='ana@example.com', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_settings_defaults_and_patch(self):
        res = self.client.get('/api/savings/settings/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(float(res.data['annual_rate']), 5.0)
        self.assertEqual(res.data['term_months'], 12)
        self.assertEqual(SavingsSettings.objects.count(), 1)

        res = self.client.patch('/api/savings/settings/', {
            'annual_rate': '12.5', 'initial_amount': '1000', 'monthly_contribution': '50',
            'term_months': 24, 'currency': 'eur',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(float(res.data['annual_rate']), 12.5)
        self.assertEqual(res.data['currency'], 'EUR')
        self.assertEqual(SavingsSettings.objects.count(), 1)

        bad = self.client.patch('/api/savings/settings/', {'annual_rate': '-1'}, format='json')
        self.assertEqual(bad.status_code, 400)
        bad_term = self.client.patch('/api/savings/settings/', {'term_months': 0}, format='json')
        self.assertEqual(bad_term.status_code, 400)

    def test_simulate_compound_interest(self):
        res = self.client.post('/api/savings/simulate/', {
            'annual_rate': '12.00', 'initial_amount': '1000', 'monthly_contribution': '0',
            'term_months': 12, 'currency': 'USD',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        sim = res.data['simulation']
        self.assertEqual(len(sim['schedule']), 12)
        self.assertEqual(sim['final_balance'], 1126.84)
        self.assertEqual(sim['total_contributions'], 1000.0)
        self.assertEqual(sim['interest_earned'], 126.84)
        self.assertEqual(sim['schedule'][0]['balance'], 1010.0)
        self.assertEqual(sim['currency'], 'USD')
        # Persistió la configuración
        self.assertEqual(float(SavingsSettings.objects.get(user=self.user).annual_rate), 12.0)

    def test_simulate_with_monthly_contributions_and_empty_post(self):
        res = self.client.post('/api/savings/simulate/', {
            'annual_rate': '0', 'initial_amount': '0', 'monthly_contribution': '100',
            'term_months': 3, 'currency': 'USD',
        }, format='json')
        sim = res.data['simulation']
        self.assertEqual(sim['final_balance'], 300.0)
        self.assertEqual(sim['total_contributions'], 300.0)
        self.assertEqual(sim['interest_earned'], 0.0)
        self.assertEqual(sim['schedule'][2]['balance'], 300.0)

        again = self.client.post('/api/savings/simulate/', {}, format='json')
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.data['simulation']['final_balance'], 300.0)

    def test_simulate_service_math(self):
        sim = simulate_savings('12', '1000', '0', 2)
        self.assertEqual(sim['final_balance'], 1020.1)
        self.assertEqual(sim['schedule'][1]['interest'], 20.1)
