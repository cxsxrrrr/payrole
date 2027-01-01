from datetime import datetime, time
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP

from django.db import transaction
from django.db.models import Count, DecimalField, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from accounts.models import User
from accounts.services import resolve_user_by_email

from .models import (
    ExpenseShare, GroupMember, Notification, RecurringSplitExpense,
    SplitExpense, SplitGroup, SplitInvitation, SplitSettlement,
)

TWOPLACES = Decimal('0.01')
ZERO = Decimal('0.00')
DEC_FIELD = DecimalField(max_digits=18, decimal_places=2)


def _money(value):
    return float(Decimal(value or 0).quantize(TWOPLACES, rounding=ROUND_HALF_UP))


def allocate_amount(amount, weights):
    """Reparte `amount` (2 decimales) proporcionalmente a `weights` sin perder centavos.
    Usa el método del mayor resto: la suma de las partes es exactamente `amount`."""
    amount = Decimal(amount).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    weights = [Decimal(str(w)) for w in weights]
    total_weight = sum(weights)
    if total_weight <= 0:
        raise ValueError('La suma de las partes debe ser mayor que cero.')
    raw = [amount * w / total_weight for w in weights]
    floors = [r.quantize(TWOPLACES, rounding=ROUND_DOWN) for r in raw]
    remainder = amount - sum(floors)
    cents = int((remainder / TWOPLACES).to_integral_value(rounding=ROUND_HALF_UP))
    order = sorted(range(len(raw)), key=lambda i: (raw[i] - floors[i], -i), reverse=True)
    for i in range(cents):
        floors[order[i % len(order)]] += TWOPLACES
    return floors


def compute_shares(amount, method, entries):
    """Calcula las participaciones (member, amount, weight) de un gasto.
    `entries` es una lista de tuplas (miembro, valor) donde el valor significa:
    - equal: se ignora (todos participan en partes iguales)
    - exact: monto aportado por cada miembro (debe sumar el total)
    - percentage: porcentaje (debe sumar 100)
    - shares: número de partes/peso (mayor que cero)"""
    amount = Decimal(amount).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    if amount <= ZERO:
        raise ValueError('El monto del gasto debe ser mayor que cero.')
    if not entries:
        raise ValueError('Debes indicar al menos un participante.')

    if method == 'equal':
        amounts = allocate_amount(amount, [1] * len(entries))
        return [
            {'member': member, 'amount': share, 'weight': Decimal('1')}
            for (member, _value), share in zip(entries, amounts)
        ]

    if method == 'exact':
        clean = []
        total = ZERO
        for member, value in entries:
            val = Decimal(str(value)).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
            if val < ZERO:
                raise ValueError('Los montos exactos no pueden ser negativos.')
            if val > ZERO:
                clean.append((member, val))
                total += val
        if total != amount:
            raise ValueError('La suma de los montos exactos debe ser igual al total del gasto.')
        if not clean:
            raise ValueError('Debes indicar al menos un participante.')
        return [{'member': m, 'amount': v, 'weight': v} for m, v in clean]

    if method == 'percentage':
        clean = []
        total = Decimal('0')
        for member, value in entries:
            val = Decimal(str(value)).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
            if val < ZERO:
                raise ValueError('Los porcentajes no pueden ser negativos.')
            if val > ZERO:
                clean.append((member, val))
                total += val
        if abs(total - Decimal('100')) > Decimal('0.01'):
            raise ValueError('Los porcentajes deben sumar 100 %.')
        if not clean:
            raise ValueError('Debes indicar al menos un participante.')
        amounts = allocate_amount(amount, [v for _, v in clean])
        return [
            {'member': member, 'amount': share, 'weight': value}
            for (member, value), share in zip(clean, amounts)
        ]

    if method == 'shares':
        clean = []
        for member, value in entries:
            val = Decimal(str(value))
            if val < 0:
                raise ValueError('Las partes no pueden ser negativas.')
            if val > 0:
                clean.append((member, val))
        if not clean:
            raise ValueError('Debes indicar al menos una parte mayor que cero.')
        amounts = allocate_amount(amount, [v for _, v in clean])
        return [
            {'member': member, 'amount': share, 'weight': value.quantize(Decimal('0.0001'))}
            for (member, value), share in zip(clean, amounts)
        ]

    raise ValueError('Método de reparto inválido.')


