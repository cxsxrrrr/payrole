from django.db import migrations


def forwards(apps, schema_editor):
    """Convierte los antiguos métodos de pago en cuentas y reapunta pagos/servicios.

    - Si ya existe una cuenta del mismo usuario con el mismo tipo y nombre, se
      reutiliza (así no se duplican tarjetas/banco que el usuario ya tenía).
    - Si no, se crea la cuenta con saldo 0 en la moneda por defecto del usuario.
    - Los pagos y servicios que apuntaban al método pasan a apuntar a su cuenta.
      En servicios solo se conserva el vínculo si la moneda coincide; si no, se
      deja sin cuenta para que al pagar se elija una de la moneda correcta.
    """
    db_alias = schema_editor.connection.alias
    PaymentMethod = apps.get_model('payments', 'PaymentMethod')
    Payment = apps.get_model('payments', 'Payment')
    Service = apps.get_model('services', 'Service')
    Account = apps.get_model('accounts', 'Account')

    mapping = {}
    for method in PaymentMethod.objects.using(db_alias).all().iterator():
        account = (
            Account.objects.using(db_alias)
            .filter(
                user_id=method.user_id,
                account_type=method.method_type,
                name__iexact=method.name,
            )
            .first()
        )
        if account is None:
            user = method.user
            currency = (getattr(user, 'default_currency', '') or 'USD').strip() or 'USD'
            account = Account.objects.using(db_alias).create(
                user_id=method.user_id,
                name=method.name,
                account_type=method.method_type,
                currency=currency,
                balance=0,
                is_active=method.is_active,
                provider=method.provider or '',
                last_four=method.last_four or '',
                expiry_date=method.expiry_date or '',
                is_default=method.is_default,
            )
            Account.objects.using(db_alias).filter(pk=account.pk).update(
                created_at=method.created_at,
            )
        else:
            changed = []
            if method.provider and not account.provider:
                account.provider = method.provider
                changed.append('provider')
            if method.last_four and not account.last_four:
                account.last_four = method.last_four
                changed.append('last_four')
            if method.expiry_date and not account.expiry_date:
                account.expiry_date = method.expiry_date
                changed.append('expiry_date')
            if method.is_default and not account.is_default:
                account.is_default = True
                changed.append('is_default')
            if changed:
                account.save(update_fields=changed)
        mapping[method.pk] = account

    for payment in Payment.objects.using(db_alias).filter(payment_method_id__isnull=False).iterator():
        account = mapping.get(payment.payment_method_id)
        if account is not None:
            Payment.objects.using(db_alias).filter(pk=payment.pk).update(account_id=account.pk)

    for service in Service.objects.using(db_alias).filter(payment_method_id__isnull=False).iterator():
        account = mapping.get(service.payment_method_id)
        if account is not None and account.currency == service.currency:
            Service.objects.using(db_alias).filter(pk=service.pk).update(account_id=account.pk)


def backwards(apps, schema_editor):
    # Irreversible en la práctica: la unificación elimina PaymentMethod.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0005_account_payment_fields'),
        ('payments', '0004_payment_account'),
        ('services', '0003_service_account'),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
