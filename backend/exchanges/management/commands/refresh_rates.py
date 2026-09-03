from django.core.management.base import BaseCommand
from exchanges.services import build_board


class Command(BaseCommand):
    help = 'Refresca tasas live (Binance) y muestra el board.'

    def handle(self, *args, **options):
        board = build_board(force=True)
        self.stdout.write(self.style.SUCCESS('Tasas actualizadas:'))
        for row in board:
            self.stdout.write(f"  {row['pair']}: {row['rate']} ({row['source']})")
