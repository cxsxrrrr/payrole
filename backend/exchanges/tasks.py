from celery import shared_task

from django.utils import timezone
from accounts.models import User
from .models import DailyRate
from .services import build_board, capture_today_if_missing


@shared_task
def refresh_live_rates():
    return build_board(force=True)


@shared_task
def capture_daily_rates():
    """Captura el registro diario (solo si hoy no existe ya). Task + management command."""
    created = 0
    for user in User.objects.filter(is_active=True):
        row = capture_today_if_missing(user)
        if row is not None:
            created += 1
    return created
