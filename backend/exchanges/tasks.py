from celery import shared_task

from .services import build_board, capture_today_if_missing


@shared_task
def refresh_live_rates():
    return build_board(force=True)


@shared_task
def capture_daily_rates():
    """Captura el registro diario general (solo si hoy no existe ya)."""
    row = capture_today_if_missing()
    return 1 if row is not None else 0
