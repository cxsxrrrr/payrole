from django.core.management.base import BaseCommand
from reminders.services import process_due_reminders, send_due_reminder_emails


class Command(BaseCommand):
    help = 'Envia recordatorios vencidos por email (Resend) y crea los automaticos de servicios activos.'

    def handle(self, *args, **options):
        created = process_due_reminders()
        result = send_due_reminder_emails()
        self.stdout.write(self.style.SUCCESS(
            f'Recordatorios creados: {created} · emails enviados: {result["sent"]} · omitidos: {result["skipped"]}'
        ))
        if not __import__('django.conf').settings.RESEND_API_KEY:
            self.stdout.write('Aviso: RESEND_API_KEY vacio en .env — los emails no se envían.')
