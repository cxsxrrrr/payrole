from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    NotificationViewSet, RecurringSplitExpenseViewSet, SplitExpenseViewSet,
    SplitGroupViewSet, SplitInvitationViewSet, SplitSettlementViewSet,
)

router = DefaultRouter()
router.register(r'groups', SplitGroupViewSet, basename='split-group')
router.register(r'expenses', SplitExpenseViewSet, basename='split-expense')
router.register(r'recurring-expenses', RecurringSplitExpenseViewSet, basename='split-recurring')
router.register(r'settlements', SplitSettlementViewSet, basename='split-settlement')
router.register(r'invitations', SplitInvitationViewSet, basename='split-invitation')
router.register(r'notifications', NotificationViewSet, basename='notification')

urlpatterns = [
    # Alias de compatibilidad: el resumen canónico vive en /groups/summary/,
    # pero versiones anteriores del frontend llamaban a /splits/summary/.
    path(
        'summary/',
        SplitGroupViewSet.as_view({'get': 'summary'}),
        name='split-summary-alias',
    ),
    path('', include(router.urls)),
]
