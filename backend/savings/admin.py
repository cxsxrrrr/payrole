from django.contrib import admin

from .models import SavingsEntry, SavingsGoal, SavingsSettings


@admin.register(SavingsGoal)
class SavingsGoalAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'target_amount', 'currency', 'status', 'target_date']
    list_filter = ['status', 'priority', 'currency']
    search_fields = ['name', 'description', 'user__email']


@admin.register(SavingsEntry)
class SavingsEntryAdmin(admin.ModelAdmin):
    list_display = ['goal', 'amount', 'date', 'note']
    list_filter = ['date']
    search_fields = ['goal__name', 'note']


@admin.register(SavingsSettings)
class SavingsSettingsAdmin(admin.ModelAdmin):
    list_display = ['user', 'annual_rate', 'initial_amount', 'monthly_contribution', 'term_months', 'currency']
