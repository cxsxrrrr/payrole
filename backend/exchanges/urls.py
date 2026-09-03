from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    CurrencyPairViewSet,
    ExchangeRateViewSet,
    ExchangeOperationViewSet,
    DailyRateViewSet,
)

router = DefaultRouter()
router.register(r'currency-pairs', CurrencyPairViewSet, basename='currency-pair')
router.register(r'exchange-rates', ExchangeRateViewSet, basename='exchange-rate')
router.register(r'exchange-operations', ExchangeOperationViewSet, basename='exchange-operation')
router.register(r'daily-rates', DailyRateViewSet, basename='daily-rate')

urlpatterns = [
    path('', include(router.urls)),
]
