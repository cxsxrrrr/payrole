from django.db import models
from django.conf import settings


class Category(models.Model):
    TYPE_CHOICES = [
        ('income', 'Ingreso'),
        ('expense', 'Gasto'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='categories')
    name = models.CharField(max_length=100)
    transaction_type = models.CharField(max_length=10, choices=TYPE_CHOICES)
    color = models.CharField(max_length=7, default='#3B82F6')
    is_default = models.BooleanField(default=False)

    class Meta:
        verbose_name_plural = 'Categories'
        unique_together = ['user', 'name', 'transaction_type']

    def __str__(self):
        return self.name


class Transaction(models.Model):
    TYPE_CHOICES = [
        ('income', 'Ingreso'),
        ('expense', 'Gasto'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pendiente'),
        ('completed', 'Completado'),
        ('cancelled', 'Cancelado'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='transactions')
    account = models.ForeignKey('accounts.Account', on_delete=models.CASCADE, related_name='transactions')
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, blank=True, related_name='transactions')
    transaction_type = models.CharField(max_length=10, choices=TYPE_CHOICES)
    amount = models.DecimalField(max_digits=18, decimal_places=8)
    description = models.CharField(max_length=255)
    date = models.DateTimeField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='completed')
    is_recurring = models.BooleanField(default=False)
    service_link = models.ForeignKey(
        'services.Service', on_delete=models.SET_NULL, null=True, blank=True, related_name='linked_transactions'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date']
        indexes = [
            models.Index(fields=['user', 'date'], name='tx_user_date_idx'),
            models.Index(fields=['user', 'status', 'transaction_type'], name='tx_user_status_type_idx'),
            models.Index(fields=['account', 'status'], name='tx_account_status_idx'),
        ]

    def __str__(self):
        return f"{self.transaction_type} - {self.amount} {self.account.currency}"


class RecurringIncome(models.Model):
    FREQUENCY_CHOICES = [
        ('weekly', 'Semanal'),
        ('biweekly', 'Quincenal'),
        ('monthly', 'Mensual'),
        ('yearly', 'Anual'),
    ]
    STATUS_CHOICES = [
        ('active', 'Activo'),
        ('paused', 'Pausado'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='recurring_incomes'
    )
    name = models.CharField(max_length=150)
    account = models.ForeignKey(
        'accounts.Account', on_delete=models.CASCADE, related_name='recurring_incomes'
    )
    category = models.ForeignKey(
        Category, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='recurring_incomes',
        help_text='Categoría que usarán los ingresos generados automáticamente.',
    )
    amount = models.DecimalField(max_digits=18, decimal_places=8)
    currency = models.CharField(max_length=10, default='USD')
    frequency = models.CharField(max_length=12, choices=FREQUENCY_CHOICES, default='monthly')
    next_date = models.DateField()
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='active')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['next_date', 'id']
        indexes = [
            models.Index(fields=['user', 'status', 'next_date'], name='recinc_user_status_date_idx'),
        ]

    def __str__(self):
        return f'{self.name} ({self.amount} {self.currency})'


class PartialPayment(models.Model):
    """Abono parcial sobre una transacción pendiente (ej. ingresos pagados por partes)."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='partial_payments')
    transaction = models.ForeignKey(Transaction, on_delete=models.CASCADE, related_name='partial_payments')
    amount = models.DecimalField(max_digits=18, decimal_places=8)
    notes = models.CharField(max_length=255, blank=True)
    paid_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-paid_at']

    def __str__(self):
        return f"{self.amount} → {self.transaction_id}"
