from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import SplitExpenseViewSet, SplitGroupViewSet, SplitSettlementViewSet

router = DefaultRouter()
router.register(r'groups', SplitGroupViewSet, basename='split-group')
router.register(r'expenses', SplitExpenseViewSet, basename='split-expense')
router.register(r'settlements', SplitSettlementViewSet, basename='split-settlement')

urlpatterns = [
    path('', include(router.urls)),
]
