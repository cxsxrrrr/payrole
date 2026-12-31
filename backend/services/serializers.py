from rest_framework import serializers
from .models import Service


class ServiceSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source='account.name', read_only=True)

    class Meta:
        model = Service
        fields = '__all__'
        read_only_fields = ['user']
        extra_kwargs = {
            'account': {'required': False, 'allow_null': True},
        }

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        account = attrs.get('account', getattr(self.instance, 'account', None))
        currency = attrs.get('currency', getattr(self.instance, 'currency', 'USD'))
        if account is not None and user is not None and account.user_id != user.id:
            raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
        if account is not None and currency and account.currency != currency:
            raise serializers.ValidationError({
                'account': f'La cuenta debe estar en {currency} para este servicio.',
            })
        return attrs
