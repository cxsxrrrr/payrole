from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    SavingsEntryViewSet,
    SavingsGoalViewSet,
    savings_settings,
    savings_simulate,
)

router = DefaultRouter()
router.register(r'goals', SavingsGoalViewSet, basename='savings-goal')
router.register(r'entries', SavingsEntryViewSet, basename='savings-entry')

urlpatterns = [
    path('settings/', savings_settings, name='savings-settings'),
    path('simulate/', savings_simulate, name='savings-simulate'),
    path('', include(router.urls)),
]
