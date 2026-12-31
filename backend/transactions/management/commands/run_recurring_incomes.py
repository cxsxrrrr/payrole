from django.core.management.base import BaseCommand

from transactions.recurring import process_due_recurring_incomes


class Command(BaseCommand):
    help = 'Genera las transacciones de los ingresos recurrentes vencidos (nomina, etc.).'

    def handle(self, *args, **options):
        created = process_due_recurring_incomes()
        self.stdout.write(self.style.SUCCESS(
            f'Ingresos recurrentes procesados: {created} transaccion(es) creada(s).'
        ))
