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
