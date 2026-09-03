from decimal import Decimal

from rest_framework import serializers
from .models import CurrencyPair, ExchangeRate, ExchangeOperation, DailyRate


class DailyRateSerializer(serializers.ModelSerializer):
    delta_usd = serializers.SerializerMethodField()
    delta_usdt = serializers.SerializerMethodField()

    class Meta:
        model = DailyRate
        fields = ['id', 'date', 'usd_bs', 'eur_bs', 'usdt_bs', 'sources', 'notes', 'delta_usd', 'delta_usdt', 'created_at', 'updated_at']
        read_only_fields = ['user']

    def _prev(self, obj):
        return DailyRate.objects.filter(user=obj.user, date__lt=obj.date).order_by('-date').first()

    def get_delta_usd(self, obj):
        prev = self._prev(obj)
        if prev is None or prev.usd_bs is None or obj.usd_bs is None:
            return None
        return float(Decimal(str(obj.usd_bs)) - Decimal(str(prev.usd_bs)))

    def get_delta_usdt(self, obj):
        prev = self._prev(obj)
        if prev is None or prev.usdt_bs is None or obj.usdt_bs is None:
            return None
        return float(Decimal(str(obj.usdt_bs)) - Decimal(str(prev.usdt_bs)))


class CurrencyPairSerializer(serializers.ModelSerializer):
    name = serializers.CharField(read_only=True)

    class Meta:
        model = CurrencyPair
        fields = ['id', 'name', 'base_currency', 'quote_currency', 'source', 'auto_refresh', 'is_active']


class ExchangeRateSerializer(serializers.ModelSerializer):
    pair_display = serializers.CharField(source='pair.__str__', read_only=True)

    class Meta:
        model = ExchangeRate
        fields = '__all__'


class ExchangeOperationSerializer(serializers.ModelSerializer):
    pair_display = serializers.CharField(source='pair.__str__', read_only=True)

    class Meta:
        model = ExchangeOperation
        fields = '__all__'
        read_only_fields = ['user', 'total']
