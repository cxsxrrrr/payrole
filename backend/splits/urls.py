from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    NotificationViewSet, SplitExpenseViewSet, SplitGroupViewSet,
    SplitInvitationViewSet, SplitSettlementViewSet,
)

router = DefaultRouter()
router.register(r'groups', SplitGroupViewSet, basename='split-group')
router.register(r'expenses', SplitExpenseViewSet, basename='split-expense')
router.register(r'settlements', SplitSettlementViewSet, basename='split-settlement')
router.register(r'invitations', SplitInvitationViewSet, basename='split-invitation')
router.register(r'notifications', NotificationViewSet, basename='notification')

urlpatterns = [
    path('', include(router.urls)),
]
