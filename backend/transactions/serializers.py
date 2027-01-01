import re
from decimal import Decimal

from django.db.models import Sum, F, Value, DecimalField, ExpressionWrapper
from django.db.models.functions import Coalesce
from rest_framework import serializers
from .models import Category, Transaction, PartialPayment, RecurringIncome


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = '__all__'
        read_only_fields = ['user']

    def validate_name(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('El nombre de la categoría es obligatorio.')
        return value

    def validate_color(self, value):
        value = (value or '').strip()
        if not re.fullmatch(r'#[0-9a-fA-F]{6}', value):
            raise serializers.ValidationError('El color debe ser hexadecimal, por ejemplo #1efc70.')
        return value.lower()

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        name = attrs.get('name', getattr(self.instance, 'name', ''))
        tx_type = attrs.get('transaction_type', getattr(self.instance, 'transaction_type', ''))
        if user is not None and name:
            qs = Category.objects.filter(
                user=user, name__iexact=name, transaction_type=tx_type,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({'name': 'Ya existe una categoría con ese nombre.'})
        return attrs


class PartialPaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = PartialPayment
        fields = ['id', 'transaction', 'amount', 'notes', 'paid_at']
        read_only_fields = ['user']


class TransactionSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    category_color = serializers.CharField(source='category.color', read_only=True)
    account_name = serializers.CharField(source='account.name', read_only=True)
    paid_amount = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()
    recurring_frequency = serializers.ChoiceField(
        choices=RecurringIncome.FREQUENCY_CHOICES,
        required=False,
        write_only=True,
        allow_null=True,
    )

    class Meta:
        model = Transaction
        fields = '__all__'
        read_only_fields = ['user']

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        tx_type = attrs.get('transaction_type', getattr(self.instance, 'transaction_type', None))
        recurring_frequency = attrs.get('recurring_frequency')
        if recurring_frequency and tx_type != 'income':
            raise serializers.ValidationError({
                'recurring_frequency': 'Solo los ingresos pueden ser recurrentes.',
            })
        requiring_category = self.instance is None or 'category' in attrs
        category = attrs.get('category', getattr(self.instance, 'category', None))
        if requiring_category and category is None:
            raise serializers.ValidationError({'category': 'La categoría es obligatoria.'})
        if category is not None:
            if user is not None and category.user_id != user.id:
                raise serializers.ValidationError({'category': 'Esta categoría no te pertenece.'})
            if tx_type and category.transaction_type != tx_type:
                raise serializers.ValidationError({
                    'category': 'La categoría no corresponde al tipo de movimiento.',
                })
        account = attrs.get('account', getattr(self.instance, 'account', None))
        if account is not None and user is not None and account.user_id != user.id:
            raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
        return attrs

    def create(self, validated_data):
        recurring_frequency = validated_data.pop('recurring_frequency', None)
        tx = super().create(validated_data)
        if recurring_frequency:
            tx._recurring_frequency = recurring_frequency
        return tx

    def validate_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto debe ser mayor que cero.')
        return value

    def validate_description(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('La descripción es obligatoria.')
        return value

    def _paid(self, obj):
        # Usa el caché de prefetch_related y calcula la suma una sola vez por objeto.
        if not hasattr(obj, '_paid_total'):
            total = Decimal('0')
            for p in obj.partial_payments.all():
                total += p.amount
            obj._paid_total = total
        return obj._paid_total

    def get_paid_amount(self, obj):
        return float(self._paid(obj))

    def get_remaining(self, obj):
        return float(Decimal(str(obj.amount)) - self._paid(obj))


class RecurringIncomeSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source='account.name', read_only=True)
    category_name = serializers.CharField(source='category.name', read_only=True)

    class Meta:
        model = RecurringIncome
        fields = [
            'id', 'name', 'account', 'account_name', 'category', 'category_name',
            'amount', 'currency', 'frequency', 'next_date', 'status',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at']

    def validate_category(self, category):
        if category is None:
            return category
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user is not None and category.user_id != user.id:
            raise serializers.ValidationError('Esta categoría no te pertenece.')
        if category.transaction_type != 'income':
            raise serializers.ValidationError('La categoría debe ser de ingreso.')
        return category

    def validate_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto debe ser mayor que cero.')
        return value

    def validate_name(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('Escribe un nombre para el ingreso.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        account = attrs.get('account', getattr(self.instance, 'account', None))
        currency = attrs.get('currency', getattr(self.instance, 'currency', None))
        if account is not None:
            if user is not None and account.user_id != user.id:
                raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
            if not account.is_active:
                raise serializers.ValidationError({'account': 'La cuenta está inactiva.'})
            if not currency:
                attrs['currency'] = account.currency
                currency = account.currency
            if currency and account.currency != currency:
                raise serializers.ValidationError({
                    'account': f'La cuenta debe estar en {currency} para este ingreso.',
                })
        return attrs
