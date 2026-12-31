from celery import shared_task

from .billing import process_due_services


@shared_task
def run_due_services():
    return process_due_services()
