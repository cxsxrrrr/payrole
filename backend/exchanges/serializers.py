from decimal import Decimal

from rest_framework import serializers
from .models import CurrencyPair, ExchangeRate, ExchangeOperation, DailyRate, AccountConversion
from .services import create_account_conversion


class DailyRateSerializer(serializers.ModelSerializer):
    delta_usd = serializers.SerializerMethodField()
    delta_usdt = serializers.SerializerMethodField()

    class Meta:
        model = DailyRate
        fields = ['id', 'date', 'usd_bs', 'eur_bs', 'usdt_bs', 'sources', 'notes', 'delta_usd', 'delta_usdt', 'created_at', 'updated_at']

    def _positive_rate(self, value, label):
        if value is not None and value <= 0:
            raise serializers.ValidationError(f'La tasa {label} debe ser mayor que cero.')
        return value

    def validate_usd_bs(self, value):
        return self._positive_rate(value, 'BCV dólar')

    def validate_eur_bs(self, value):
        return self._positive_rate(value, 'BCV euro')

    def validate_usdt_bs(self, value):
        return self._positive_rate(value, 'Binance')

    def _prev(self, obj):
        return DailyRate.objects.filter(date__lt=obj.date).order_by('-date').first()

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

    def validate_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto debe ser mayor que cero.')
        return value

    def validate_rate(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('La tasa debe ser mayor que cero.')
        return value


class AccountConversionSerializer(serializers.ModelSerializer):
    from_account_name = serializers.CharField(source='from_account.name', read_only=True)
    from_currency = serializers.CharField(source='from_account.currency', read_only=True)
    to_account_name = serializers.CharField(source='to_account.name', read_only=True)
    to_currency = serializers.CharField(source='to_account.currency', read_only=True)

    class Meta:
        model = AccountConversion
        fields = [
            'id', 'from_account', 'from_account_name', 'from_currency',
            'to_account', 'to_account_name', 'to_currency',
            'from_amount', 'to_amount', 'rate', 'notes', 'date', 'created_at',
        ]
        read_only_fields = ['created_at']
        extra_kwargs = {
            'to_amount': {'required': False, 'allow_null': True},
            'rate': {'required': False, 'allow_null': True},
        }

    def validate_from_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto a convertir debe ser mayor que cero.')
        return value

    def validate_to_amount(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError('El monto recibido debe ser mayor que cero.')
        return value

    def validate_rate(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError('La tasa debe ser mayor que cero.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        from_account = attrs.get('from_account')
        to_account = attrs.get('to_account')
        if from_account is not None and to_account is not None and from_account.pk == to_account.pk:
            raise serializers.ValidationError({'to_account': 'Elige una cuenta destino diferente.'})
        for field, account in (('from_account', from_account), ('to_account', to_account)):
            if account is None:
                continue
            if user is not None and account.user_id != user.id:
                raise serializers.ValidationError({field: 'Esta cuenta no te pertenece.'})
            if not account.is_active:
                raise serializers.ValidationError({field: 'La cuenta está inactiva.'})
        return attrs

    def create(self, validated_data):
        request = self.context.get('request')
        user = request.user
        try:
            return create_account_conversion(
                user=user,
                from_account=validated_data.get('from_account'),
                to_account=validated_data.get('to_account'),
                from_amount=validated_data.get('from_amount'),
                to_amount=validated_data.get('to_amount'),
                rate=validated_data.get('rate'),
                notes=validated_data.get('notes', ''),
                date=validated_data.get('date'),
            )
        except ValueError as exc:
            raise serializers.ValidationError({'detail': str(exc)})
