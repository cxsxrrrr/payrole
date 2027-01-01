from rest_framework import serializers
from .models import Service


class ServiceSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source='account.name', read_only=True)
    account_currency = serializers.CharField(source='account.currency', read_only=True)
    rate_source_display = serializers.CharField(source='get_rate_source_display', read_only=True)

    class Meta:
        model = Service
        fields = '__all__'
        read_only_fields = ['user']
        extra_kwargs = {
            'account': {'required': False, 'allow_null': True},
        }

    def validate_name(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('El nombre del servicio es obligatorio.')
        return value

    def validate_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto del servicio debe ser mayor que cero.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        account = attrs.get('account', getattr(self.instance, 'account', None))
        currency = attrs.get('currency', getattr(self.instance, 'currency', 'USD'))
        pay_in_bolivares = attrs.get(
            'pay_in_bolivares', getattr(self.instance, 'pay_in_bolivares', False),
        )
        if currency == 'VES':
            pay_in_bolivares = False
            attrs['pay_in_bolivares'] = False
        if pay_in_bolivares and currency not in ('USD', 'USDT', 'EUR'):
            raise serializers.ValidationError({
                'pay_in_bolivares': 'Solo los servicios en USD, USDT o EUR pueden pagarse en bolívares.',
            })
        if account is not None and user is not None and account.user_id != user.id:
            raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
        if account is not None and not account.is_active:
            raise serializers.ValidationError({'account': 'La cuenta está inactiva.'})
        if account is not None and currency:
            if pay_in_bolivares and currency != 'VES':
                if account.currency not in ('VES', 'USD', 'USDT'):
                    raise serializers.ValidationError({
                        'account': 'Para pagar en bolívares usa una cuenta en VES, USD o USDT.',
                    })
            elif account.currency != currency:
                raise serializers.ValidationError({
                    'account': f'La cuenta debe estar en {currency} para pagar este servicio directamente.',
                })
        return attrs
