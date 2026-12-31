from django.db import models
from django.conf import settings


class Reminder(models.Model):
    FREQUENCY_CHOICES = [
        ('once', 'Una vez'),
        ('daily', 'Diario'),
        ('weekly', 'Semanal'),
        ('monthly', 'Mensual'),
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
    frequency = models.CharField(max_length=20, choices=FREQUENCY_CHOICES, default='once')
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
