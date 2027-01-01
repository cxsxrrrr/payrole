from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    email = models.EmailField(unique=True, null=True, blank=True)
    clerk_id = models.CharField(max_length=64, null=True, blank=True, unique=True, help_text='ID del usuario en Clerk')
    default_currency = models.CharField(max_length=10, default='USD')
    telegram_chat_id = models.BigIntegerField(null=True, blank=True, unique=True)
    telegram_username = models.CharField(max_length=64, blank=True)
    telegram_link_code = models.CharField(max_length=32, blank=True, db_index=True)
    telegram_link_expires_at = models.DateTimeField(null=True, blank=True)
    telegram_linked_at = models.DateTimeField(null=True, blank=True)
    native_reminder_token = models.CharField(max_length=64, blank=True, default='', db_index=True)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['username']

    def __str__(self):
        return self.email


class Account(models.Model):
    ACCOUNT_TYPES = [
        ('cash', 'Efectivo'),
        ('bank', 'Banco'),
        ('crypto', 'Crypto'),
        ('paypal', 'PayPal'),
        ('card', 'Tarjeta'),
        ('other', 'Otro'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='accounts')
    name = models.CharField(max_length=100)
    account_type = models.CharField(max_length=20, choices=ACCOUNT_TYPES)
    currency = models.CharField(max_length=10, default='USD')
    balance = models.DecimalField(max_digits=18, decimal_places=8, default=0)
    is_active = models.BooleanField(default=True)
    # Datos de método de pago (tarjetas, PayPal, transferencias…): una cuenta
    # sirve tanto para llevar saldo como para pagar servicios y pagos manuales.
    provider = models.CharField(max_length=100, blank=True)
    last_four = models.CharField(max_length=4, blank=True)
    expiry_date = models.CharField(max_length=7, blank=True)
    is_default = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'currency'], name='acc_user_currency_idx'),
        ]

    def __str__(self):
        return f"{self.name} ({self.currency})"
