from celery import shared_task

from .services import process_due_reminders, send_due_reminder_notifications


@shared_task
def run_due_reminders():
    return {
        'created': process_due_reminders(),
        'notifications': send_due_reminder_notifications(),
    }
