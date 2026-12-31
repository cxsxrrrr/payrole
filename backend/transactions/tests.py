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
