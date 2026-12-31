import re

from rest_framework import serializers
from django.contrib.auth.password_validation import validate_password
from .models import User, Account


class UserSerializer(serializers.ModelSerializer):
    telegram_linked = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'email', 'username', 'default_currency', 'first_name', 'last_name',
            'telegram_linked', 'telegram_username',
        ]
        read_only_fields = ['telegram_linked', 'telegram_username']

    def get_telegram_linked(self, obj):
        return bool(obj.telegram_chat_id)


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, validators=[validate_password])
    confirm_password = serializers.CharField(write_only=True)

    class Meta:
        model = User
        fields = ['email', 'username', 'password', 'confirm_password', 'first_name', 'last_name', 'default_currency']
        extra_kwargs = {
            'email': {'required': True},
            'username': {'required': False},
        }

    def validate(self, attrs):
        if attrs['password'] != attrs.pop('confirm_password'):
            raise serializers.ValidationError({'confirm_password': 'Las contraseñas no coinciden.'})
        if User.objects.filter(email=attrs['email']).exists():
            raise serializers.ValidationError({'email': 'Este email ya está registrado.'})
        return attrs

    def create(self, validated_data):
        password = validated_data.pop('password')
        username = validated_data.pop('username', None) or validated_data['email']
        user = User.objects.create_user(
            username=username,
            email=validated_data['email'],
            password=password,
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
            default_currency=validated_data.get('default_currency', 'USD'),
        )
        return user


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField()
    new_password = serializers.CharField(validators=[validate_password])

    def validate(self, attrs):
        if not self.context['request'].user.check_password(attrs['old_password']):
            raise serializers.ValidationError({'old_password': 'La contraseña actual es incorrecta.'})
        return attrs


class AccountSerializer(serializers.ModelSerializer):
    pending_in = serializers.SerializerMethodField()
    pending_out = serializers.SerializerMethodField()

    class Meta:
        model = Account
        fields = '__all__'
        read_only_fields = ['user']

    def validate_name(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('El nombre de la cuenta es obligatorio.')
        return value

    def validate_currency(self, value):
        value = (value or '').strip().upper()
        if not value:
            raise serializers.ValidationError('Indica una moneda.')
        return value

    def validate_last_four(self, value):
        value = (value or '').strip()
        if value and not re.fullmatch(r'\d{4}', value):
            raise serializers.ValidationError('Los últimos 4 dígitos deben ser exactamente 4 números.')
        return value

    def validate_expiry_date(self, value):
        value = (value or '').strip()
        if value and not re.fullmatch(r'\d{2}/\d{2}', value):
            raise serializers.ValidationError('Usa el formato MM/AA para el vencimiento.')
        return value

    def _pending(self, obj):
        # El ViewSet inyecta un mapa {account_id: totales} calculado en 1 consulta para toda la lista.
        pending_map = self.context.get('pending_totals')
        if pending_map is not None:
            return pending_map.get(obj.pk) or {'pending_in': 0, 'pending_out': 0}
        if not hasattr(obj, '_pending_cache'):
            from transactions.services import pending_totals
            obj._pending_cache = pending_totals(obj)
        return obj._pending_cache

    def get_pending_in(self, obj):
        return float(self._pending(obj)['pending_in'])

    def get_pending_out(self, obj):
        return float(self._pending(obj)['pending_out'])