def _balances_from_rows(members, share_rows, paid_rows, sent_rows, received_rows):
    balances = {m.id: ZERO for m in members}
    paid = {row['paid_by_id']: row['total'] for row in paid_rows}
    shares = {row['member_id']: row['total'] for row in share_rows}
    for member_id, total in paid.items():
        balances[member_id] = balances.get(member_id, ZERO) + total
    for member_id, total in shares.items():
        balances[member_id] = balances.get(member_id, ZERO) - total
    for row in sent_rows:
        balances[row['from_member_id']] = balances.get(row['from_member_id'], ZERO) + row['total']
    for row in received_rows:
        balances[row['to_member_id']] = balances.get(row['to_member_id'], ZERO) - row['total']
    return balances, paid, shares


def settlement_suggestions(members, balances):
    """Sugiere el mínimo de transferencias posibles para saldar el grupo (algoritmo voraz)."""
    by_id = {m.id: m for m in members}
    debtors = [
        {'id': mid, 'amount': -bal}
        for mid, bal in balances.items() if bal < -TWOPLACES / 2
    ]
    creditors = [
        {'id': mid, 'amount': bal}
        for mid, bal in balances.items() if bal > TWOPLACES / 2
    ]
    debtors.sort(key=lambda x: (-x['amount'], x['id']))
    creditors.sort(key=lambda x: (-x['amount'], x['id']))

    suggestions = []
    i = j = 0
    while i < len(debtors) and j < len(creditors):
        debtor = debtors[i]
        creditor = creditors[j]
        amount = min(debtor['amount'], creditor['amount'])
        if amount > 0:
            suggestions.append({
                'from_member': debtor['id'],
                'from_name': by_id[debtor['id']].name,
                'to_member': creditor['id'],
                'to_name': by_id[creditor['id']].name,
                'amount': amount.quantize(TWOPLACES),
            })
        debtor['amount'] -= amount
        creditor['amount'] -= amount
        if debtor['amount'] <= TWOPLACES / 2:
            i += 1
        if creditor['amount'] <= TWOPLACES / 2:
            j += 1
    return suggestions


# ─────────────────────────── Membresía y usuarios ───────────────────────────

def user_in_group(group, user):
    """True si `user` es el creador o un miembro vinculado del grupo."""
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if group.user_id == user.id:
        return True
    if not group.pk:
        return False
    return GroupMember.objects.filter(group_id=group.pk, user_id=user.id).exists()


def member_is_self(member, group, user):
    """El miembro representa al usuario `user` (cuenta vinculada o dueño legado)."""
    if user is not None:
        if member.user_id is not None:
            return member.user_id == user.id
        return bool(member.is_self and group.user_id == user.id)
    return bool(member.is_self)


def resolve_self_member(group, user):
    """Miembro que representa a `user` dentro del grupo."""
    members = list(group.members.all())
    if user is not None:
        for member in members:
            if member.user_id == user.id:
                return member
        if group.user_id == user.id:
            for member in members:
                if member.is_self and member.user_id is None:
                    return member
        return None
    return next((m for m in members if m.is_self), None)


def visible_groups(user):
    """Grupos que el usuario puede ver: los que creó y aquellos donde es miembro aceptado."""
    return SplitGroup.objects.filter(Q(user=user) | Q(members__user=user)).distinct()


def user_display_name(user):
    if user is None:
        return 'Alguien'
    full = (user.get_full_name() or '').strip()
    if full:
        return full
    if (user.first_name or '').strip():
        return user.first_name.strip()
    if user.email:
        return user.email
    return user.username or 'Usuario'


