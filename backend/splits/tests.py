from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User

from .models import GroupMember, SplitExpense, SplitGroup
from .services import allocate_amount, compute_shares


class SplitServiceTests(APITestCase):
    def test_allocate_amount_never_loses_cents(self):
        parts = allocate_amount(Decimal('100.00'), [1, 1, 1])
        self.assertEqual(sum(parts), Decimal('100.00'))
        self.assertEqual(sorted(parts), [Decimal('33.33'), Decimal('33.33'), Decimal('33.34')])

        parts = allocate_amount(Decimal('0.05'), [1, 1, 1])
        self.assertEqual(sum(parts), Decimal('0.05'))

        parts = allocate_amount(Decimal('90.00'), [2, 1])
        self.assertEqual(parts, [Decimal('60.00'), Decimal('30.00')])

    def test_compute_shares_methods_and_errors(self):
        class M:
            def __init__(self, i):
                self.id = i

        a, b = M(1), M(2)
        self.assertEqual([s['amount'] for s in compute_shares(Decimal('10.00'), 'equal', [(a, 1), (b, 1)])], [Decimal('5.00'), Decimal('5.00')])
        self.assertEqual([s['amount'] for s in compute_shares(Decimal('100.00'), 'exact', [(a, 70), (b, 30)])], [Decimal('70.00'), Decimal('30.00')])
        self.assertEqual([s['amount'] for s in compute_shares(Decimal('100.00'), 'percentage', [(a, 60), (b, 40)])], [Decimal('60.00'), Decimal('40.00')])
        self.assertEqual([s['amount'] for s in compute_shares(Decimal('90.00'), 'shares', [(a, 2), (b, 1)])], [Decimal('60.00'), Decimal('30.00')])

        with self.assertRaises(ValueError):
            compute_shares(Decimal('100.00'), 'exact', [(a, 70), (b, 20)])
        with self.assertRaises(ValueError):
            compute_shares(Decimal('100.00'), 'percentage', [(a, 60), (b, 30)])
        with self.assertRaises(ValueError):
            compute_shares(Decimal('100.00'), 'equal', [])
        with self.assertRaises(ValueError):
            compute_shares(Decimal('100.00'), 'shares', [(a, 0), (b, 0)])


class SplitApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='splituser', email='split@test.com', password='S3gura#123', first_name='Carlos'
        )
        self.other = User.objects.create_user(username='other', email='other@test.com', password='S3gura#123')
        self.client.force_authenticate(user=self.user)

    def make_group(self, name='Viaje', members=('Ana', 'Luis'), currency='USD'):
        group = SplitGroup.objects.create(user=self.user, name=name, description='Prueba', currency=currency)
        self_member = GroupMember.objects.create(group=group, name='Carlos', is_self=True)
        others = [GroupMember.objects.create(group=group, name=n) for n in members]
        return group, self_member, others

    def add_expense(self, group, paid_by, amount, method='equal', splits=None, description='Gasto'):
        res = self.client.post(reverse('split-expense-list'), {
            'group': group.id,
            'description': description,
            'amount': str(amount),
            'paid_by': paid_by.id,
            'split_method': method,
            'splits': splits,
            'date': timezone.now().isoformat(),
        }, format='json')
        return res

    def test_create_group_with_members(self):
        res = self.client.post(reverse('split-group-list'), {
            'name': 'Casa',
            'description': 'Gastos del departamento',
            'currency': 'USD',
            'my_name': 'Carlos',
            'new_members': [{'name': 'Ana', 'email': 'ana@example.com'}, {'name': 'Luis'}],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(len(res.data['members']), 3)
        self.assertEqual(sum(1 for m in res.data['members'] if m['is_self']), 1)
        self.assertEqual(res.data['my_balance'], 0.0)

        # Sin otros miembros no se crea
        res2 = self.client.post(reverse('split-group-list'), {
            'name': 'Solo', 'my_name': 'Carlos', 'new_members': [],
        }, format='json')
        self.assertEqual(res2.status_code, 400)

    def test_equal_split_rounding_and_balances_and_suggestions(self):
        group, me, (ana, luis) = self.make_group()
        res = self.add_expense(group, me, '100.00', 'equal', [
            {'member': me.id}, {'member': ana.id}, {'member': luis.id},
        ])
        self.assertEqual(res.status_code, 201, res.data)
        shares = {s['member']: Decimal(s['amount']) for s in res.data['shares']}
        self.assertEqual(sum(shares.values()), Decimal('100.00'))
        self.assertEqual(shares[me.id], Decimal('33.34'))

        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json')
        summary = detail.data['summary']
        by_name = {m['name']: m['balance'] for m in summary['members']}
        self.assertEqual(by_name['Carlos'], 66.66)
        self.assertEqual(by_name['Ana'], -33.33)
        self.assertEqual(by_name['Luis'], -33.33)
        self.assertEqual(summary['total_spent'], 100.0)
        self.assertEqual(len(summary['suggestions']), 2)
        self.assertEqual(summary['suggestions'][0]['to_member'], me.id)

    def test_exact_percentage_shares_and_validation(self):
        group, me, (ana, _luis) = self.make_group()
        res = self.add_expense(group, me, '100.00', 'exact', [
            {'member': me.id, 'value': '70'}, {'member': ana.id, 'value': '30'},
        ])
        self.assertEqual(res.status_code, 201, res.data)
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        by_name = {m['name']: m['balance'] for m in detail['members']}
        self.assertEqual(by_name['Carlos'], 30.0)
        self.assertEqual(by_name['Ana'], -30.0)

        bad = self.add_expense(group, me, '100.00', 'exact', [
            {'member': me.id, 'value': '70'}, {'member': ana.id, 'value': '20'},
        ])
        self.assertEqual(bad.status_code, 400)

        res = self.add_expense(group, me, '50.00', 'percentage', [
            {'member': me.id, 'value': '60'}, {'member': ana.id, 'value': '40'},
        ])
        self.assertEqual(res.status_code, 201, res.data)
        pct = {s['member_name']: s['amount'] for s in res.data['shares']}
        self.assertEqual(pct, {'Carlos': '30.00', 'Ana': '20.00'})

        res = self.add_expense(group, ana, '90.00', 'shares', [
            {'member': me.id, 'value': '2'}, {'member': ana.id, 'value': '1'},
        ])
        self.assertEqual(res.status_code, 201, res.data)
        parts = {s['member_name']: s['amount'] for s in res.data['shares']}
        self.assertEqual(parts, {'Carlos': '60.00', 'Ana': '30.00'})

        wrong = self.add_expense(group, me, '10.00', 'percentage', [
            {'member': me.id, 'value': '60'}, {'member': ana.id, 'value': '30'},
        ])
        self.assertEqual(wrong.status_code, 400)

    def test_settlement_reduces_balances_and_can_be_deleted(self):
        group, me, (ana, luis) = self.make_group()
        self.add_expense(group, me, '90.00', 'equal', [
            {'member': me.id}, {'member': ana.id}, {'member': luis.id},
        ])
        res = self.client.post(reverse('split-settlement-list'), {
            'group': group.id, 'from_member': ana.id, 'to_member': me.id,
            'amount': '20.00', 'notes': 'Transferencia', 'date': timezone.now().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        by_name = {m['name']: m['balance'] for m in detail['members']}
        self.assertEqual(by_name['Carlos'], 40.0)
        self.assertEqual(by_name['Ana'], -10.0)

        same = self.client.post(reverse('split-settlement-list'), {
            'group': group.id, 'from_member': ana.id, 'to_member': ana.id, 'amount': '5.00',
        }, format='json')
        self.assertEqual(same.status_code, 400)

        self.client.delete(reverse('split-settlement-detail', args=[res.data['id']]))
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        by_name = {m['name']: m['balance'] for m in detail['members']}
        self.assertEqual(by_name['Carlos'], 60.0)
        self.assertEqual(by_name['Ana'], -30.0)

    def test_update_and_delete_expense_recalculates(self):
        group, me, (ana, luis) = self.make_group()
        created = self.add_expense(group, me, '100.00', 'equal', [
            {'member': me.id}, {'member': ana.id}, {'member': luis.id},
        ]).data
        res = self.client.patch(reverse('split-expense-detail', args=[created['id']]), {
            'amount': '60.00',
            'split_method': 'exact',
            'splits': [{'member': me.id, 'value': '20'}, {'member': ana.id, 'value': '40'}],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['shares']), 2)
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        by_name = {m['name']: m['balance'] for m in detail['members']}
        self.assertEqual(by_name['Carlos'], 40.0)   # pagó 60, su parte 20
        self.assertEqual(by_name['Ana'], -40.0)
        self.assertEqual(by_name['Luis'], 0.0)

        # Cambiar monto sin reenviar reparto debe fallar
        bad = self.client.patch(reverse('split-expense-detail', args=[created['id']]), {'amount': '50.00'}, format='json')
        self.assertEqual(bad.status_code, 400)

        self.client.delete(reverse('split-expense-detail', args=[created['id']]))
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        self.assertEqual(detail['total_spent'], 0.0)
        self.assertTrue(all(m['balance'] == 0.0 for m in detail['members']))

    def test_member_management_rules(self):
        group, me, (ana, luis) = self.make_group()
        res = self.client.post(f'/api/splits/groups/{group.id}/members/', {'name': 'Marta', 'email': 'marta@test.com'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        marta_id = res.data['id']
        dup = self.client.post(f'/api/splits/groups/{group.id}/members/', {'name': 'ana'}, format='json')
        self.assertEqual(dup.status_code, 400)

        # Quitar miembro sin actividad
        rem = self.client.delete(f'/api/splits/groups/{group.id}/members/{marta_id}/')
        self.assertEqual(rem.status_code, 204)
        # No puedo quitarme a mí mismo
        selfrem = self.client.delete(f'/api/splits/groups/{group.id}/members/{me.id}/')
        self.assertEqual(selfrem.status_code, 400)
        # Miembro con gastos no se puede quitar
        self.add_expense(group, ana, '30.00', 'equal', [{'member': ana.id}, {'member': luis.id}])
        blocked = self.client.delete(f'/api/splits/groups/{group.id}/members/{ana.id}/')
        self.assertEqual(blocked.status_code, 400)

    def test_permissions_and_isolation(self):
        group, me, (ana, luis) = self.make_group()
        exp = self.add_expense(group, me, '30.00', 'equal', [{'member': me.id}, {'member': ana.id}]).data
        other_client = self.client_class()
        other_client.force_authenticate(user=self.other)

        self.assertEqual(other_client.get(reverse('split-group-detail', args=[group.id])).status_code, 404)
        self.assertEqual(other_client.get(reverse('split-expense-detail', args=[exp['id']])).status_code, 404)
        self.assertEqual(other_client.get(reverse('split-expense-list'), {'group': group.id}).data['count'], 0)
        forged = other_client.post(reverse('split-expense-list'), {
            'group': group.id, 'description': 'X', 'amount': '10.00', 'paid_by': me.id,
            'split_method': 'equal', 'splits': [{'member': me.id}],
        }, format='json')
        self.assertEqual(forged.status_code, 400)

    def test_group_currency_locked_with_expenses(self):
        group, me, (ana, _luis) = self.make_group()
        ok = self.client.patch(reverse('split-group-detail', args=[group.id]), {'currency': 'EUR'}, format='json')
        self.assertEqual(ok.status_code, 200)
        self.add_expense(group, me, '20.00', 'equal', [{'member': me.id}, {'member': ana.id}])
        locked = self.client.patch(reverse('split-group-detail', args=[group.id]), {'currency': 'USD'}, format='json')
        self.assertEqual(locked.status_code, 400)

    def test_summary_endpoint_across_groups(self):
        g1, me, (ana, luis) = self.make_group('Viaje')
        self.add_expense(g1, me, '90.00', 'equal', [{'member': me.id}, {'member': ana.id}, {'member': luis.id}])
        g2, me2, (pepe,) = self.make_group('Cena', members=('Pepe',))
        self.add_expense(g2, pepe, '40.00', 'equal', [{'member': me2.id}, {'member': pepe.id}])

        res = self.client.get(reverse('split-group-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['groups_count'], 2)
        self.assertEqual(len(res.data['totals_by_currency']), 1)
        usd = res.data['totals_by_currency'][0]
        self.assertEqual(usd['currency'], 'USD')
        self.assertEqual(usd['owed_to_me'], 60.0)
        self.assertEqual(usd['i_owe'], 20.0)
        self.assertEqual(usd['net_balance'], 40.0)
        self.assertEqual(len(res.data['groups']), 2)

        # Otra moneda no se mezcla con USD
        g3, me3, (pepe,) = self.make_group('Viaje VES', members=('Pepe',), currency='VES')
        self.add_expense(g3, me3, '1000.00', 'equal', [{'member': me3.id}, {'member': pepe.id}])
        res = self.client.get(reverse('split-group-summary'), format='json')
        by_cur = {t['currency']: t for t in res.data['totals_by_currency']}
        self.assertEqual(by_cur['USD']['owed_to_me'], 60.0)
        self.assertEqual(by_cur['VES']['owed_to_me'], 500.0)

    def test_pagination_expenses_and_groups_and_page_size(self):
        group, me, (ana, _luis) = self.make_group()
        SplitExpense.objects.bulk_create([
            SplitExpense(
                group=group, description=f'Gasto {i}', amount=Decimal('10.00'), currency='USD',
                paid_by=me, split_method='equal', created_by=self.user, date=timezone.now(),
            )
            for i in range(15)
        ])
        res = self.client.get(reverse('split-expense-list'), {'group': group.id}, format='json')
        self.assertEqual(res.data['count'], 15)
        self.assertEqual(len(res.data['results']), 10)
        res2 = self.client.get(reverse('split-expense-list'), {'group': group.id, 'page': 2}, format='json')
        self.assertEqual(len(res2.data['results']), 5)
        res3 = self.client.get(reverse('split-expense-list'), {'group': group.id, 'page_size': 100}, format='json')
        self.assertEqual(len(res3.data['results']), 15)

        for i in range(12):
            SplitGroup.objects.create(user=self.user, name=f'Grupo {i}', currency='USD')
        groups = self.client.get(reverse('split-group-list'), format='json')
        self.assertEqual(groups.data['count'], 13)
        self.assertEqual(len(groups.data['results']), 10)
        all_groups = self.client.get(reverse('split-group-list'), {'page_size': 100}, format='json')
        self.assertEqual(len(all_groups.data['results']), 13)

    def test_query_counts_stay_constant(self):
        group, me, (ana, luis) = self.make_group()
        for i in range(6):
            self.add_expense(group, [me, ana, luis][i % 3], '30.00', 'equal', [
                {'member': me.id}, {'member': ana.id}, {'member': luis.id},
            ])
        self.client.post(reverse('split-settlement-list'), {
            'group': group.id, 'from_member': ana.id, 'to_member': luis.id, 'amount': '5.00',
        }, format='json')

        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('split-group-detail', args=[group.id]), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 15, [q['sql'] for q in queries])

        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('split-group-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 8, [q['sql'] for q in queries])

        for i in range(10):
            SplitGroup.objects.create(user=self.user, name=f'Extra {i}', currency='USD')
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('split-group-list'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 8, [q['sql'] for q in queries])
