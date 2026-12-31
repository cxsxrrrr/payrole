"""Ingresos recurrentes: generación automática de transacciones (nómina, alquiler, etc.)."""
import calendar
from datetime import date, datetime, time, timedelta

from django.db import transaction
from django.utils import timezone


def next_occurrence(current, frequency):
    """Calcula la próxima fecha conservando el día (ajustado al fin de mes)."""
    if frequency == 'weekly':
        return current + timedelta(days=7)
    if frequency == 'biweekly':
        return current + timedelta(days=14)
    if frequency == 'yearly':
        year = current.year + 1
        month = current.month
    else:  # monthly
        year = current.year + (current.month // 12)
        month = current.month % 12 + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(current.day, last_day))


def _recurring_category(user, cache):
    from .models import Category
    key = user.pk
    if key not in cache:
        category, _ = Category.objects.get_or_create(
            user=user,
            name='Ingresos recurrentes',
            transaction_type='income',
            defaults={'color': '#35e6a8', 'is_default': True},
        )
        cache[key] = category
    return cache[key]


def create_recurring_transaction(recurring, occurrence_date, category=None):
    """Crea la transacción de ingreso para una fecha y actualiza el saldo de la cuenta."""
    from .models import Transaction
    from .services import adjust_after_create

    if category is None:
        category = recurring.category or _recurring_category(recurring.user, {})
    tx = Transaction.objects.create(
        user=recurring.user,
        account=recurring.account,
        category=category,
        transaction_type='income',
        amount=recurring.amount,
        description=recurring.name,
        date=timezone.make_aware(datetime.combine(occurrence_date, time(9, 0))),
        status='completed',
        is_recurring=True,
    )
    adjust_after_create(tx)
    return tx


def create_recurring_from_transaction(transaction, frequency, today=None):
    """Crea la programación recurrente a partir de un ingreso ya registrado.

    La transacción actual cuenta como la primera ocurrencia; la próxima fecha se
    calcula a partir de la fecha del pago (la fecha de la transacción), para que
    por ejemplo un ingreso del 25 de diciembre se repita el 25 de enero.
    """
    from .models import RecurringIncome

    tx_date = transaction.date
    if timezone.is_aware(tx_date):
        tx_date = timezone.localtime(tx_date).date()
    return RecurringIncome.objects.create(
        user=transaction.user,
        name=(transaction.description or 'Ingreso recurrente')[:150],
        account=transaction.account,
        category=transaction.category,
        amount=transaction.amount,
        currency=transaction.account.currency,
        frequency=frequency,
        next_date=next_occurrence(tx_date, frequency),
        status='active',
    )


def process_due_recurring_incomes(user=None, today=None):
    """Genera las transacciones de todos los ingresos recurrentes vencidos.

    Es idempotente: avanza `next_date` y bloquea cada registro para evitar
    duplicados si se llama desde varios procesos. Devuelve la cantidad creada.
    """
    from .models import RecurringIncome

    today = today or timezone.localdate()
    queryset = RecurringIncome.objects.filter(status='active', next_date__lte=today)
    if user is not None:
        queryset = queryset.filter(user=user)
    candidate_ids = list(queryset.values_list('pk', flat=True))
    if not candidate_ids:
        return 0

    created = 0
    category_cache = {}
    for pk in candidate_ids:
        with transaction.atomic():
            recurring = (
                RecurringIncome.objects.select_for_update()
                .select_related('account', 'user')
                .filter(pk=pk, status='active')
                .first()
            )
            if recurring is None or recurring.next_date > today:
                continue
            category = recurring.category or _recurring_category(recurring.user, category_cache)
            occurrences = 0
            while recurring.next_date <= today and occurrences < 24 and created < 500:
                create_recurring_transaction(recurring, recurring.next_date, category)
                recurring.next_date = next_occurrence(recurring.next_date, recurring.frequency)
                occurrences += 1
                created += 1
            recurring.save(update_fields=['next_date', 'updated_at'])
    return created