def member_name_for_user(user, group):
    """Nombre legible y único dentro del grupo para un miembro vinculado a una cuenta."""
    base = (user.first_name or '').strip()
    if not base and user.email:
        base = user.email.split('@', 1)[0]
    if not base:
        base = user.username or 'Usuario'
    base = base[:100]
    name = base
    counter = 2
    while GroupMember.objects.filter(group=group, name__iexact=name).exists():
        suffix = f' ({counter})'
        name = base[: 100 - len(suffix)] + suffix
        counter += 1
    return name


def invite_member_account(group, invited_by, member):
    """Si el correo del miembro pertenece a una cuenta de Payrole (distinta del
    creador y que aún no está en el grupo), crea la invitación pendiente y su
    notificación. Devuelve la invitación creada o None.

    Se usa al crear un grupo o al añadir un miembro manual con correo, para que
    poner el correo de una cuenta existente notifique igual que «Invitar por correo».
    """
    email = (member.email or '').strip().lower()
    if not email or invited_by is None:
        return None
    target = resolve_user_by_email(email)
    if target is None or target.id == invited_by.id:
        return None
    if group.user_id == target.id or group.members.filter(user_id=target.id).exists():
        return None
    if SplitInvitation.objects.filter(
        group=group, invited_user=target, status='pending',
    ).exists():
        return None
    invitation = SplitInvitation.objects.create(
        group=group,
        invited_by=invited_by,
        invited_user=target,
        member=member,
    )
    Notification.objects.create(
        user=target,
        kind='split_invitation',
        title='Invitación a gastos compartidos',
        message=f'{user_display_name(invited_by)} te invitó al grupo «{group.name}».',
        invitation=invitation,
    )
    return invitation


def invite_placeholders_for_user(user):
    """Envía invitaciones pendientes por grupos donde el correo del usuario
    quedó como miembro manual (sin cuenta) antes de que su correo se sincronizara.
    """
    email = (user.email or '').strip()
    if not email:
        return 0
    created = 0
    members = (
        GroupMember.objects.filter(user__isnull=True, email__iexact=email)
        .select_related('group')
    )
    for member in members:
        group = member.group
        if group.user_id == user.id:
            continue
        if invite_member_account(group, group.user, member) is not None:
            created += 1
    return created


def group_summary(group, user=None):
    """Saldos, sugerencias y estadísticas de un grupo con consultas agregadas (sin N+1).
    `user` permite calcular "mi" balance desde la perspectiva de cualquier miembro."""
    members = list(group.members.all())
    share_rows = list(
        ExpenseShare.objects.filter(expense__group=group)
        .values('member_id').annotate(total=Sum('amount'))
    )
    paid_rows = list(
        SplitExpense.objects.filter(group=group)
        .values('paid_by_id').annotate(total=Sum('amount'))
    )
    sent_rows = list(
        SplitSettlement.objects.filter(group=group)
        .values('from_member_id').annotate(total=Sum('amount'))
    )
    received_rows = list(
        SplitSettlement.objects.filter(group=group)
        .values('to_member_id').annotate(total=Sum('amount'))
    )
    balances, paid, shares = _balances_from_rows(
        members, share_rows, paid_rows, sent_rows, received_rows
    )
    stats = SplitExpense.objects.filter(group=group).aggregate(
        total_spent=Coalesce(Sum('amount'), ZERO, output_field=DEC_FIELD),
        expenses_count=Count('id'),
    )
    settlements_count = SplitSettlement.objects.filter(group=group).count()

    self_member = resolve_self_member(group, user)
    self_id = self_member.id if self_member else None
    suggestions = settlement_suggestions(members, balances)

    return {
        'currency': group.currency,
        'total_spent': _money(stats['total_spent']),
        'expenses_count': stats['expenses_count'],
        'settlements_count': settlements_count,
        'my_balance': _money(balances.get(self_id, ZERO)) if self_id else 0.0,
        'my_paid': _money(paid.get(self_id, ZERO)) if self_id else 0.0,
        'my_share': _money(shares.get(self_id, ZERO)) if self_id else 0.0,
        'members': [
            {
                'id': m.id,
                'name': m.name,
                'email': m.email,
                'is_self': member_is_self(m, group, user),
                'has_account': bool(m.user_id),
                'balance': _money(balances.get(m.id, ZERO)),
            }
            for m in members
        ],
        'suggestions': [
            {
                'from_member': s['from_member'],
                'from_name': s['from_name'],
                'to_member': s['to_member'],
                'to_name': s['to_name'],
                'amount': _money(s['amount']),
            }
            for s in suggestions
        ],
    }


