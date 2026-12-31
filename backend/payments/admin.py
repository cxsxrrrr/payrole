from django.contrib import admin
from .models import Payment


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ['created_at', 'user', 'account', 'amount', 'currency', 'status', 'service']
    list_filter = ['status', 'currency']
    date_hierarchy = 'created_at'
