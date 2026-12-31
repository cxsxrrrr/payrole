from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from rest_framework import serializers

from accounts.models import Account
from .models import SavingsEntry, SavingsGoal, SavingsSettings


class SavingsGoalSerializer(serializers.ModelSerializer):
    saved_amount = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()
    progress = serializers.SerializerMethodField()
    is_reached = serializers.SerializerMethodField()
    entries_count = serializers.SerializerMethodField()

    class Meta:
        model = SavingsGoal
        fields = [
            'id', 'name', 'description', 'target_amount', 'currency', 'target_date',
            'emoji', 'priority', 'status', 'saved_amount', 'remaining', 'progress',
            'is_reached', 'entries_count', 'created_at', 'updated_at',
        ]
        read_only_fields = [
            'saved_amount', 'remaining', 'progress', 'is_reached', 'entries_count',
            'created_at', 'updated_at',
        ]

    def _saved(self, obj):
        annotated = getattr(obj, 'saved_total', None)
        if annotated is not None:
            return Decimal(annotated)
        total = obj.entries.aggregate(total=Sum('amount'))['total']
        return Decimal(total or 0)

    def get_saved_amount(self, obj):
        return float(self._saved(obj))

    def get_remaining(self, obj):
        target = Decimal(obj.target_amount or 0)
        return float(max(target - self._saved(obj), Decimal('0')))

    def get_progress(self, obj):
        target = Decimal(obj.target_amount or 0)
        if target <= 0:
            return 0.0
        saved = self._saved(obj)
        return round(min(float(saved / target * 100), 100.0), 1)

    def get_is_reached(self, obj):
        return self._saved(obj) >= Decimal(obj.target_amount or 0)

    def get_entries_count(self, obj):
        annotated = getattr(obj, 'entries_total', None)
        if annotated is not None:
            return int(annotated)
        return obj.entries.count()

    def validate_target_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('La meta debe ser mayor que cero.')
        return value

    def validate_currency(self, value):
        value = (value or 'USD').strip().upper()
        if not value:
            raise serializers.ValidationError('Indica una moneda.')
        return value

    def validate_emoji(self, value):
        value = (value or '').strip()
        return value[:8] or '🎯'


class SavingsEntrySerializer(serializers.ModelSerializer):
    goal_name = serializers.CharField(source='goal.name', read_only=True)
    currency = serializers.CharField(source='goal.currency', read_only=True)
    account_name = serializers.CharField(source='account.name', read_only=True)

    class Meta:
        model = SavingsEntry
        fields = [
            'id', 'goal', 'goal_name', 'currency', 'account', 'account_name',
            'amount', 'note', 'date', 'created_at',
        ]
        read_only_fields = ['created_at']
        extra_kwargs = {
            'account': {'required': False, 'allow_null': True},
        }

    def validate_goal(self, goal):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user is not None and goal.user_id != user.id:
            raise serializers.ValidationError('Esta meta no te pertenece.')
        return goal

    def validate_amount(self, value):
        if value is None or value == 0:
            raise serializers.ValidationError('El monto no puede ser cero.')
        return value

    def validate(self, attrs):
        goal = attrs.get('goal')
        amount = attrs.get('amount')
        account = attrs.get('account')
        request = self.context.get('request')
        user = getattr(request, 'user', None)

        if goal is not None and amount is not None and amount < 0:
            saved = goal.entries.aggregate(total=Sum('amount'))['total'] or Decimal('0')
            if Decimal(saved) + amount < 0:
                raise serializers.ValidationError({
                    'amount': 'No puedes retirar más de lo ahorrado en esta meta.',
                })

        if account is not None:
            if user is not None and account.user_id != user.id:
                raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
            if not account.is_active:
                raise serializers.ValidationError({'account': 'La cuenta está inactiva.'})
            if goal is not None and account.currency != goal.currency:
                raise serializers.ValidationError({
                    'account': f'La cuenta debe estar en {goal.currency} para esta meta.',
                })
            if amount is not None and amount > 0 and account.balance < amount:
                raise serializers.ValidationError({
                    'account': (
                        f'Saldo insuficiente en {account.name}: disponible '
                        f'{account.balance} {account.currency}.'
                    ),
                })
        return attrs

    def create(self, validated_data):
        goal = validated_data.pop('goal')
        account = validated_data.pop('account', None)
        with transaction.atomic():
            goal = SavingsGoal.objects.select_for_update().get(pk=goal.pk)
            locked_account = None
            if account is not None:
                locked_account = Account.objects.select_for_update().get(pk=account.pk)
                if validated_data.get('amount', 0) > 0 and locked_account.balance < validated_data['amount']:
                    raise serializers.ValidationError({
                        'account': (
                            f'Saldo insuficiente en {locked_account.name}: disponible '
                            f'{locked_account.balance} {locked_account.currency}.'
                        ),
                    })
            entry = SavingsEntry.objects.create(goal=goal, account=locked_account, **validated_data)
            if locked_account is not None:
                # Un abono positivo sale de la cuenta (queda bloqueado en ahorros);
                # un retiro negativo devuelve el dinero a la cuenta.
                locked_account.balance -= entry.amount
                locked_account.save(update_fields=['balance'])
            saved = goal.entries.aggregate(total=Sum('amount'))['total'] or Decimal('0')
            reached = Decimal(saved) >= Decimal(goal.target_amount)
            if reached and goal.status != 'completed':
                goal.status = 'completed'
                goal.save(update_fields=['status', 'updated_at'])
            elif not reached and goal.status == 'completed' and entry.amount < 0:
                goal.status = 'active'
                goal.save(update_fields=['status', 'updated_at'])
        return entry


class SavingsSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavingsSettings
        fields = [
            'annual_rate', 'initial_amount', 'monthly_contribution',
            'term_months', 'currency', 'updated_at',
        ]
        read_only_fields = ['updated_at']

    def validate_annual_rate(self, value):
        if value is None or value < 0 or value > 1000:
            raise serializers.ValidationError('La tasa anual debe estar entre 0 y 1000 %.')
        return value

    def validate_initial_amount(self, value):
        if value is None or value < 0:
            raise serializers.ValidationError('El capital inicial no puede ser negativo.')
        return value

    def validate_monthly_contribution(self, value):
        if value is None or value < 0:
            raise serializers.ValidationError('El abono mensual no puede ser negativo.')
        return value

    def validate_term_months(self, value):
        if value is None or value < 1 or value > 600:
            raise serializers.ValidationError('El plazo debe estar entre 1 y 600 meses.')
        return value

    def validate_currency(self, value):
        value = (value or 'USD').strip().upper()
        if not value:
            raise serializers.ValidationError('Indica una moneda.')
        return value
