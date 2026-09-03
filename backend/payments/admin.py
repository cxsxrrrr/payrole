from django.contrib import admin
from .models import PaymentMethod, Payment


@admin.register(PaymentMethod)
class PaymentMethodAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'method_type', 'provider', 'is_default', 'is_active']
    list_filter = ['method_type', 'is_default', 'is_active']


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ['created_at', 'user', 'payment_method', 'amount', 'currency', 'status', 'service']
    list_filter = ['status', 'currency']
    date_hierarchy = 'created_at'
