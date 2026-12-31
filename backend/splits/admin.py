from django.contrib import admin

from .models import ExpenseShare, GroupMember, SplitExpense, SplitGroup, SplitSettlement


class GroupMemberInline(admin.TabularInline):
    model = GroupMember
    extra = 1


@admin.register(SplitGroup)
class SplitGroupAdmin(admin.ModelAdmin):
    list_display = ('name', 'user', 'currency', 'created_at')
    search_fields = ('name', 'user__email')
    inlines = [GroupMemberInline]


class ExpenseShareInline(admin.TabularInline):
    model = ExpenseShare
    extra = 0


@admin.register(SplitExpense)
class SplitExpenseAdmin(admin.ModelAdmin):
    list_display = ('description', 'group', 'amount', 'currency', 'paid_by', 'split_method', 'date')
    list_filter = ('split_method', 'currency')
    search_fields = ('description', 'group__name')
    inlines = [ExpenseShareInline]


@admin.register(SplitSettlement)
class SplitSettlementAdmin(admin.ModelAdmin):
    list_display = ('group', 'from_member', 'to_member', 'amount', 'date')
    search_fields = ('group__name',)
