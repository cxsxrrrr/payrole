from django.conf import settings
from django.core.management.base import BaseCommand
from reminders.services import process_due_reminders, send_due_reminder_notifications


class Command(BaseCommand):
    help = 'Envia recordatorios vencidos por Telegram (respaldo email) y crea los automaticos de servicios activos.'

    def handle(self, *args, **options):
        created = process_due_reminders()
        result = send_due_reminder_notifications()
        self.stdout.write(self.style.SUCCESS(
            f'Recordatorios creados: {created} · enviados: {result["sent"]} '
            f'(Telegram: {result["telegram"]}, email: {result["email"]}) · omitidos: {result["skipped"]}'
        ))
        if not settings.TELEGRAM_BOT_TOKEN:
            self.stdout.write('Aviso: TELEGRAM_BOT_TOKEN vacio en .env — los recordatorios no se envian por Telegram.')
        if not settings.RESEND_API_KEY:
            self.stdout.write('Aviso: RESEND_API_KEY vacio en .env — el respaldo por email no se envia.')