def self_balances_by_group(user):
    """{'group_id': {'my_paid', 'my_share', 'my_balance'}} en 4 consultas agregadas.
    Considera tanto grupos propios como grupos compartidos donde el usuario es miembro."""
    groups_qs = visible_groups(user)
    own_member = lambda prefix: (  # noqa: E731
        Q(**{f'{prefix}__user': user})
        | Q(**{f'{prefix}__is_self': True, f'{prefix}__user__isnull': True, 'group__user': user})
    )
    paid = {
        row['group_id']: row['total']
        for row in SplitExpense.objects.filter(group__in=groups_qs)
        .filter(own_member('paid_by'))
        .values('group_id').annotate(total=Sum('amount'))
    }
    shares = {
        row['expense__group_id']: row['total']
        for row in ExpenseShare.objects.filter(expense__group__in=groups_qs)
        .filter(
            Q(member__user=user)
            | Q(member__is_self=True, member__user__isnull=True, expense__group__user=user)
        )
        .values('expense__group_id').annotate(total=Sum('amount'))
    }
    sent = {
        row['group_id']: row['total']
        for row in SplitSettlement.objects.filter(group__in=groups_qs)
        .filter(own_member('from_member'))
        .values('group_id').annotate(total=Sum('amount'))
    }
    received = {
        row['group_id']: row['total']
        for row in SplitSettlement.objects.filter(group__in=groups_qs)
        .filter(own_member('to_member'))
        .values('group_id').annotate(total=Sum('amount'))
    }
    ids = set(paid) | set(shares) | set(sent) | set(received)
    return {
        gid: {
            'my_paid': paid.get(gid, ZERO),
            'my_share': shares.get(gid, ZERO),
            'my_balance': paid.get(gid, ZERO) - shares.get(gid, ZERO) + sent.get(gid, ZERO) - received.get(gid, ZERO),
        }
        for gid in ids
    }


def global_summary(user):
    """Resumen global de todos los grupos visibles para el usuario (constante en consultas)."""
    groups = list(
        visible_groups(user).order_by('-updated_at', '-id')
        .only('id', 'name', 'description', 'currency', 'updated_at', 'user_id')
    )
    group_ids = [g.id for g in groups]
    balances_map = self_balances_by_group(user)
    member_counts = {
        row['group_id']: row['count']
        for row in GroupMember.objects.filter(group_id__in=group_ids)
        .values('group_id').annotate(count=Count('id'))
    }
    expense_stats = {
        row['group_id']: row
        for row in SplitExpense.objects.filter(group_id__in=group_ids)
        .values('group_id').annotate(total=Sum('amount'), count=Count('id'))
    }

    currencies = sorted({g.currency for g in groups})
    totals = {cur: {'owed_to_me': ZERO, 'i_owe': ZERO} for cur in currencies}
    groups_data = []
    for group in groups:
        bal = balances_map.get(group.id, {}).get('my_balance', ZERO)
        if bal > 0:
            totals[group.currency]['owed_to_me'] += bal
        elif bal < 0:
            totals[group.currency]['i_owe'] += -bal
        stats = expense_stats.get(group.id) or {}
        groups_data.append({
            'id': group.id,
            'name': group.name,
            'description': group.description,
            'currency': group.currency,
            'member_count': member_counts.get(group.id, 0),
            'expenses_count': stats.get('count', 0),
            'total_spent': _money(stats.get('total')),
            'my_balance': _money(bal),
            'is_owner': group.user_id == user.id,
        })

    return {
        'groups_count': len(groups_data),
        # Totales separados por moneda (no se mezclan USD, VES, EUR…)
        'totals_by_currency': [
            {
                'currency': cur,
                'owed_to_me': _money(totals[cur]['owed_to_me']),
                'i_owe': _money(totals[cur]['i_owe']),
                'net_balance': _money(totals[cur]['owed_to_me'] - totals[cur]['i_owe']),
            }
            for cur in currencies
        ],
        'groups': groups_data,
    }


