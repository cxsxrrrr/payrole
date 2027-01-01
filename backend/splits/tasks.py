from celery import shared_task

from .services import process_due_recurring_split_expenses


@shared_task
def run_recurring_split_expenses():
    return process_due_recurring_split_expenses()
