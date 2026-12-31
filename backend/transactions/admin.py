from django.contrib import admin
from .models import Category, Transaction, RecurringIncome


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'transaction_type', 'is_default']
    list_filter = ['transaction_type', 'is_default']


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ['date', 'user', 'transaction_type', 'amount', 'account', 'category', 'status']
    list_filter = ['transaction_type', 'status', 'date']
    search_fields = ['description', 'user__email']
    date_hierarchy = 'date'


@admin.register(RecurringIncome)
class RecurringIncomeAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'account', 'amount', 'currency', 'frequency', 'next_date', 'status']
    list_filter = ['status', 'frequency', 'currency']
    search_fields = ['name', 'user__email']
