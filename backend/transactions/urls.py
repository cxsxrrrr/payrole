from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import CategoryViewSet, TransactionViewSet, RecurringIncomeViewSet

router = DefaultRouter()
router.register(r'categories', CategoryViewSet, basename='category')
router.register(r'transactions', TransactionViewSet, basename='transaction')
router.register(r'recurring', RecurringIncomeViewSet, basename='recurring-income')

urlpatterns = [
    path('', include(router.urls)),
]
