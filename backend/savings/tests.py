from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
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
