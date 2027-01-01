from django.core.management.base import BaseCommand

from splits.services import process_due_recurring_split_expenses


class Command(BaseCommand):
    help = 'Genera los gastos compartidos recurrentes vencidos y los acumula en cada grupo.'

    def handle(self, *args, **options):
        created = process_due_recurring_split_expenses()
        self.stdout.write(self.style.SUCCESS(
            f'Gastos compartidos recurrentes generados: {created}.'
        ))
