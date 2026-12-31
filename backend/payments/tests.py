from decimal import Decimal

from rest_framework.test import APITestCase

from accounts.models import Account, User


class PaymentValidationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='payval', email='payval@test.com', password='S3gura#123'
        )
        self.account = Account.objects.create(
            user=self.user, name='Banco', account_type='bank', currency='USD',
            balance=Decimal('100'),
        )
        self.client.force_authenticate(user=self.user)

    def test_payment_rejects_zero_amount_and_inactive_account(self):
        zero = self.client.post('/api/payments/payments/', {
            'account': self.account.id, 'amount': '0', 'currency': 'USD',
            'description': 'Manual',
        }, format='json')
        self.assertEqual(zero.status_code, 400)
        self.assertIn('amount', zero.data)

        self.account.is_active = False
        self.account.save(update_fields=['is_active'])
        inactive = self.client.post('/api/payments/payments/', {
            'account': self.account.id, 'amount': '10', 'currency': 'USD',
            'description': 'Manual',
        }, format='json')
        self.assertEqual(inactive.status_code, 400)
        self.assertIn('account', inactive.data)

    def test_payment_currency_must_match_account(self):
        res = self.client.post('/api/payments/payments/', {
            'account': self.account.id, 'amount': '10', 'currency': 'VES',
            'description': 'Manual',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('currency', res.data)
