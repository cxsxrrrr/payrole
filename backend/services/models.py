from django.db import models
from django.conf import settings


class Service(models.Model):
    BILLING_CYCLES = [
        ('monthly', 'Mensual'),
        ('yearly', 'Anual'),
        ('weekly', 'Semanal'),
        ('daily', 'Diario'),
        ('one_time', 'Una vez'),
    ]
    STATUS_CHOICES = [
        ('active', 'Activo'),
        ('paused', 'Pausado'),
        ('cancelled', 'Cancelado'),
    ]
    RATE_SOURCE_CHOICES = [
        ('bcv_usd', 'BCV Dólar'),
        ('bcv_eur', 'BCV Euro'),
        ('binance', 'Binance'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='services')
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    amount = models.DecimalField(max_digits=18, decimal_places=8)
    currency = models.CharField(max_length=10, default='USD')
    billing_cycle = models.CharField(max_length=20, choices=BILLING_CYCLES, default='monthly')
    next_payment_date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='active')
    account = models.ForeignKey(
        'accounts.Account', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='services',
        help_text='Cuenta con la que se paga el servicio (opcional; si falta se usa la predeterminada)',
    )
    pay_in_bolivares = models.BooleanField(
        default=False,
        help_text='Pagar el servicio en bolívares desde una cuenta VES usando la tasa seleccionada.',
    )
    rate_source = models.CharField(
        max_length=12,
        choices=RATE_SOURCE_CHOICES,
        default='bcv_usd',
        help_text='Tasa en bolívares a usar si se paga en bolívares.',
    )
    auto_pay = models.BooleanField(
        default=True,
        help_text='Cobrar y restar automáticamente del saldo el día de pago.',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['next_payment_date']
        indexes = [
            models.Index(fields=['user', 'status', 'next_payment_date'], name='svc_user_status_date_idx'),
        ]

    def __str__(self):
        return self.name
