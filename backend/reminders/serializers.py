from rest_framework import serializers
from .models import Reminder


class ReminderSerializer(serializers.ModelSerializer):
    service_name = serializers.CharField(source='service.name', read_only=True)

    class Meta:
        model = Reminder
        fields = '__all__'
        read_only_fields = ['user']

    def validate_title(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('El título del recordatorio es obligatorio.')
        return value

    def validate_service(self, service):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if service is not None and user is not None and service.user_id != user.id:
            raise serializers.ValidationError('Este servicio no te pertenece.')
        return service
