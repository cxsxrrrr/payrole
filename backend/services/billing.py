"""Cobro de servicios: resolución de cuenta, conversión a bolívares y autopago."""
import logging
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.utils import timezone

from exchanges.services import reference_rates
from payments.models import Payment
from payments.services import process_payment

logger = logging.getLogger(__name__)

PAYABLE_IN_VES = {'USD', 'USDT', 'EUR'}
RATE_FIELD_BY_SOURCE = {
    'bcv_usd': ('usd_bs', 'BCV Dólar'),
    'bcv_eur': ('eur_bs', 'BCV Euro'),
    'binance': ('usdt_bs', 'Binance'),
}


def resolve_service_account(service):
    """Cuenta con la que se paga el servicio.

    Si el servicio se paga en bolívares, usa una cuenta activa en VES; si no,
    usa una cuenta activa en la misma moneda del servicio (sin convertirlo).
    """
    if service.currency == 'VES':
        target_currency = 'VES'
    elif service.pay_in_bolivares:
        if service.currency not in PAYABLE_IN_VES:
            return None
        target_currency = 'VES'
    else:
        target_currency = service.currency

    if (
        service.account is not None
        and service.account.is_active
        and service.account.currency == target_currency
    ):
        return service.account

    accounts = service.user.accounts.filter(is_active=True, currency=target_currency)
    return accounts.filter(is_default=True).first() or accounts.first()


def compute_service_charge(service, account, rates=None):
    """Calcula el monto real a restar de la cuenta (con tasa si es en bolívares)."""
    if account.currency == service.currency:
        return {
            'amount': Decimal(str(service.amount)),
            'currency': account.currency,
            'rate': None,
            'rate_source': None,
            'rate_label': None,
        }
    if not service.pay_in_bolivares or account.currency != 'VES' or service.currency not in PAYABLE_IN_VES:
        raise ValueError(
            f'No se puede pagar un servicio en {service.currency} desde una cuenta en {account.currency}'
            ' sin marcarlo como pago en bolívares.'
        )
    field, label = RATE_FIELD_BY_SOURCE.get(service.rate_source, RATE_FIELD_BY_SOURCE['bcv_usd'])
    if rates is None:
        rates = reference_rates()
    rate = rates.get(field)
    if not rate:
        raise ValueError(f'No hay tasa {label} disponible para convertir a bolívares.')
    amount = (Decimal(str(service.amount)) * Decimal(str(rate))).quantize(
        Decimal('0.01'), rounding=ROUND_HALF_UP,
    )
    return {
        'amount': amount,
        'currency': 'VES',
        'rate': rate,
        'rate_source': service.rate_source,
        'rate_label': label,
    }


def charge_service(service, force_success=False, automatic=False):
    """Crea y procesa el pago de un servicio (manual o automático)."""
    account = resolve_service_account(service)
    if account is None:
        target = 'VES' if service.pay_in_bolivares or service.currency == 'VES' else service.currency
        raise ValueError(
            f'No hay una cuenta activa en {target} para pagar {service.name}.'
        )
    rates = reference_rates() if account.currency != service.currency else None
    charge = compute_service_charge(service, account, rates)
    prefix = 'Pago automático' if automatic else 'Pago del servicio'
    description = f'{prefix}: {service.name}'
    if charge['rate'] is not None:
        description += (
            f" ({service.amount} {service.currency} × {charge['rate']} "
            f"Bs · {charge['rate_label']})"
        )
    payment = Payment.objects.create(
        user=service.user,
        account=account,
        service=service,
        amount=charge['amount'],
        currency=charge['currency'],
        description=description[:255],
        status='pending',
    )
    process_payment(payment, force_success=force_success)
    return payment


def process_due_services(user=None, today=None):
    """Cobra automáticamente los servicios activos cuya fecha de pago ya llegó.

    Es idempotente: cada servicio se bloquea, se cobra, se descuenta del saldo y
    se avanza su fecha. Devuelve la cantidad de pagos completados.
    """
    from .models import Service

    today = today or timezone.localdate()
    queryset = Service.objects.filter(
        status='active', auto_pay=True, next_payment_date__lte=today,
    )
    if user is not None:
        queryset = queryset.filter(user=user)
    candidate_ids = list(queryset.values_list('pk', flat=True))
    if not candidate_ids:
        return 0

    charged = 0
    for pk in candidate_ids:
        for _ in range(24):
            with transaction.atomic():
                service = (
                    Service.objects.select_for_update()
                    .select_related('user', 'account')
                    .filter(pk=pk, status='active', auto_pay=True)
                    .first()
                )
                if service is None or service.next_payment_date > today:
                    break
                try:
                    payment = charge_service(service, force_success=True, automatic=True)
                except ValueError as exc:
                    logger.warning('No se pudo cobrar automáticamente el servicio %s: %s', pk, exc)
                    break
                if payment.status != 'completed':
                    break
                charged += 1
            if charged >= 500:
                break
        if charged >= 500:
            break
    return charged
