from celery import shared_task

from .services import retry_stuck_payments


@shared_task
def retry_pending_payments():
    return retry_stuck_payments()
