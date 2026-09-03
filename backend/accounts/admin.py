from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User, Account


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    list_display = ['email', 'username', 'default_currency', 'is_staff']
    fieldsets = UserAdmin.fieldsets + (
        ('Payrole', {'fields': ('default_currency',)}),
    )


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'account_type', 'currency', 'balance', 'is_active']
    list_filter = ['account_type', 'currency', 'is_active']
    search_fields = ['name', 'user__email']
