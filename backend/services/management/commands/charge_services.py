from django.core.management.base import BaseCommand

from services.billing import process_due_services


class Command(BaseCommand):
    help = 'Cobra automaticamente los servicios activos cuya fecha de pago ya llego.'

    def handle(self, *args, **options):
        charged = process_due_services()
        self.stdout.write(self.style.SUCCESS(
            f'Servicios cobrados automaticamente: {charged}.'
        ))
