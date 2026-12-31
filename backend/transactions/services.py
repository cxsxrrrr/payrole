from decimal import Decimal

from django.db import transaction as db_transaction
from django.db.models import Q, Sum, F, Value, DecimalField, ExpressionWrapper, OuterRef, Subquery
from django.db.models.functions import Coalesce


def partial_sum(transaction):
    from .models import PartialPayment
    return (
        PartialPayment.objects.filter(transaction=transaction).aggregate(
            t=Coalesce(Sum('amount'), Value(Decimal('0')), output_field=DecimalField(max_digits=18, decimal_places=8))
        )['t']
    )


def balance_impact_tx(transaction, amount=None, status=None, tx_type=None):
    """Impacto que una transacción debe tener sobre el saldo de la cuenta.
    - completed  → ± monto total (+ ingreso / − gasto)
    - pending    → ± abonos parciales realizados
    - cancelled  → 0
    """
    amount = transaction.amount if amount is None else Decimal(str(amount))
    status = transaction.status if status is None else status
    tx_type = transaction.transaction_type if tx_type is None else tx_type
    sign = Decimal('1') if tx_type == 'income' else Decimal('-1')
    if status == 'cancelled':
        return Decimal('0')
    if status == 'completed':
        return sign * amount
    paid = partial_sum(transaction)
    return sign * min(paid, amount)


def apply_delta(account, delta):
    if delta == 0:
        return
    account.balance = F('balance') + delta
    account.save(update_fields=['balance'])


def adjust_after_create(transaction):
    apply_delta(transaction.account, balance_impact_tx(transaction))


def adjust_after_update(transaction, old_account, old_amount, old_status, old_type):
    """Revierte el impacto anterior y aplica el nuevo, incluso si cambia la cuenta o el tipo."""
    old_impact = balance_impact_tx(
        transaction, amount=old_amount, status=old_status, tx_type=old_type,
    )
    new_impact = balance_impact_tx(transaction)
    if old_account is not None and old_account.pk != transaction.account_id:
        apply_delta(old_account, -old_impact)
        apply_delta(transaction.account, new_impact)
    else:
        apply_delta(transaction.account, new_impact - old_impact)


def adjust_after_delete(transaction):
    apply_delta(transaction.account, -balance_impact_tx(transaction))


def pending_queryset(user, account=None):
    """Transacciones pendientes con su monto realmente restante (descontando abonos)."""
    from .models import Transaction
    qs = Transaction.objects.filter(user=user, status='pending')
    if account is not None:
        qs = qs.filter(account=account)
    return qs.annotate(
        paid=Coalesce(
            Sum('partial_payments__amount'),
            Value(Decimal('0')),
            output_field=DecimalField(max_digits=18, decimal_places=8),
        )
    ).annotate(
        remaining=ExpressionWrapper(
            F('amount') - F('paid'),
            output_field=DecimalField(max_digits=18, decimal_places=8),
        )
    )


def pending_totals(account):
    """Pendientes (restantes) de una cuenta: {'pending_in': decimal, 'pending_out': decimal}."""
    qs = pending_queryset(account.user, account=account)
    result = qs.aggregate(
        pending_in=Coalesce(
            Sum('remaining', filter=Q(transaction_type='income')),
            Value(Decimal('0')),
            output_field=DecimalField(max_digits=18, decimal_places=8),
        ),
        pending_out=Coalesce(
            Sum('remaining', filter=Q(transaction_type='expense')),
            Value(Decimal('0')),
            output_field=DecimalField(max_digits=18, decimal_places=8),
        ),
    )
    return {
        'pending_in': result['pending_in'],
        'pending_out': result['pending_out'],
    }


def pending_totals_by_account(user):
    """Pendientes (restantes) de todas las cuentas del usuario en UNA consulta.
    Devuelve {account_id: {'pending_in': Decimal, 'pending_out': Decimal}}."""
    from .models import PartialPayment, Transaction
    dec = DecimalField(max_digits=18, decimal_places=8)
    zero = Value(Decimal('0'), output_field=dec)
    paid_sub = (
        PartialPayment.objects.filter(transaction=OuterRef('pk'))
        .values('transaction')
        .annotate(total=Sum('amount'))
        .values('total')[:1]
    )
    rows = (
        Transaction.objects.filter(user=user, status='pending')
        .annotate(
            paid=Coalesce(Subquery(paid_sub, output_field=dec), zero),
            remaining=ExpressionWrapper(F('amount') - F('paid'), output_field=dec),
        )
        .values('account_id')
        .annotate(
            pending_in=Coalesce(Sum('remaining', filter=Q(transaction_type='income')), zero, output_field=dec),
            pending_out=Coalesce(Sum('remaining', filter=Q(transaction_type='expense')), zero, output_field=dec),
        )
    )
    return {
        row['account_id']: {'pending_in': row['pending_in'], 'pending_out': row['pending_out']}
        for row in rows
    }


@db_transaction.atomic
def create_partial_payment(user, transaction, amount, notes=''):
    """Crea un abono parcial; si cubre todo, la transacción pasa a completada.
    El saldo de la cuenta se refleja al instante (delta real contable)."""
    from .models import PartialPayment, Transaction

    tx = Transaction.objects.select_for_update().select_related('account').get(pk=transaction.pk)
    if tx.user_id != user.id:
        raise ValueError('Esta transacción no te pertenece.')
    if tx.status == 'cancelled':
        raise ValueError('No se puede abonar una transacción cancelada.')
    if tx.status == 'completed':
        raise ValueError('La transacción ya está completada.')

    paid = partial_sum(tx)
    remaining = Decimal(str(tx.amount)) - paid

    amount = Decimal(str(amount))
    if amount <= 0:
        raise ValueError('El abono debe ser mayor que cero.')
    if amount > remaining:
        raise ValueError(f'El abono supera lo pendiente ({remaining} restante).')

    partial = PartialPayment.objects.create(
        user=user,
        transaction=tx,
        amount=amount,
        notes=notes or '',
    )

    if paid + amount >= Decimal(str(tx.amount)):
        tx.status = 'completed'
        tx.save(update_fields=['status'])

    # Un abono sobre una transacción pendiente mueve el saldo exactamente por su monto.
    sign = Decimal('1') if tx.transaction_type == 'income' else Decimal('-1')
    apply_delta(tx.account, sign * amount)
    return partial
