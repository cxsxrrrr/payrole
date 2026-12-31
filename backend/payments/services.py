import random
from datetime import timedelta

from django.db import transaction as db_transaction
from django.db.models import Case, IntegerField, Value, When
from django.utils import timezone


def simulate_outcome():
    """Simulate a provider result server-side. 92% success rate."""
    return random.random() < 0.92


def account_for_payment(user, currency):
    """Cuenta del usuario en la moneda del pago; si no existe, la más reciente (1 consulta)."""
    from accounts.models import Account
    return (
        Account.objects.filter(user=user)
        .order_by(
            Case(
                When(currency=currency, then=Value(0)),
                default=Value(1),
                output_field=IntegerField(),
            ),
            '-created_at',
        )
        .first()
    )


def advance_cycle_date(service):
    days = {
        'daily': 1,
        'weekly': 7,
        'monthly': 30,
        'yearly': 365,
        'one_time': None,
    }[service.billing_cycle]
    if days is None:
        service.status = 'cancelled'
        service.save(update_fields=['status'])
        return
    service.next_payment_date = service.next_payment_date + timedelta(days=days)
    service.save(update_fields=['next_payment_date'])


def _payment_category(user, name, color):
    from transactions.models import Category
    category, _ = Category.objects.get_or_create(
        user=user,
        name=name,
        transaction_type='expense',
        defaults={'color': color, 'is_default': True},
    )
    return category


def _record_payment_expense(payment, description, category_name, color, service=None):
    from transactions.models import Transaction
    from transactions.services import adjust_after_create
    account = payment.account
    if account is None or account.currency != payment.currency:
        account = account_for_payment(payment.user, payment.currency)
    if account is None:
        return None
    tx = Transaction.objects.create(
        user=payment.user,
        account=account,
        category=_payment_category(payment.user, category_name, color),
        transaction_type='expense',
        amount=payment.amount,
        description=description,
        date=payment.paid_at or timezone.now(),
        status='completed',
        is_recurring=bool(service),
        service_link=service,
    )
    adjust_after_create(tx)
    return tx


def record_service_expense(payment):
    # Cada pago genera su propio movimiento, aunque sea del mismo servicio y monto.
    return _record_payment_expense(
        payment,
        description=f"Pago - {payment.service.name}",
        category_name='Servicios',
        color='#2f4bff',
        service=payment.service,
    )


def record_manual_payment_expense(payment):
    """Un pago manual completado también descuenta el saldo de la cuenta."""
    description = (payment.description or '').strip() or 'Pago manual'
    return _record_payment_expense(
        payment,
        description=description,
        category_name='Pagos',
        color='#ff8a3d',
    )


def mark_service_reminders_sent(service):
    from reminders.models import Reminder
    Reminder.objects.filter(service=service, status='pending').update(status='sent')


@db_transaction.atomic
def process_payment(payment):
    """Pending -> processing -> completed|failed (simulated provider)."""
    if payment.status != 'pending':
        return payment
    payment.status = 'processing'
    payment.paid_at = timezone.now()
    payment.save(update_fields=['status', 'paid_at'])

    if not simulate_outcome():
        payment.status = 'failed'
        payment.save(update_fields=['status'])
        return payment

    payment.status = 'completed'
    payment.save(update_fields=['status'])

    if payment.service:
        record_service_expense(payment)
        mark_service_reminders_sent(payment.service)
        advance_cycle_date(payment.service)
    else:
        record_manual_payment_expense(payment)
    return payment


def retry_stuck_payments():
    from .models import Payment
    retried = 0
    cutoff = timezone.now() - timedelta(minutes=30)
    for payment in Payment.objects.filter(status='processing', created_at__lt=cutoff):
        payment.status = 'pending'
        payment.save(update_fields=['status'])
        process_payment(payment)
        retried += 1
    return retried
