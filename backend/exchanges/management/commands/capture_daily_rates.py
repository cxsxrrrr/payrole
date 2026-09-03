from django.core.management.base import BaseCommand
from exchanges.tasks import capture_daily_rates


class Command(BaseCommand):
    help = 'Captura el registro diario de tasas (BCV + P2P) si hoy aun no existe (alternativa a Celery).'

    def handle(self, *args, **options):
        created = capture_daily_rates()
        self.stdout.write(self.style.SUCCESS(f'Registros diarios capturados: {created}'))
