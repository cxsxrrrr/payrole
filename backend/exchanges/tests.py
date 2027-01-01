from decimal import Decimal

from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import Account, User


class AccountConversionApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='convuser', email='conv@test.com', password='S3gura#123'
        )
        self.other = User.objects.create_user(
            username='convother', email='convother@test.com', password='S3gura#123'
        )
        self.facebank = Account.objects.create(
            user=self.user, name='Facebank', account_type='bank', currency='USD',
            balance=Decimal('100'),
        )
        self.zinli = Account.objects.create(
            user=self.user, name='Zinli', account_type='card', currency='USD',
            balance=Decimal('50'),
        )
        self.binance = Account.objects.create(
            user=self.user, name='Binance', account_type='crypto', currency='USDT',
            balance=Decimal('20'),
        )
        self.foreign = Account.objects.create(
            user=self.other, name='Ajena', account_type='bank', currency='USD',
            balance=Decimal('100'),
        )
        self.client.force_authenticate(user=self.user)
        self.url = reverse('account-conversion-list')

    def test_conversion_moves_balances_between_accounts(self):
        res = self.client.post(self.url, {
            'from_account': self.facebank.id,
            'to_account': self.zinli.id,
            'from_amount': '25.00',
            'to_amount': '24.50',
            'rate': '0.98',
            'notes': 'Facebank a Zinli',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['from_account_name'], 'Facebank')
        self.assertEqual(res.data['to_currency'], 'USD')
        self.facebank.refresh_from_db()
        self.zinli.refresh_from_db()
        self.assertEqual(self.facebank.balance, Decimal('75'))
        self.assertEqual(self.zinli.balance, Decimal('74.50'))
        self.assertEqual(res.data['to_amount'], '24.50000000')

        # Zinli → Binance (USD → USDT)
        res2 = self.client.post(self.url, {
            'from_account': self.zinli.id,
            'to_account': self.binance.id,
            'from_amount': '20',
            'rate': '1',
            'to_amount': '20',
        }, format='json')
        self.assertEqual(res2.status_code, 201, res2.data)
        self.zinli.refresh_from_db()
        self.binance.refresh_from_db()
        self.assertEqual(self.zinli.balance, Decimal('54.50'))
        self.assertEqual(self.binance.balance, Decimal('40'))

        listing = self.client.get(self.url, format='json')
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.data['count'], 2)

    def test_delete_conversion_reverts_balances(self):
        res = self.client.post(self.url, {
            'from_account': self.facebank.id,
            'to_account': self.binance.id,
            'from_amount': '10',
            'to_amount': '9.8',
            'rate': '0.98',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.facebank.refresh_from_db()
        self.binance.refresh_from_db()
        self.assertEqual(self.facebank.balance, Decimal('90'))
        self.assertEqual(self.binance.balance, Decimal('29.8'))

        deleted = self.client.delete(reverse('account-conversion-detail', args=[res.data['id']]))
        self.assertEqual(deleted.status_code, 204)
        self.facebank.refresh_from_db()
        self.binance.refresh_from_db()
        self.assertEqual(self.facebank.balance, Decimal('100'))
        self.assertEqual(self.binance.balance, Decimal('20'))

    def test_conversion_validation_and_ownership(self):
        base = {
            'from_account': self.facebank.id,
            'to_account': self.zinli.id,
            'from_amount': '10',
            'to_amount': '10',
            'rate': '1',
        }
        same = self.client.post(self.url, {**base, 'to_account': self.facebank.id}, format='json')
        self.assertEqual(same.status_code, 400)
        self.assertIn('to_account', same.data)

        foreign = self.client.post(self.url, {**base, 'to_account': self.foreign.id}, format='json')
        self.assertEqual(foreign.status_code, 400)
        self.assertIn('to_account', foreign.data)

        zero = self.client.post(self.url, {**base, 'from_amount': '0'}, format='json')
        self.assertEqual(zero.status_code, 400)
        self.assertIn('from_amount', zero.data)

        zero_rate = self.client.post(self.url, {**base, 'rate': '0'}, format='json')
        self.assertEqual(zero_rate.status_code, 400)
        self.assertIn('rate', zero_rate.data)

        self.facebank.is_active = False
        self.facebank.save(update_fields=['is_active'])
        inactive = self.client.post(self.url, base, format='json')
        self.assertEqual(inactive.status_code, 400)
        self.assertIn('from_account', inactive.data)

        other_client = self.client_class()
        other_client.force_authenticate(user=self.other)
        self.assertEqual(other_client.get(self.url, format='json').data['count'], 0)
