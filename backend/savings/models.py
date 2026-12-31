from django.conf import settings
from django.db import models
from django.utils import timezone


class SavingsGoal(models.Model):
    STATUS_CHOICES = [
        ('active', 'Activa'),
        ('completed', 'Cumplida'),
    ]
    PRIORITY_CHOICES = [
        ('low', 'Baja'),
        ('medium', 'Media'),
        ('high', 'Alta'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='savings_goals'
    )
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    target_amount = models.DecimalField(max_digits=18, decimal_places=2)
    currency = models.CharField(max_length=10, default='USD')
    target_date = models.DateField(null=True, blank=True)
    emoji = models.CharField(max_length=8, blank=True, default='🎯')
    priority = models.CharField(max_length=10, choices=PRIORITY_CHOICES, default='medium')
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default='active')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['status', '-created_at', '-id']
        indexes = [
            models.Index(fields=['user', 'status'], name='sav_user_status_idx'),
        ]

    def __str__(self):
        return f'{self.name} ({self.currency})'


class SavingsEntry(models.Model):
    goal = models.ForeignKey(SavingsGoal, on_delete=models.CASCADE, related_name='entries')
    account = models.ForeignKey(
        'accounts.Account', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='savings_entries',
        help_text='Cuenta de origen/destino del dinero (opcional).',
    )
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    note = models.CharField(max_length=200, blank=True)
    date = models.DateField(default=timezone.localdate)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-id']

    def __str__(self):
        return f'{self.amount} - {self.goal.name}'


class SavingsSettings(models.Model):
    """Configuración persistente del simulador de cuenta de ahorros."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='savings_settings'
    )
    annual_rate = models.DecimalField(max_digits=6, decimal_places=2, default=5)
    initial_amount = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    monthly_contribution = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    term_months = models.PositiveIntegerField(default=12)
    currency = models.CharField(max_length=10, default='USD')
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'Simulador {self.user} ({self.annual_rate}%)'
