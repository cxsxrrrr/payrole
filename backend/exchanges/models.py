from django.db import models
from django.conf import settings
from django.utils import timezone


class DailyRate(models.Model):
    """Registro diario de tasas de referencia generales (BCV + Binance P2P)."""

    date = models.DateField(default=timezone.localdate, unique=True)
    usd_bs = models.DecimalField(max_digits=14, decimal_places=4, null=True, blank=True, help_text='BCV dólar (Bs por USD)')
    eur_bs = models.DecimalField(max_digits=14, decimal_places=4, null=True, blank=True, help_text='BCV euro (Bs por EUR)')
    usdt_bs = models.DecimalField(max_digits=14, decimal_places=4, null=True, blank=True, help_text='Binance P2P USDT→Bs (venta)')
    sources = models.CharField(max_length=80, blank=True, default='manual')
    notes = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date']

    def __str__(self):
        return f"{self.date.isoformat()} · USD {self.usd_bs or '—'} · EUR {self.eur_bs or '—'} · USDT {self.usdt_bs or '—'}"


class CurrencyPair(models.Model):
    SOURCE_CHOICES = [
        ('live', 'En vivo (API)'),
        ('manual', 'Manual'),
        ('demo', 'Demo'),
    ]

    base_currency = models.CharField(max_length=10)
    quote_currency = models.CharField(max_length=10)
    source = models.CharField(max_length=10, choices=SOURCE_CHOICES, default='manual')
    auto_refresh = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ['base_currency', 'quote_currency']

    @property
    def name(self):
        return f"{self.base_currency}/{self.quote_currency}"

    def __str__(self):
        return self.name


class ExchangeRate(models.Model):
    SOURCE_CHOICES = [
        ('binance', 'Binance'),
        ('manual', 'Manual'),
        ('demo', 'Demo'),
    ]

    pair = models.ForeignKey(CurrencyPair, on_delete=models.CASCADE, related_name='rates')
    rate = models.DecimalField(max_digits=30, decimal_places=10)
    source = models.CharField(max_length=20, choices=SOURCE_CHOICES, default='manual')
    date = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date']
        indexes = [
            models.Index(fields=['pair', '-date'], name='rate_pair_date_idx'),
        ]

    def __str__(self):
        return f"{self.pair}: {self.rate}"


class ExchangeOperation(models.Model):
    TYPE_CHOICES = [
        ('buy', 'Compra'),
        ('sell', 'Venta'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pendiente'),
        ('completed', 'Completado'),
        ('cancelled', 'Cancelado'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='exchange_operations')
    pair = models.ForeignKey(CurrencyPair, on_delete=models.CASCADE, related_name='operations')
    operation_type = models.CharField(max_length=10, choices=TYPE_CHOICES)
    amount = models.DecimalField(max_digits=18, decimal_places=8)
    rate = models.DecimalField(max_digits=30, decimal_places=10)
    total = models.DecimalField(max_digits=30, decimal_places=10)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    date = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ['-date']
        indexes = [
            models.Index(fields=['user', 'status', 'date'], name='op_user_status_date_idx'),
        ]

    def __str__(self):
        return f"{self.operation_type} {self.amount} {self.pair}"


class AccountConversion(models.Model):
    """Conversión/traspaso entre dos cuentas propias (ej. Facebank → Zinli,
    Zinli → Binance). Mueve saldos sin contar como ingreso ni egreso."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='account_conversions'
    )
    from_account = models.ForeignKey(
        'accounts.Account', on_delete=models.CASCADE, related_name='conversions_out'
    )
    to_account = models.ForeignKey(
        'accounts.Account', on_delete=models.CASCADE, related_name='conversions_in'
    )
    from_amount = models.DecimalField(max_digits=18, decimal_places=8)
    to_amount = models.DecimalField(max_digits=18, decimal_places=8)
    rate = models.DecimalField(max_digits=30, decimal_places=10, default=1)
    notes = models.CharField(max_length=255, blank=True)
    date = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-id']
        indexes = [
            models.Index(fields=['user', '-date'], name='conv_user_date_idx'),
        ]

    def __str__(self):
        return f"{self.from_amount} {self.from_account_id} -> {self.to_amount} {self.to_account_id}"
