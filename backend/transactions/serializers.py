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

    def _partials(self, obj):
        if hasattr(obj, '_prefetched_objects_cache') and 'partial_payments' in obj._prefetched_objects_cache:
            return obj.partial_payments.all()
        return obj.partial_payments.all()

    def get_paid_amount(self, obj):
        return float(sum(p.amount for p in self._partials(obj)))

    def get_remaining(self, obj):
        paid = sum(p.amount for p in self._partials(obj))
        return float(Decimal(str(obj.amount)) - paid)
