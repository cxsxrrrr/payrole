from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from reminders.telegram import (
    get_bot_token,
    telegram_api,
    telegram_webhook_secret,
)


class Command(BaseCommand):
    help = (
        'Registra (o consulta/elimina) el webhook del bot de Telegram. '
        'Requiere TELEGRAM_BOT_TOKEN en .env.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--url',
            default=settings.TELEGRAM_WEBHOOK_URL,
            help='URL pública HTTPS del webhook (por defecto TELEGRAM_WEBHOOK_URL).',
        )
        parser.add_argument('--info', action='store_true', help='Muestra la información actual del webhook.')
        parser.add_argument('--delete', action='store_true', help='Elimina el webhook.')

    def handle(self, *args, **options):
        if not get_bot_token():
            raise CommandError('TELEGRAM_BOT_TOKEN está vacío en .env.')

        if options['info']:
            data = telegram_api('getWebhookInfo')
            self.stdout.write(self.style.SUCCESS(str(data)))
            return

        if options['delete']:
            data = telegram_api('deleteWebhook', {'drop_pending_updates': False})
            self.stdout.write(self.style.SUCCESS(str(data)))
            return

        url = (options['url'] or '').strip()
        if not url.startswith('https://'):
            raise CommandError('La URL del webhook debe ser HTTPS.')

        data = telegram_api('setWebhook', {
            'url': url,
            'secret_token': telegram_webhook_secret(),
            'allowed_updates': ['message', 'callback_query'],
        })
        if not data.get('ok'):
            raise CommandError(f'Telegram rechazó el webhook: {data}')
        self.stdout.write(self.style.SUCCESS(f'Webhook registrado: {url}'))
        self.stdout.write(str(data))
