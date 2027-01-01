from django.db import models
from django.conf import settings


class Reminder(models.Model):
    FREQUENCY_CHOICES = [
        ('once', 'Una vez'),
        ('daily', 'Diario'),
        ('weekly', 'Semanal'),
        ('biweekly', 'Quincenal'),
        ('monthly', 'Mensual'),
        ('yearly', 'Anual'),
        ('custom', 'Personalizado'),
    ]
    TYPE_CHOICES = [
        ('general', 'General'),
        ('payment', 'Pago'),
        ('service', 'Servicio'),
        ('savings', 'Ahorro'),
        ('debt', 'Deuda / Cobro'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pendiente'),
        ('sent', 'Enviado'),
        ('dismissed', 'Descartado'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reminders')
    title = models.CharField(max_length=150)
    message = models.TextField(blank=True)
    due_date = models.DateTimeField()
    reminder_type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='general')
    frequency = models.CharField(max_length=20, choices=FREQUENCY_CHOICES, default='once')
    interval_days = models.PositiveSmallIntegerField(null=True, blank=True)
    notify_telegram = models.BooleanField(default=True)
    notify_email = models.BooleanField(default=False)
    notify_native = models.BooleanField(default=True)
    native_notified_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    service = models.ForeignKey('services.Service', on_delete=models.CASCADE, null=True, blank=True, related_name='reminders')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['due_date']
        indexes = [
            models.Index(fields=['user', 'status', 'due_date'], name='rem_user_status_due_idx'),
        ]

    def __str__(self):
        return self.title


class NativeReminderDelivery(models.Model):
    """Copia de un recordatorio ya finalizado por otro canal, pendiente de
    entregarse al Atajo de iOS (así no se pierde si Telegram/email llega antes)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='native_reminder_deliveries'
    )
    reminder = models.ForeignKey(Reminder, on_delete=models.CASCADE, related_name='native_deliveries')
    title = models.CharField(max_length=150)
    message = models.TextField(blank=True)
    due_date = models.DateTimeField()
    reminder_type = models.CharField(max_length=20, default='general')
    frequency = models.CharField(max_length=20, blank=True, default='once')
    service_name = models.CharField(max_length=150, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['due_date', 'id']
        indexes = [
            models.Index(fields=['user', 'delivered_at', 'due_date'], name='nrd_user_deliv_due_idx'),
        ]

    def __str__(self):
        return f'{self.title} ({self.due_date:%Y-%m-%d})'