# ─────────────────────────── Pagos (liquidaciones) ───────────────────────────

def settlement_description(settlement):
    group = settlement.group
    return (
        f'Pago compartido: {settlement.from_member.name} → '
        f'{settlement.to_member.name} · {group.name}'
    )[:255]


def _settlement_category(user, transaction_type='expense'):
    from transactions.models import Category
    color = '#35e6a8' if transaction_type == 'income' else '#8b5cf6'
    category, _ = Category.objects.get_or_create(
        user=user,
        name='Gastos compartidos',
        transaction_type=transaction_type,
        defaults={'color': color, 'is_default': True},
    )
    return category


def _settlement_transaction_type(settlement):
    """Si el usuario registra que le pagaron, suma a su cuenta; si él paga, resta."""
    actor = settlement.created_by
    receiving = (
        member_is_self(settlement.to_member, settlement.group, actor)
        and not member_is_self(settlement.from_member, settlement.group, actor)
    )
    return 'income' if receiving else 'expense'


def create_settlement_transaction(settlement):
    """Registra el movimiento del pago en la cuenta elegida.

    - Si el usuario recibe el pago (la otra persona le paga): suma a su saldo.
    - Si el usuario paga: resta de su saldo.
    - Si es un pago directo entre miembros: no toca cuentas.
    """
    from transactions.models import Transaction
    from transactions.services import adjust_after_create

    account = settlement.account
    if settlement.direct_payment or account is None:
        return None
    tx_type = _settlement_transaction_type(settlement)
    tx = Transaction.objects.create(
        user=account.user,
        account=account,
        category=_settlement_category(account.user, tx_type),
        transaction_type=tx_type,
        amount=settlement.amount,
        description=settlement_description(settlement),
        date=settlement.date,
        status='completed',
    )
    adjust_after_create(tx)
    settlement.transaction = tx
    settlement.save(update_fields=['transaction'])
    return tx


def sync_settlement_transaction(settlement, old_account=None, old_amount=None):
    """Actualiza el movimiento contable cuando cambia un pago registrado."""
    tx = settlement.transaction
    if settlement.direct_payment or settlement.account is None:
        if tx is not None:
            from transactions.services import adjust_after_delete

            adjust_after_delete(tx)
            settlement.transaction = None
            settlement.save(update_fields=['transaction'])
            tx.delete()
        return None
    if tx is None:
        return create_settlement_transaction(settlement)
    from transactions.services import adjust_after_update

    previous_account = old_account or tx.account
    previous_amount = old_amount if old_amount is not None else tx.amount
    previous_status = tx.status
    previous_type = tx.transaction_type
    new_type = _settlement_transaction_type(settlement)
    tx.account = settlement.account
    tx.user = settlement.account.user
    tx.amount = settlement.amount
    tx.date = settlement.date
    tx.description = settlement_description(settlement)
    tx.transaction_type = new_type
    tx.category = _settlement_category(settlement.account.user, new_type)
    tx.save()
    adjust_after_update(tx, previous_account, previous_amount, previous_status, previous_type)
    return tx


def delete_split_settlement(settlement):
    """Elimina el pago y revierte su efecto en la cuenta y en las transacciones."""
    from transactions.services import adjust_after_delete

    tx = settlement.transaction
    if tx is not None:
        adjust_after_delete(tx)
        settlement.transaction = None
        settlement.save(update_fields=['transaction'])
        tx.delete()
    settlement.delete()


# ─────────────────────────── Gastos recurrentes ───────────────────────────

