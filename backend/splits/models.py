from django.conf import settings
from django.db import models
from django.utils import timezone


class SplitGroup(models.Model):
    """Grupo de gastos compartidos (estilo Splitwise)."""

    CURRENCIES = [
        ('USD', 'USD'),
        ('EUR', 'EUR'),
        ('VES', 'VES'),
        ('USDT', 'USDT'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='split_groups')
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=255, blank=True)
    currency = models.CharField(max_length=10, choices=CURRENCIES, default='USD')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at', '-id']
        indexes = [
            models.Index(fields=['user', '-updated_at'], name='splitgrp_user_upd_idx'),
        ]

    def __str__(self):
        return self.name


class GroupMember(models.Model):
    group = models.ForeignKey(SplitGroup, on_delete=models.CASCADE, related_name='members')
    name = models.CharField(max_length=100)
    email = models.EmailField(blank=True)
    is_self = models.BooleanField(default=False, help_text='Miembro que representa al dueño de la cuenta')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-is_self', 'id']
        constraints = [
            models.UniqueConstraint(fields=['group', 'name'], name='uniq_split_member_name'),
        ]

    def __str__(self):
        return f'{self.name} ({self.group_id})'


class SplitExpense(models.Model):
    METHOD_CHOICES = [
        ('equal', 'Partes iguales'),
        ('exact', 'Montos exactos'),
        ('percentage', 'Porcentajes'),
        ('shares', 'Partes'),
    ]

    group = models.ForeignKey(SplitGroup, on_delete=models.CASCADE, related_name='expenses')
    description = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    currency = models.CharField(max_length=10, default='USD')
    paid_by = models.ForeignKey(GroupMember, on_delete=models.PROTECT, related_name='paid_expenses')
    date = models.DateTimeField(default=timezone.now)
    split_method = models.CharField(max_length=12, choices=METHOD_CHOICES, default='equal')
    notes = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='split_expenses_created')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date', '-id']
        indexes = [
            models.Index(fields=['group', '-date'], name='splitexp_group_date_idx'),
        ]

    def __str__(self):
        return f'{self.description} · {self.amount} {self.currency}'


class ExpenseShare(models.Model):
    expense = models.ForeignKey(SplitExpense, on_delete=models.CASCADE, related_name='shares')
    member = models.ForeignKey(GroupMember, on_delete=models.PROTECT, related_name='shares')
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    weight = models.DecimalField(max_digits=18, decimal_places=4, default=1)

    class Meta:
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['expense', 'member'], name='uniq_split_expense_member'),
        ]

    def __str__(self):
        return f'{self.member_id}: {self.amount}'


class SplitSettlement(models.Model):
    """Pago entre miembros para saldar deudas (no es un gasto nuevo)."""

    group = models.ForeignKey(SplitGroup, on_delete=models.CASCADE, related_name='settlements')
    from_member = models.ForeignKey(GroupMember, on_delete=models.PROTECT, related_name='settlements_sent')
    to_member = models.ForeignKey(GroupMember, on_delete=models.PROTECT, related_name='settlements_received')
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    date = models.DateTimeField(default=timezone.now)
    notes = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='split_settlements_created')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-id']
        indexes = [
            models.Index(fields=['group', '-date'], name='splitset_group_date_idx'),
        ]

    def __str__(self):
        return f'{self.from_member_id} → {self.to_member_id}: {self.amount}'
