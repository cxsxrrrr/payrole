from django.contrib import admin

from .models import (
    ExpenseShare, GroupMember, Notification, SplitExpense, SplitGroup,
    SplitInvitation, SplitSettlement,
)


class GroupMemberInline(admin.TabularInline):
    model = GroupMember
    extra = 1


class SplitInvitationInline(admin.TabularInline):
    model = SplitInvitation
    extra = 0
    readonly_fields = ('created_at', 'responded_at')


@admin.register(SplitGroup)
class SplitGroupAdmin(admin.ModelAdmin):
    list_display = ('name', 'user', 'currency', 'created_at')
    search_fields = ('name', 'user__email')
    inlines = [GroupMemberInline, SplitInvitationInline]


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
    list_display = ('group', 'from_member', 'to_member', 'amount', 'account', 'date')
    search_fields = ('group__name',)


@admin.register(SplitInvitation)
class SplitInvitationAdmin(admin.ModelAdmin):
    list_display = ('group', 'invited_by', 'invited_user', 'status', 'created_at', 'responded_at')
    list_filter = ('status',)
    search_fields = ('group__name', 'invited_by__email', 'invited_user__email')


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ('user', 'kind', 'title', 'is_read', 'created_at')
    list_filter = ('kind', 'is_read')
    search_fields = ('user__email', 'title', 'message')
