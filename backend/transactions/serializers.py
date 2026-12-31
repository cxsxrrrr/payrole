from decimal import Decimal

from django.db.models import Sum, F, Value, DecimalField, ExpressionWrapper
from django.db.models.functions import Coalesce
from rest_framework import serializers
from .models import Category, Transaction, PartialPayment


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
    account_name = serializers.CharField(source='account.name', read_only=True)
    paid_amount = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()

    class Meta:
        model = Transaction
        fields = '__all__'
        read_only_fields = ['user']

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
