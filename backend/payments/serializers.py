from rest_framework import serializers
from .models import Payment


class PaymentSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source='account.name', read_only=True)
    service_name = serializers.CharField(source='service.name', read_only=True)

    class Meta:
        model = Payment
        fields = '__all__'
        read_only_fields = ['user']
        extra_kwargs = {
            'account': {'required': True, 'allow_null': False},
        }

    def validate_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto del pago debe ser mayor que cero.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        account = attrs.get('account', getattr(self.instance, 'account', None))
        service = attrs.get('service', getattr(self.instance, 'service', None))
        currency = attrs.get('currency', getattr(self.instance, 'currency', None))

        if account is not None and user is not None and account.user_id != user.id:
            raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
        if account is not None and not account.is_active:
            raise serializers.ValidationError({'account': 'La cuenta está inactiva.'})
        if service is not None and user is not None and service.user_id != user.id:
            raise serializers.ValidationError({'service': 'Este servicio no te pertenece.'})

        if account is not None:
            if self.instance is None and 'currency' not in attrs:
                attrs['currency'] = account.currency
                currency = account.currency
            if currency and currency != account.currency:
                raise serializers.ValidationError({
                    'currency': f'La moneda del pago debe coincidir con la de la cuenta ({account.currency}).',
                })
        return attrs
