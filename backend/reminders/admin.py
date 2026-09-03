from django.contrib import admin
from .models import Reminder


@admin.register(Reminder)
class ReminderAdmin(admin.ModelAdmin):
    list_display = ['title', 'user', 'due_date', 'frequency', 'status']
    list_filter = ['status', 'frequency']
    search_fields = ['title', 'user__email']
    date_hierarchy = 'due_date'
