from celery import shared_task

from .recurring import process_due_recurring_incomes


@shared_task
def run_recurring_incomes():
    return process_due_recurring_incomes()
