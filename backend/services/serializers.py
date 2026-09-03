from rest_framework import serializers
from .models import Service


class ServiceSerializer(serializers.ModelSerializer):
    payment_method_name = serializers.CharField(source='payment_method.name', read_only=True)

    class Meta:
        model = Service
        fields = '__all__'
        read_only_fields = ['user']