def create_split_expense_from_recurring(recurring, occurrence_date):
    """Crea el gasto compartido de una ocurrencia y lo acumula en el grupo."""
    members = {m.id: m for m in recurring.group.members.all()}
    entries = []
    for item in (recurring.splits or []):
        try:
            member_id = int(item.get('member'))
        except (TypeError, ValueError):
            continue
        member = members.get(member_id)
        if member is None:
            continue
        value = item.get('value', '1')
        entries.append((member, Decimal(str(value if value not in (None, '') else '1'))))
    if not entries:
        return None
    computed = compute_shares(recurring.amount, recurring.split_method, entries)
    when = timezone.make_aware(datetime.combine(occurrence_date, time(12, 0)))
    with transaction.atomic():
        expense = SplitExpense.objects.create(
            group=recurring.group,
            description=recurring.description,
            amount=recurring.amount,
            currency=recurring.group.currency,
            paid_by=recurring.paid_by,
            date=when,
            split_method=recurring.split_method,
            notes=recurring.notes,
            created_by=recurring.created_by,
        )
        ExpenseShare.objects.bulk_create([
            ExpenseShare(
                expense=expense,
                member=item['member'],
                amount=item['amount'],
                weight=item['weight'],
            )
            for item in computed
        ])
    return expense


def process_due_recurring_split_expenses(user=None, group=None, today=None):
    """Genera los gastos compartidos recurrentes vencidos (idempotente).

    Cada ocurrencia se registra como un SplitExpense nuevo, por lo que los
    gastos y saldos del grupo se van acumulando. Devuelve cuántos creó.
    """
    from transactions.recurring import next_occurrence

    today = today or timezone.localdate()
    queryset = RecurringSplitExpense.objects.filter(status='active', next_date__lte=today)
    if group is not None:
        queryset = queryset.filter(group=group)
    elif user is not None:
        queryset = queryset.filter(group__in=visible_groups(user))
    candidate_ids = list(queryset.values_list('pk', flat=True))
    if not candidate_ids:
        return 0

    created = 0
    for pk in candidate_ids:
        new_expenses = []
        with transaction.atomic():
            recurring = (
                RecurringSplitExpense.objects.select_for_update()
                .select_related('group', 'paid_by', 'created_by')
                .filter(pk=pk, status='active')
                .first()
            )
            if recurring is None or recurring.next_date > today:
                continue
            occurrences = 0
            while recurring.next_date <= today and occurrences < 24 and created < 500:
                try:
                    expense = create_split_expense_from_recurring(recurring, recurring.next_date)
                except (ValueError, ArithmeticError):
                    break
                if expense is None:
                    break
                new_expenses.append(expense)
                recurring.next_date = next_occurrence(recurring.next_date, recurring.frequency)
                occurrences += 1
                created += 1
            if occurrences:
                recurring.save(update_fields=['next_date', 'updated_at'])
        for expense in new_expenses:
            notify_split_expense_debtors(expense)
        if created >= 500:
            break
    return created


def notify_split_expense_debtors(expense):
    """Crea notificaciones en la app y por Telegram a los miembros que deben pagar."""
    from html import escape

    from reminders.telegram import send_telegram_html

    group = expense.group
    payer = expense.paid_by
    shares = list(expense.shares.select_related('member__user').all())
    for share in shares:
        member = share.member
        user = member.user
        if user is None or member.id == expense.paid_by_id:
            continue
        amount = Decimal(share.amount or 0).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
        if amount <= 0:
            continue
        amount_plain = f'{amount:,.2f}'
        message = (
            f'{payer.name} registró "{expense.description}" en el grupo "{group.name}". '
            f'Te corresponde pagar {expense.currency} {amount_plain}.'
        )
        Notification.objects.create(
            user=user,
            kind='split_expense',
            title='Tienes un gasto compartido por pagar',
            message=message[:400],
        )
        html_text = (
            '💸 <b>Gasto compartido en Payrole</b>\n'
            f'<b>{escape(group.name)}</b> · {escape(expense.description)}\n'
            f'Pagó: {escape(payer.name)}\n'
            f'Tu parte: <b>-({escape(expense.currency)} {amount_plain})</b>\n'
            'Entra a Payrole → Compartidos para revisar y registrar tu pago.'
        )
        send_telegram_html(user, html_text)
