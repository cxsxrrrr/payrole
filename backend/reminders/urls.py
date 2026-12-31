from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    ReminderViewSet,
    telegram_status,
    telegram_link,
    telegram_unlink,
    telegram_test,
    telegram_webhook,
)

router = DefaultRouter()
router.register(r'reminders', ReminderViewSet, basename='reminder')

urlpatterns = [
    path('telegram/status/', telegram_status, name='telegram-status'),
    path('telegram/link/', telegram_link, name='telegram-link'),
    path('telegram/unlink/', telegram_unlink, name='telegram-unlink'),
    path('telegram/test/', telegram_test, name='telegram-test'),
    path('telegram/webhook/', telegram_webhook, name='telegram-webhook'),
    path('', include(router.urls)),
]
