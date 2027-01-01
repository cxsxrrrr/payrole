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
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='split_memberships',
        help_text='Cuenta de Payrole vinculada a este miembro (invitaciones aceptadas o creador)',
    )
    name = models.CharField(max_length=100)
    email = models.EmailField(blank=True)
    is_self = models.BooleanField(default=False, help_text='Miembro creador original del grupo (compatibilidad)')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-is_self', 'id']
        constraints = [
            models.UniqueConstraint(fields=['group', 'name'], name='uniq_split_member_name'),
            models.UniqueConstraint(
                fields=['group', 'user'],
                condition=models.Q(user__isnull=False),
                name='uniq_split_group_member_user',
            ),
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


class RecurringSplitExpense(models.Model):
    """Gasto compartido que se repite y se acumula en los saldos del grupo."""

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

    group = models.ForeignKey(SplitGroup, on_delete=models.CASCADE, related_name='recurring_expenses')
    description = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    paid_by = models.ForeignKey(GroupMember, on_delete=models.PROTECT, related_name='recurring_expenses_paid')
    split_method = models.CharField(max_length=12, choices=SplitExpense.METHOD_CHOICES, default='equal')
    splits = models.JSONField(default=list, help_text='Reparto configurado: [{member, value}]')
    notes = models.CharField(max_length=255, blank=True)
    frequency = models.CharField(max_length=12, choices=FREQUENCY_CHOICES, default='monthly')
    next_date = models.DateField()
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='active')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='recurring_split_expenses_created'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['next_date', 'id']
        indexes = [
            models.Index(fields=['group', 'status', 'next_date'], name='splitrec_group_status_date_idx'),
        ]

    def __str__(self):
        return f'{self.description} ({self.amount}) · {self.next_date}'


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
    account = models.ForeignKey(
        'accounts.Account', null=True, blank=True, on_delete=models.SET_NULL,
        related_name='split_settlements',
        help_text='Cuenta desde la que se descuenta el pago (opcional en registros antiguos).',
    )
    transaction = models.OneToOneField(
        'transactions.Transaction', null=True, blank=True, on_delete=models.SET_NULL,
        related_name='split_settlement',
    )
    direct_payment = models.BooleanField(
        default=False,
        help_text='El pago se hizo directamente entre miembros (no suma ni resta de cuentas).',
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='split_settlements_created')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-id']
        indexes = [
            models.Index(fields=['group', '-date'], name='splitset_group_date_idx'),
        ]

    def __str__(self):
        return f'{self.from_member_id} → {self.to_member_id}: {self.amount}'


class SplitInvitation(models.Model):
    """Invitación para que otra cuenta de Payrole se una a un grupo compartido."""

    STATUS_CHOICES = [
        ('pending', 'Pendiente'),
        ('accepted', 'Aceptada'),
        ('rejected', 'Rechazada'),
        ('cancelled', 'Cancelada'),
    ]

    group = models.ForeignKey(SplitGroup, on_delete=models.CASCADE, related_name='invitations')
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='split_invitations_sent',
    )
    invited_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='split_invitations_received',
    )
    member = models.ForeignKey(
        GroupMember, null=True, blank=True, on_delete=models.SET_NULL, related_name='invitations',
        help_text='Miembro existente (sin cuenta) que se vinculará si la invitación se acepta',
    )
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['invited_user', 'status'], name='splitinv_user_status_idx'),
            models.Index(fields=['group', 'status'], name='splitinv_group_status_idx'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['group', 'invited_user'],
                condition=models.Q(status='pending'),
                name='uniq_split_pending_invitation',
            ),
        ]

    def __str__(self):
        return f'{self.invited_user_id} -> {self.group_id} ({self.status})'


class Notification(models.Model):
    """Aviso dentro de la app (invitaciones, respuestas, etc.)."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='notifications')
    kind = models.CharField(max_length=40, default='general')
    title = models.CharField(max_length=140)
    message = models.CharField(max_length=400)
    invitation = models.ForeignKey(
        SplitInvitation, null=True, blank=True, on_delete=models.CASCADE, related_name='notifications',
    )
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['user', 'is_read', '-created_at'], name='notif_user_read_idx'),
        ]

    def __str__(self):
        return f'{self.user_id}: {self.title}'
