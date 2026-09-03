from django.contrib import admin
from .models import Service


@admin.register(Service)
class ServiceAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'amount', 'currency', 'billing_cycle', 'next_payment_date', 'status']
    list_filter = ['status', 'billing_cycle']
    search_fields = ['name', 'user__email']
    date_hierarchy = 'next_payment_date'
