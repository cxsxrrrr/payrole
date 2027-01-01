from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    ReminderViewSet,
    native_disable,
    native_enable,
    native_reminders_pending,
    native_rotate,
    native_settings,
    telegram_status,
    telegram_link,
    telegram_unlink,
    telegram_test,
    telegram_webhook,
)

router = DefaultRouter()
router.register(r'reminders', ReminderViewSet, basename='reminder')

urlpatterns = [
    path('native/settings/', native_settings, name='native-settings'),
    path('native/enable/', native_enable, name='native-enable'),
    path('native/disable/', native_disable, name='native-disable'),
    path('native/rotate/', native_rotate, name='native-rotate'),
    path('native/pending/', native_reminders_pending, name='native-reminders-pending'),
    path('telegram/status/', telegram_status, name='telegram-status'),
    path('telegram/link/', telegram_link, name='telegram-link'),
    path('telegram/unlink/', telegram_unlink, name='telegram-unlink'),
    path('telegram/test/', telegram_test, name='telegram-test'),
    path('telegram/webhook/', telegram_webhook, name='telegram-webhook'),
    path('', include(router.urls)),
]
