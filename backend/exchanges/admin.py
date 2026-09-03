from django.contrib import admin
from .models import CurrencyPair, ExchangeRate, ExchangeOperation


@admin.register(CurrencyPair)
class CurrencyPairAdmin(admin.ModelAdmin):
    list_display = ['base_currency', 'quote_currency', 'is_active']


@admin.register(ExchangeRate)
class ExchangeRateAdmin(admin.ModelAdmin):
    list_display = ['pair', 'rate', 'source', 'date']
    list_filter = ['pair']
    date_hierarchy = 'date'


@admin.register(ExchangeOperation)
class ExchangeOperationAdmin(admin.ModelAdmin):
    list_display = ['date', 'user', 'operation_type', 'pair', 'amount', 'rate', 'total', 'status']
    list_filter = ['operation_type', 'status']
    date_hierarchy = 'date'
