from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from unittest import mock
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import Account, User

from .models import GroupMember, SplitExpense, SplitGroup, SplitInvitation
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
        self.account = Account.objects.create(
            user=self.user, name='Cuenta USD', account_type='bank', currency='USD',
            balance=Decimal('500'),
        )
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
            'account': self.account.id,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['account_name'], 'Cuenta USD')
        self.assertTrue(res.data['is_paid'])
        self.account.refresh_from_db()
        # Ana le paga a Carlos (usuario actual): el monto se SUMA a su cuenta
        self.assertEqual(self.account.balance, Decimal('520'))
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        by_name = {m['name']: m['balance'] for m in detail['members']}
        self.assertEqual(by_name['Carlos'], 40.0)
        self.assertEqual(by_name['Ana'], -10.0)

        same = self.client.post(reverse('split-settlement-list'), {
            'group': group.id, 'from_member': ana.id, 'to_member': ana.id, 'amount': '5.00',
            'account': self.account.id,
        }, format='json')
        self.assertEqual(same.status_code, 400)

        self.client.delete(reverse('split-settlement-detail', args=[res.data['id']]))
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('500'))
        detail = self.client.get(reverse('split-group-detail', args=[group.id]), format='json').data['summary']
        by_name = {m['name']: m['balance'] for m in detail['members']}
        self.assertEqual(by_name['Carlos'], 60.0)
        self.assertEqual(by_name['Ana'], -30.0)

    def test_settlement_requires_owned_account_in_group_currency(self):
        group, me, (ana, luis) = self.make_group()
        base = {
            'group': group.id, 'from_member': ana.id, 'to_member': me.id,
            'amount': '10.00', 'date': timezone.now().isoformat(),
        }
        missing = self.client.post(reverse('split-settlement-list'), base, format='json')
        self.assertEqual(missing.status_code, 400)
        self.assertIn('account', missing.data)

        eur_account = Account.objects.create(
            user=self.user, name='Cuenta EUR', account_type='bank', currency='EUR', balance=Decimal('100'),
        )
        wrong_currency = self.client.post(
            reverse('split-settlement-list'), {**base, 'account': eur_account.id}, format='json',
        )
        self.assertEqual(wrong_currency.status_code, 400)
        self.assertIn('account', wrong_currency.data)

        other_account = Account.objects.create(
            user=self.other, name='Ajena USD', account_type='bank', currency='USD', balance=Decimal('100'),
        )
        foreign = self.client.post(
            reverse('split-settlement-list'), {**base, 'account': other_account.id}, format='json',
        )
        self.assertEqual(foreign.status_code, 400)
        self.assertIn('account', foreign.data)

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
        # Alias de compatibilidad para frontends antiguos (/api/splits/summary/)
        alias = self.client.get(reverse('split-summary-alias'), format='json')
        self.assertEqual(alias.status_code, 200)
        self.assertEqual(alias.data, res.data)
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
            'account': self.account.id,
        }, format='json')

        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('split-group-detail', args=[group.id]), format='json')
        self.assertEqual(res.status_code, 200)
        # 16 = consultas constantes del detalle + 1 de gastos compartidos recurrentes
        self.assertLessEqual(len(queries), 16, [q['sql'] for q in queries])

        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('split-group-summary'), format='json')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(queries), 8, [q['sql'] for q in queries])

        for i in range(10):
            SplitGroup.objects.create(user=self.user, name=f'Extra {i}', currency='USD')
        with CaptureQueriesContext(connection) as queries:
            res = self.client.get(reverse('split-group-list'), format='json')
        self.assertEqual(res.status_code, 200)
        # 9 = consultas constantes del listado + 1 de gastos compartidos recurrentes
        self.assertLessEqual(len(queries), 9, [q['sql'] for q in queries])


class SplitInvitationTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username='owner', email='owner@test.com', password='S3gura#123', first_name='Ana',
        )
        self.guest = User.objects.create_user(
            username='guest', email='guest@test.com', password='S3gura#123', first_name='Luis',
        )
        self.stranger = User.objects.create_user(
            username='stranger', email='stranger@test.com', password='S3gura#123', first_name='Eva',
        )
        self.owner_client = self.client_class()
        self.owner_client.force_authenticate(user=self.owner)
        self.guest_client = self.client_class()
        self.guest_client.force_authenticate(user=self.guest)
        self.stranger_client = self.client_class()
        self.stranger_client.force_authenticate(user=self.stranger)
        res = self.owner_client.post(reverse('split-group-list'), {
            'name': 'Viaje',
            'description': 'Playa',
            'currency': 'USD',
            'my_name': 'Ana',
            'new_members': [{'name': 'Luis'}],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.group_id = res.data['id']
        self.me = next(m for m in res.data['members'] if m['name'] == 'Ana')
        self.placeholder = next(m for m in res.data['members'] if m['name'] == 'Luis')
        self.assertTrue(self.me['is_self'])
        self.assertTrue(self.me['has_account'])
        self.assertFalse(self.placeholder['has_account'])
        # El placeholder tiene el correo de una cuenta existente; se asigna por ORM
        # para que estos tests cubran la invitación explícita (el alta por API ya
        # auto-invita cuando el correo pertenece a una cuenta de Payrole).
        GroupMember.objects.filter(pk=self.placeholder['id']).update(email='guest@test.com')

    def invite(self, email='guest@test.com', client=None):
        return (client or self.owner_client).post(
            f'/api/splits/groups/{self.group_id}/invite/', {'email': email}, format='json',
        )

    def accept(self, invitation_id, client=None):
        return (client or self.guest_client).post(
            reverse('split-invitation-accept', args=[invitation_id]), format='json',
        )

    def test_me_sync_invites_user_to_groups_with_manual_placeholder_email(self):
        # El dueño creó un grupo con el correo del invitado antes de que su
        # cuenta sincronizara el correo real (la invitación no se pudo crear).
        self.guest.email = 'clerk-guest@clerk.payrole.local'
        self.guest.clerk_id = 'clerk_guest'
        self.guest.save(update_fields=['email', 'clerk_id'])
        client = self.client_class()
        client.force_authenticate(user=self.guest)
        res = client.post('/api/accounts/users/me_sync/', {'email': 'guest@test.com'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.email, 'guest@test.com')
        notifs = self.guest_client.get(reverse('notification-list'), format='json').data
        self.assertEqual(len(notifs), 1)
        self.assertEqual(notifs[0]['kind'], 'split_invitation')
        self.assertEqual(notifs[0]['invitation']['group'], self.group_id)
        self.assertEqual(notifs[0]['invitation']['status'], 'pending')

    @override_settings(CLERK_SECRET_KEY='sk_test_dummy')
    def test_invite_resolves_email_through_clerk_when_local_email_is_placeholder(self):
        self.guest.email = 'clerk-guest@clerk.payrole.local'
        self.guest.clerk_id = 'clerk_guest'
        self.guest.save(update_fields=['email', 'clerk_id'])
        fake = mock.Mock(status_code=200)
        fake.json.return_value = [{
            'id': 'clerk_guest',
            'email_addresses': [{'email_address': 'guest@test.com'}],
            'first_name': 'Luis',
            'last_name': '',
        }]
        with mock.patch('accounts.services.requests.get', return_value=fake):
            res = self.invite('guest@test.com')
        self.assertEqual(res.status_code, 201, res.data)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.email, 'guest@test.com')
        notifs = self.guest_client.get(reverse('notification-list'), format='json').data
        self.assertEqual(len(notifs), 1)
        self.assertEqual(notifs[0]['kind'], 'split_invitation')

    def test_create_group_with_existing_account_email_auto_invites(self):
        res = self.owner_client.post(reverse('split-group-list'), {
            'name': 'Nuevo',
            'currency': 'USD',
            'my_name': 'Ana',
            'new_members': [
                {'name': 'Luis', 'email': 'guest@test.com'},
                {'name': 'Luis bis', 'email': 'GUEST@test.com'},
                {'name': 'Sin cuenta', 'email': 'nadie@example.com'},
                {'name': 'Yo misma', 'email': 'owner@test.com'},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        group_id = res.data['id']
        invitations = SplitInvitation.objects.filter(
            group_id=group_id, invited_user=self.guest, status='pending',
        )
        self.assertEqual(invitations.count(), 1)
        invitation = invitations.first()
        self.assertEqual(invitation.member.email.lower(), 'guest@test.com')
        self.assertFalse(
            SplitInvitation.objects.filter(group_id=group_id, invited_user=self.owner).exists()
        )

        self.assertEqual(res.data['invitations_created'][0]['email'], 'guest@test.com')
        self.assertEqual(res.data['unmatched_emails'], ['nadie@example.com'])

        notifs = self.guest_client.get(reverse('notification-list'), format='json').data
        self.assertEqual(len(notifs), 1)
        self.assertEqual(notifs[0]['kind'], 'split_invitation')
        self.assertEqual(notifs[0]['invitation']['group'], group_id)
        self.assertEqual(notifs[0]['invitation']['group_name'], 'Nuevo')
        self.assertIn('Nuevo', notifs[0]['message'])

        # Al aceptar, el invitado queda vinculado al miembro placeholder y ve el grupo
        accepted = self.accept(invitation.id)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(accepted.data['group_id'], group_id)
        detail = self.guest_client.get(
            reverse('split-group-detail', args=[group_id]), format='json',
        )
        self.assertEqual(detail.status_code, 200)
        linked = next(m for m in detail.data['members'] if m['email'].lower() == 'guest@test.com')
        self.assertTrue(linked['has_account'])
        self.assertTrue(linked['is_self'])
        self.assertEqual(
            self.guest_client.get(reverse('split-group-list'), format='json').data['count'], 1,
        )

    def test_add_member_with_existing_account_email_sends_invitation(self):
        res = self.owner_client.post(
            f'/api/splits/groups/{self.group_id}/members/',
            {'name': 'Eva', 'email': 'stranger@test.com'}, format='json',
        )
        self.assertEqual(res.status_code, 201, res.data)
        notifs = self.stranger_client.get(reverse('notification-list'), format='json').data
        self.assertEqual(len(notifs), 1)
        self.assertEqual(notifs[0]['kind'], 'split_invitation')
        self.assertEqual(notifs[0]['invitation']['invited_email'], 'stranger@test.com')
        self.assertEqual(notifs[0]['invitation']['group'], self.group_id)

        # El propio correo del creador no genera invitación
        own = self.owner_client.post(
            f'/api/splits/groups/{self.group_id}/members/',
            {'name': 'Otra', 'email': 'owner@test.com'}, format='json',
        )
        self.assertEqual(own.status_code, 201, own.data)
        self.assertFalse(
            SplitInvitation.objects.filter(group_id=self.group_id, invited_user=self.owner).exists()
        )

    def test_invite_validation_and_notification_creation(self):
        self.assertEqual(self.invite('nadie@test.com').status_code, 400)
        self.assertEqual(self.invite('owner@test.com').status_code, 400)

        res = self.invite()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['status'], 'pending')
        self.assertEqual(res.data['group'], self.group_id)
        self.assertEqual(res.data['invited_email'], 'guest@test.com')
        inv_id = res.data['id']

        dup = self.invite()
        self.assertEqual(dup.status_code, 400)

        # El dueño ve la invitación pendiente y no puede invitar a un miembro ya vinculado
        detail = self.owner_client.get(reverse('split-group-detail', args=[self.group_id]), format='json')
        self.assertEqual(len(detail.data['pending_invitations']), 1)
        self.assertEqual(detail.data['pending_invitations'][0]['email'], 'guest@test.com')

        notifs = self.guest_client.get(reverse('notification-list'), format='json')
        self.assertEqual(notifs.status_code, 200)
        self.assertEqual(len(notifs.data), 1)
        n = notifs.data[0]
        self.assertEqual(n['kind'], 'split_invitation')
        self.assertFalse(n['is_read'])
        self.assertEqual(n['invitation']['id'], inv_id)
        self.assertEqual(n['invitation']['status'], 'pending')
        self.assertEqual(n['invitation']['group'], self.group_id)
        self.assertEqual(n['invitation']['group_name'], 'Viaje')
        self.assertEqual(n['invitation']['invited_by_name'], 'Ana')
        self.assertIn('Ana', n['message'])
        self.assertIn('Viaje', n['message'])

        # El invitado aún no ve el grupo antes de aceptar
        groups = self.guest_client.get(reverse('split-group-list'), format='json')
        self.assertEqual(groups.data['count'], 0)
        self.assertEqual(
            self.guest_client.get(reverse('split-group-detail', args=[self.group_id])).status_code, 404,
        )

    def test_accept_links_placeholder_and_notifies_inviter(self):
        inv_id = self.invite().data['id']
        res = self.accept(inv_id)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['group_id'], self.group_id)
        self.assertEqual(res.data['invitation']['status'], 'accepted')

        # El invitado ahora ve el grupo y conserva el miembro placeholder vinculado
        groups = self.guest_client.get(reverse('split-group-list'), format='json')
        self.assertEqual(groups.data['count'], 1)
        detail = self.guest_client.get(reverse('split-group-detail', args=[self.group_id]), format='json')
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(len(detail.data['members']), 2)
        linked = next(m for m in detail.data['members'] if m['id'] == self.placeholder['id'])
        self.assertTrue(linked['is_self'])
        self.assertTrue(linked['has_account'])
        self.assertEqual(detail.data['summary']['members'][1]['is_self'], True)
        self.assertFalse(detail.data['summary']['members'][0]['is_self'])
        self.assertEqual(detail.data['summary']['my_balance'], 0.0)

        # El dueño ve al miembro vinculado y la notificación de aceptación
        owner_notifs = self.owner_client.get(reverse('notification-list'), format='json').data
        self.assertEqual(len(owner_notifs), 1)
        self.assertEqual(owner_notifs[0]['kind'], 'split_invitation_accepted')
        self.assertIn('Luis', owner_notifs[0]['message'])
        self.assertEqual(owner_notifs[0]['invitation']['status'], 'accepted')

        # Su notificación de invitación queda leída
        guest_notifs = self.guest_client.get(reverse('notification-list'), format='json').data
        self.assertTrue(guest_notifs[0]['is_read'])
        # Aceptar dos veces falla; un extraño no puede aceptar
        self.assertEqual(self.accept(inv_id).status_code, 400)
        self.assertEqual(self.accept(inv_id, client=self.stranger_client).status_code, 404)

        # El dueño no puede invitar a alguien que ya es miembro
        self.assertEqual(self.invite('guest@test.com').status_code, 400)

    def test_shared_expenses_balances_and_permissions(self):
        inv_id = self.invite().data['id']
        self.accept(inv_id)
        detail = self.owner_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data
        linked = next(m for m in detail['members'] if m['id'] == self.placeholder['id'])
        self.assertTrue(linked['has_account'])

        res = self.owner_client.post(reverse('split-expense-list'), {
            'group': self.group_id,
            'description': 'Cena',
            'amount': '100.00',
            'paid_by': self.me['id'],
            'split_method': 'equal',
            'splits': [{'member': self.me['id']}, {'member': linked['id']}],
            'date': timezone.now().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)

        # Cada usuario ve su propio balance
        owner_summary = self.owner_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data['summary']
        guest_summary = self.guest_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data['summary']
        self.assertEqual(owner_summary['my_balance'], 50.0)
        self.assertEqual(guest_summary['my_balance'], -50.0)
        self.assertEqual(guest_summary['my_paid'], 0.0)
        self.assertEqual(guest_summary['my_share'], 50.0)

        owner_global = self.owner_client.get(reverse('split-group-summary'), format='json').data
        guest_global = self.guest_client.get(reverse('split-group-summary'), format='json').data
        self.assertEqual(owner_global['totals_by_currency'][0]['owed_to_me'], 50.0)
        self.assertEqual(guest_global['totals_by_currency'][0]['i_owe'], 50.0)
        self.assertEqual(guest_global['groups_count'], 1)
        self.assertEqual(guest_global['groups'][0]['id'], self.group_id)
        self.assertFalse(guest_global['groups'][0]['is_owner'])

        # El invitado puede registrar pagos y gastos en el grupo compartido
        guest_account = Account.objects.create(
            user=self.guest, name='Cuenta Guest USD', account_type='bank', currency='USD',
            balance=Decimal('200'),
        )
        settle = self.guest_client.post(reverse('split-settlement-list'), {
            'group': self.group_id, 'from_member': linked['id'], 'to_member': self.me['id'],
            'amount': '20.00', 'date': timezone.now().isoformat(),
            'account': guest_account.id,
        }, format='json')
        self.assertEqual(settle.status_code, 201, settle.data)
        guest_account.refresh_from_db()
        self.assertEqual(guest_account.balance, Decimal('180'))
        guest_summary2 = self.guest_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data['summary']
        self.assertEqual(guest_summary2['my_balance'], -30.0)

        # Un extraño no ve nada ni puede escribir
        self.assertEqual(
            self.stranger_client.get(reverse('split-group-detail', args=[self.group_id])).status_code, 404,
        )
        self.assertEqual(self.stranger_client.get(reverse('split-expense-list'), {'group': self.group_id}).data['count'], 0)
        self.assertEqual(
            self.stranger_client.post(reverse('split-settlement-list'), {
                'group': self.group_id, 'from_member': linked['id'], 'to_member': self.me['id'], 'amount': '5.00',
            }, format='json').status_code, 400,
        )
        # El invitado no puede eliminar el grupo (solo su creador)
        self.assertEqual(
            self.guest_client.delete(reverse('split-group-detail', args=[self.group_id])).status_code, 403,
        )

    def test_reject_cancel_and_reinvite(self):
        inv_id = self.invite().data['id']
        res = self.guest_client.post(reverse('split-invitation-reject', args=[inv_id]), format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['invitation']['status'], 'rejected')
        owner_notifs = self.owner_client.get(reverse('notification-list'), format='json').data
        self.assertEqual(owner_notifs[0]['kind'], 'split_invitation_rejected')
        # Sigue sin ver el grupo y el placeholder sigue sin cuenta vinculada
        self.assertEqual(self.guest_client.get(reverse('split-group-list'), format='json').data['count'], 0)
        detail = self.owner_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data
        linked = next(m for m in detail['members'] if m['id'] == self.placeholder['id'])
        self.assertFalse(linked['has_account'])

        # Se puede volver a invitar tras un rechazo y luego cancelar
        inv2 = self.invite()
        self.assertEqual(inv2.status_code, 201, inv2.data)
        inv2_id = inv2.data['id']
        cancel = self.owner_client.post(reverse('split-invitation-cancel', args=[inv2_id]), format='json')
        self.assertEqual(cancel.status_code, 200, cancel.data)
        self.assertEqual(cancel.data['invitation']['status'], 'cancelled')
        self.assertEqual(self.accept(inv2_id).status_code, 400)
        self.assertEqual(self.guest_client.get(reverse('split-group-list'), format='json').data['count'], 0)
        # Otro miembro del grupo también puede cancelar una invitación pendiente
        group = SplitGroup.objects.create(user=self.owner, name='Otro', currency='USD')
        GroupMember.objects.create(group=group, user=self.owner, name='Ana')
        GroupMember.objects.create(group=group, name='Luis', email='guest@test.com')
        self.group_id = group.id
        inv3 = self.invite()
        self.assertEqual(inv3.status_code, 201)
        # el usuario invitado no puede cancelar su propia invitación (solo aceptar/rechazar)
        self.assertEqual(
            self.guest_client.post(reverse('split-invitation-cancel', args=[inv3.data['id']]), format='json').status_code, 404,
        )

    def test_accept_creates_member_with_unique_name_and_marks_read(self):
        res = self.owner_client.post(reverse('split-group-list'), {
            'name': 'Oficina', 'currency': 'USD', 'my_name': 'Ana',
            'new_members': [{'name': 'Luis'}],
        }, format='json')
        self.group_id = res.data['id']
        inv_id = self.invite().data['id']
        # marcar todas como leídas
        mark = self.guest_client.post(reverse('notification-read-all'), {}, format='json')
        self.assertEqual(mark.status_code, 200)
        self.assertEqual(mark.data['updated'], 1)
        self.assertTrue(self.guest_client.get(reverse('notification-list'), format='json').data[0]['is_read'])

        acc = self.accept(inv_id)
        self.assertEqual(acc.status_code, 200, acc.data)
        detail = self.guest_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data
        names = [m['name'] for m in detail['members']]
        self.assertEqual(len(names), 3)
        self.assertIn('Luis (2)', names)
        self.assertIn('Ana', names)
        self.assertIn('Luis', names)
        self_member = next(m for m in detail['members'] if m['is_self'])
        self.assertEqual(self_member['name'], 'Luis (2)')

    def test_member_can_invite_and_remove_restrictions(self):
        # Un miembro aceptado puede invitar a otra cuenta al grupo
        inv_id = self.invite().data['id']
        self.accept(inv_id)
        res = self.guest_client.post(
            f'/api/splits/groups/{self.group_id}/invite/', {'email': 'stranger@test.com'}, format='json',
        )
        self.assertEqual(res.status_code, 201, res.data)
        # El extraño acepta y ya es miembro
        acc = self.stranger_client.post(reverse('split-invitation-accept', args=[res.data['id']]), format='json')
        self.assertEqual(acc.status_code, 200, acc.data)
        detail = self.stranger_client.get(reverse('split-group-detail', args=[self.group_id]), format='json').data
        self.assertEqual(len(detail['members']), 3)
        # El invitado no puede quitarse a sí mismo; el creador no puede quitarse
        my_member = next(m for m in detail['members'] if m['is_self'])
        self.assertEqual(
            self.stranger_client.delete(f'/api/splits/groups/{self.group_id}/members/{my_member["id"]}/').status_code, 400,
        )
        self.assertEqual(
            self.owner_client.delete(f'/api/splits/groups/{self.group_id}/members/{self.me["id"]}/').status_code, 400,
        )
        # El creador puede quitar a un miembro vinculado sin actividad
        self.assertEqual(
            self.owner_client.delete(f'/api/splits/groups/{self.group_id}/members/{my_member["id"]}/').status_code, 204,
        )
        self.assertEqual(self.stranger_client.get(reverse('split-group-list'), format='json').data['count'], 0)


@override_settings(TELEGRAM_BOT_TOKEN='123456:TEST')
class SplitRecurringAndNotificationTests(APITestCase):
    def setUp(self):
        from accounts.models import Account
        from splits.models import GroupMember, SplitGroup
        self.user = User.objects.create_user(
            username='splitrec', email='splitrec@test.com', password='S3gura#123', first_name='Carlos'
        )
        self.other = User.objects.create_user(
            username='splitana', email='splitana@test.com', password='S3gura#123', first_name='Ana'
        )
        self.other.telegram_chat_id = 348742582
        self.other.save(update_fields=['telegram_chat_id'])
        self.account = Account.objects.create(
            user=self.user, name='Banco', account_type='bank', currency='USD',
            balance=Decimal('1000'), is_default=True,
        )
        self.other_account = Account.objects.create(
            user=self.other, name='Banco Ana', account_type='bank', currency='USD',
            balance=Decimal('500'), is_default=True,
        )
        self.group = SplitGroup.objects.create(user=self.user, name='Casa', currency='USD')
        self.me = GroupMember.objects.create(
            group=self.group, name='Carlos', is_self=True, user=self.user,
        )
        self.ana = GroupMember.objects.create(
            group=self.group, name='Ana', user=self.other, email='splitana@test.com',
        )
        self.client.force_authenticate(user=self.user)
        self.today = timezone.localdate()

    def _payload(self, **overrides):
        from django.utils import timezone as tz
        payload = {
            'group': self.group.id,
            'description': 'Alquiler',
            'amount': '100.00',
            'paid_by': self.me.id,
            'split_method': 'equal',
            'splits': [{'member': self.me.id}, {'member': self.ana.id}],
            'date': tz.now().isoformat(),
            'notes': '',
        }
        payload.update(overrides)
        return payload

    def test_create_expense_with_recurring_notifies_debtor(self):
        from splits.models import Notification, RecurringSplitExpense
        from transactions.recurring import next_occurrence
        with mock.patch('reminders.telegram.telegram_api', return_value={'ok': True}) as tg:
            res = self.client.post('/api/splits/expenses/', self._payload(
                recurring_frequency='monthly',
            ), format='json')
        self.assertEqual(res.status_code, 201, res.data)

        recurring = RecurringSplitExpense.objects.get(group=self.group)
        self.assertEqual(recurring.frequency, 'monthly')
        self.assertEqual(recurring.next_date, next_occurrence(self.today, 'monthly'))
        self.assertEqual(recurring.created_by_id, self.user.id)

        detail = self.client.get(f'/api/splits/groups/{self.group.id}/', format='json').data
        by_name = {m['name']: m['balance'] for m in detail['summary']['members']}
        self.assertEqual(by_name['Carlos'], 50.0)
        self.assertEqual(by_name['Ana'], -50.0)

        note = Notification.objects.get(user=self.other)
        self.assertEqual(note.kind, 'split_expense')
        self.assertIn('Carlos', note.message)
        self.assertIn('USD 50.00', note.message)
        self.assertEqual(Notification.objects.filter(user=self.user, kind='split_expense').count(), 0)
        self.assertTrue(tg.called)
        sent_text = tg.call_args.args[1]['text']
        self.assertIn('-(USD 50.00)', sent_text)
        self.assertEqual(tg.call_args.args[1]['chat_id'], 348742582)

    def test_due_recurring_accumulates_in_group_and_account(self):
        from splits.models import Notification, RecurringSplitExpense, SplitExpense
        from splits.services import process_due_recurring_split_expenses
        old_date = self.today - timedelta(days=45)
        recurring = RecurringSplitExpense.objects.create(
            group=self.group, description='Internet', amount=Decimal('100'),
            paid_by=self.me, split_method='equal',
            splits=[{'member': self.me.id, 'value': '1'}, {'member': self.ana.id, 'value': '1'}],
            frequency='monthly', next_date=old_date, created_by=self.user,
        )
        with mock.patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            first = process_due_recurring_split_expenses(group=self.group, today=self.today)
            second = process_due_recurring_split_expenses(group=self.group, today=self.today)
        self.assertEqual(first, 2)
        self.assertEqual(second, 0)
        self.assertEqual(SplitExpense.objects.filter(group=self.group).count(), 2)
        self.assertEqual(Notification.objects.filter(user=self.other, kind='split_expense').count(), 2)
        recurring.refresh_from_db()
        self.assertGreater(recurring.next_date, self.today)
        detail = self.client.get(f'/api/splits/groups/{self.group.id}/', format='json').data
        by_name = {m['name']: m['balance'] for m in detail['summary']['members']}
        self.assertEqual(detail['summary']['total_spent'], 200.0)
        self.assertEqual(by_name['Carlos'], 100.0)
        self.assertEqual(by_name['Ana'], -100.0)

    def test_delete_expense_and_settlement_clears_balance(self):
        from splits.models import ExpenseShare
        res = self.client.post('/api/splits/expenses/', self._payload(), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        expense_id = res.data['id']
        deleted = self.client.delete(f'/api/splits/expenses/{expense_id}/')
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(ExpenseShare.objects.filter(expense_id=expense_id).exists())

        # Gasto nuevo y liquidación desde la cuenta: el saldo negativo desaparece
        res = self.client.post('/api/splits/expenses/', self._payload(), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        settle = self.client.post('/api/splits/settlements/', {
            'group': self.group.id, 'from_member': self.ana.id, 'to_member': self.me.id,
            'amount': '50.00', 'date': timezone.now().isoformat(), 'notes': '',
            'account': self.account.id,
        }, format='json')
        self.assertEqual(settle.status_code, 201, settle.data)
        self.account.refresh_from_db()
        # Ana le paga a Carlos: se suma a la cuenta de Carlos (1000 + 50)
        self.assertEqual(self.account.balance, Decimal('1050'))
        detail = self.client.get(f'/api/splits/groups/{self.group.id}/', format='json').data
        by_name = {m['name']: m['balance'] for m in detail['summary']['members']}
        self.assertEqual(by_name['Ana'], 0.0)
        self.assertEqual(by_name['Carlos'], 0.0)

    def test_settlement_direction_and_direct_payment_checklist(self):
        from splits.models import SplitSettlement
        from transactions.models import Transaction
        # Gasto de 100 pagado por Ana: Carlos le debe 50. Carlos paga 30 a Ana ->
        # se RESTA de la cuenta de Carlos.
        self.client.post('/api/splits/expenses/', self._payload(paid_by=self.ana.id), format='json')
        pay = self.client.post('/api/splits/settlements/', {
            'group': self.group.id, 'from_member': self.me.id, 'to_member': self.ana.id,
            'amount': '30.00', 'date': timezone.now().isoformat(), 'notes': '',
            'account': self.account.id, 'direct_payment': False,
        }, format='json')
        self.assertEqual(pay.status_code, 201, pay.data)
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('970'))
        tx = Transaction.objects.get(user=self.user, description__startswith='Pago compartido')
        self.assertEqual(tx.transaction_type, 'expense')
        self.assertEqual(tx.amount, Decimal('30'))
        detail = self.client.get(f'/api/splits/groups/{self.group.id}/', format='json').data
        by_name = {m['name']: m['balance'] for m in detail['summary']['members']}
        self.assertEqual(by_name['Carlos'], -20.0)
        self.assertEqual(by_name['Ana'], 20.0)

        # Pago directo: no requiere cuenta ni mueve saldos
        before_tx = Transaction.objects.filter(user=self.user).count()
        direct = self.client.post('/api/splits/settlements/', {
            'group': self.group.id, 'from_member': self.me.id, 'to_member': self.ana.id,
            'amount': '20.00', 'date': timezone.now().isoformat(), 'notes': 'efectivo',
            'direct_payment': True,
        }, format='json')
        self.assertEqual(direct.status_code, 201, direct.data)
        self.assertTrue(direct.data['direct_payment'])
        self.assertIsNone(direct.data['account'])
        self.account.refresh_from_db()
        self.assertEqual(self.account.balance, Decimal('970'))
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), before_tx)
        self.assertTrue(SplitSettlement.objects.filter(pk=direct.data['id'], direct_payment=True).exists())

        detail = self.client.get(f'/api/splits/groups/{self.group.id}/', format='json').data
        by_name = {m['name']: m['balance'] for m in detail['summary']['members']}
        self.assertEqual(by_name['Carlos'], 0.0)
        self.assertEqual(by_name['Ana'], 0.0)

    def test_only_linked_debtors_get_notification(self):
        from splits.models import GroupMember, Notification
        placeholder = GroupMember.objects.create(group=self.group, name='Luis')
        res = self.client.post('/api/splits/expenses/', self._payload(
            splits=[{'member': self.me.id}, {'member': self.ana.id}, {'member': placeholder.id}],
        ), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Notification.objects.filter(kind='split_expense').count(), 1)
        self.assertTrue(Notification.objects.filter(user=self.other, kind='split_expense').exists())
