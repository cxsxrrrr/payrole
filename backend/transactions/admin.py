from django.contrib import admin
from .models import Category, Transaction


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
