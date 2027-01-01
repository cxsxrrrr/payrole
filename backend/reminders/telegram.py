"""Integración con el bot de Telegram para enlazar cuentas y enviar recordatorios."""
import hashlib
import hmac
import logging
import secrets
from datetime import timedelta
from html import escape

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

LINK_CODE_TTL_MINUTES = 15
LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
LINK_CODE_LENGTH = 10
API_BASE = 'https://api.telegram.org'


def get_bot_token():
    return (getattr(settings, 'TELEGRAM_BOT_TOKEN', '') or '').strip()


def get_bot_username():
    return (getattr(settings, 'TELEGRAM_BOT_USERNAME', '') or '').strip().lstrip('@')


def telegram_webhook_secret():
    """Secreto para el header X-Telegram-Bot-Api-Secret-Token.

    Si TELEGRAM_WEBHOOK_SECRET está definido se usa tal cual; si no, se deriva
    del token del bot para que el webhook y el comando de configuración
    coincidan sin necesidad de una variable adicional.
    """
    configured = (getattr(settings, 'TELEGRAM_WEBHOOK_SECRET', '') or '').strip()
    if configured:
        return configured
    token = get_bot_token()
    if not token:
        return ''
    digest = hashlib.sha256(f'payrole-telegram:{token}'.encode('utf-8')).hexdigest()
    return digest[:48]


def telegram_api(method, payload=None, timeout=10):
    """Llama a la Bot API. Devuelve {'ok': bool, 'result'|'description': ...}."""
    token = get_bot_token()
    if not token:
        return {'ok': False, 'description': 'not_configured'}
    try:
        resp = requests.post(
            f'{API_BASE}/bot{token}/{method}',
            json=payload or {},
            timeout=timeout,
        )
        try:
            data = resp.json()
        except ValueError:
            data = {'ok': False, 'description': f'HTTP {resp.status_code}'}
        if not isinstance(data, dict):
            data = {'ok': False, 'description': 'Respuesta inválida de Telegram'}
        return data
    except requests.RequestException as exc:
        logger.warning('Telegram API error en %s: %s', method, exc)
        return {'ok': False, 'description': 'network_error'}


def build_link_url(code):
    return f'https://t.me/{get_bot_username()}?start={code}'


def generate_link_code(user):
    """Genera un código temporal de un solo uso para enlazar Telegram."""
    now = timezone.now()
    code = ''.join(secrets.choice(LINK_CODE_ALPHABET) for _ in range(LINK_CODE_LENGTH))
    user.telegram_link_code = code
    user.telegram_link_expires_at = now + timedelta(minutes=LINK_CODE_TTL_MINUTES)
    user.save(update_fields=['telegram_link_code', 'telegram_link_expires_at'])
    return code


def link_telegram_chat(user, chat_id, username=''):
    """Vincula el chat de Telegram a la cuenta y libera el chat de cualquier otra."""
    with transaction.atomic():
        from accounts.models import User

        User.objects.filter(telegram_chat_id=chat_id).exclude(pk=user.pk).update(
            telegram_chat_id=None,
            telegram_username='',
            telegram_linked_at=None,
        )
        user.telegram_chat_id = chat_id
        user.telegram_username = (username or '').strip()[:64]
        user.telegram_linked_at = timezone.now()
        user.telegram_link_code = ''
        user.telegram_link_expires_at = None
        user.save(update_fields=[
            'telegram_chat_id', 'telegram_username', 'telegram_linked_at',
            'telegram_link_code', 'telegram_link_expires_at',
        ])


def unlink_telegram_chat(user):
    user.telegram_chat_id = None
    user.telegram_username = ''
    user.telegram_linked_at = None
    user.telegram_link_code = ''
    user.telegram_link_expires_at = None
    user.save(update_fields=[
        'telegram_chat_id', 'telegram_username', 'telegram_linked_at',
        'telegram_link_code', 'telegram_link_expires_at',
    ])


def _reminder_keyboard(reminder):
    return {
        'inline_keyboard': [[
            {'text': '✅ Hecho', 'callback_data': f'r:done:{reminder.pk}'},
            {'text': '⏰ Posponer 1 día', 'callback_data': f'r:snooze:{reminder.pk}'},
        ]],
    }


def build_reminder_message(reminder):
    lines = [f'🔔 <b>{escape(reminder.title)}</b>']
    if reminder.message:
        lines.append(escape(reminder.message))
    due = timezone.localtime(reminder.due_date).strftime('%d/%m/%Y %H:%M')
    lines.append(f'🕒 <b>Vence:</b> {due}')
    if reminder.service:
        lines.append(
            f'💵 <b>Monto:</b> {escape(str(reminder.service.amount))} '
            f'{escape(reminder.service.currency)}'
        )
        vence = reminder.service.next_payment_date.strftime('%d/%m/%Y')
        lines.append(f'📅 <b>Pago del servicio:</b> {vence}')
    lines.append('\n<i>Payrole · Recordatorios</i>')
    return '\n'.join(lines)


def send_reminder_telegram(reminder, finalize=True):
    """Envía el recordatorio por Telegram al usuario enlazado.

    Devuelve: 'sent' | 'not_configured' | 'not_linked' | 'provider_error'.
    """
    if not get_bot_token():
        return 'not_configured'
    chat_id = reminder.user.telegram_chat_id
    if not chat_id:
        return 'not_linked'
    data = telegram_api('sendMessage', {
        'chat_id': chat_id,
        'text': build_reminder_message(reminder),
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
        'reply_markup': _reminder_keyboard(reminder),
    })
    if data.get('ok'):
        if finalize:
            from .services import finalize_reminder_after_send
            finalize_reminder_after_send(reminder)
        return 'sent'
    logger.warning('No se pudo enviar recordatorio %s por Telegram: %s', reminder.pk, data.get('description'))
    return 'provider_error'


def send_telegram_test(user):
    """Manda un mensaje de prueba al chat enlazado del usuario."""
    if not get_bot_token():
        return 'not_configured', 'El bot de Telegram no está configurado en el servidor.'
    if not user.telegram_chat_id:
        return 'not_linked', 'Tu cuenta no tiene Telegram enlazado.'
    data = telegram_api('sendMessage', {
        'chat_id': user.telegram_chat_id,
        'text': '🔔 <b>Mensaje de prueba de Payrole</b>\nSi ves esto, tus recordatorios llegarán a este chat.',
        'parse_mode': 'HTML',
    })
    if data.get('ok'):
        return 'sent', 'Mensaje de prueba enviado.'
    return 'provider_error', 'Telegram devolvió un error. Intenta de nuevo.'


def send_telegram_html(user, html_text):
    """Envía un mensaje HTML al chat de Telegram enlazado del usuario (si tiene)."""
    chat_id = getattr(user, 'telegram_chat_id', None)
    if not chat_id or not get_bot_token():
        return False
    data = telegram_api('sendMessage', {
        'chat_id': chat_id,
        'text': html_text,
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
    })
    return bool(data.get('ok'))


def _send(chat_id, text, reply_markup=None):
    payload = {'chat_id': chat_id, 'text': text, 'parse_mode': 'HTML', 'disable_web_page_preview': True}
    if reply_markup is not None:
        payload['reply_markup'] = reply_markup
    return telegram_api('sendMessage', payload)


def _help_text():
    return (
        '<b>Payrole · Bot de recordatorios</b>\n\n'
        'Para enlazar tu cuenta entra a Payrole → Recordatorios → Telegram y pulsa '
        '«Conectar Telegram». También puedes enviar <code>/start CÓDIGO</code> con el código que te muestre la app.\n\n'
        'Comandos:\n'
        '/estado · ver tu cuenta enlazada y recordatorios pendientes\n'
        '/desenlazar · dejar de recibir recordatorios en este chat\n'
        '/ayuda · mostrar esta ayuda'
    )


def _handle_start(chat_id, username, arg):
    from accounts.models import User
    from .models import Reminder

    if not arg:
        user = User.objects.filter(telegram_chat_id=chat_id).first()
        if user:
            text = (
                f'✅ Tu Telegram ya está enlazado a <b>{escape(user.email or user.username)}</b>.\n'
                'Usa /estado para ver tus recordatorios pendientes.'
            )
        else:
            text = (
                'Para enlazar tu cuenta abre Payrole → <b>Recordatorios</b> → <b>Telegram</b> '
                'y pulsa «Conectar Telegram». Ahí te daré un código de un solo uso.'
            )
        _send(chat_id, text)
        return 'start_info'

    code = arg.split()[0].strip().upper()
    now = timezone.now()
    user = User.objects.filter(telegram_link_code__iexact=code).first()
    if user is None:
        _send(chat_id, '❌ Ese código no es válido. Genera uno nuevo en Payrole → Recordatorios → Telegram.')
        return 'start_invalid'
    if user.telegram_link_expires_at and user.telegram_link_expires_at <= now:
        User.objects.filter(pk=user.pk).update(telegram_link_code='', telegram_link_expires_at=None)
        _send(chat_id, '⌛ El código expiró. Genera uno nuevo en Payrole → Recordatorios → Telegram.')
        return 'start_expired'

    # Nunca permitir que un chat controle dos cuentas: si ya estaba enlazado a
    # otra, se libera antes de vincular la nueva cuenta.
    link_telegram_chat(user, chat_id, username)
    pending = Reminder.objects.filter(user=user, status='pending').count()
    account = escape(user.email or user.username)
    _send(
        chat_id,
        f'✅ <b>¡Telegram enlazado!</b>\nTu cuenta <b>{account}</b> recibirá aquí sus recordatorios.\n'
        f'Recordatorios pendientes: <b>{pending}</b>.\n\n'
        'Comandos: /estado · /desenlazar',
    )
    return 'linked'


def _handle_status(chat_id):
    from accounts.models import User
    from .models import Reminder

    user = User.objects.filter(telegram_chat_id=chat_id).first()
    if not user:
        _send(chat_id, 'Tu Telegram no está enlazado a ninguna cuenta de Payrole. Enlázalo desde la app → Recordatorios → Telegram.')
        return 'status_unlinked'
    pending = list(
        Reminder.objects.filter(user=user, status='pending').order_by('due_date')[:5]
    )
    count = Reminder.objects.filter(user=user, status='pending').count()
    lines = [f'✅ Enlazado a <b>{escape(user.email or user.username)}</b>', f'Recordatorios pendientes: <b>{count}</b>']
    for reminder in pending:
        due = timezone.localtime(reminder.due_date).strftime('%d/%m/%Y %H:%M')
        lines.append(f'• {escape(reminder.title)} · {due}')
    _send(chat_id, '\n'.join(lines))
    return 'status'


def _handle_unlink(chat_id):
    from accounts.models import User

    user = User.objects.filter(telegram_chat_id=chat_id).first()
    if not user:
        _send(chat_id, 'Este chat no está enlazado a ninguna cuenta de Payrole.')
        return 'unlink_none'
    unlink_telegram_chat(user)
    _send(chat_id, '👋 Listo. Tu cuenta de Payrole quedó desenlazada y ya no recibirás recordatorios en este chat.')
    return 'unlinked'


def _handle_callback(callback_query):
    from .models import Reminder

    cq_id = callback_query.get('id')
    data = (callback_query.get('data') or '').strip()
    message = callback_query.get('message') or {}
    chat_id = (message.get('chat') or {}).get('id')
    message_id = message.get('message_id')
    original_text = message.get('text') or ''

    def answer(text, show_alert=False):
        if cq_id:
            telegram_api('answerCallbackQuery', {
                'callback_query_id': cq_id,
                'text': text,
                'show_alert': show_alert,
            })

    if not chat_id or not data.startswith('r:'):
        answer('Acción no válida')
        return 'callback_invalid'

    parts = data.split(':')
    if len(parts) != 3 or parts[1] not in ('done', 'snooze'):
        answer('Acción no válida')
        return 'callback_invalid'
    action, reminder_id = parts[1], parts[2]
    reminder = (
        Reminder.objects.select_related('user')
        .filter(pk=reminder_id, user__telegram_chat_id=chat_id)
        .first()
    )
    if reminder is None:
        answer('Este recordatorio no pertenece a tu cuenta.', show_alert=True)
        return 'callback_forbidden'

    if action == 'done':
        reminder.status = 'dismissed'
        reminder.save(update_fields=['status'])
        answer('Recordatorio marcado como hecho ✅')
        suffix = '\n\n✅ <b>Hecho</b>'
    else:
        reminder.due_date += timedelta(days=1)
        reminder.status = 'pending'
        reminder.save(update_fields=['due_date', 'status'])
        answer('Recordatorio pospuesto 1 día ⏰')
        suffix = '\n\n⏰ <b>Pospuesto 1 día</b>'

    if message_id:
        telegram_api('editMessageText', {
            'chat_id': chat_id,
            'message_id': message_id,
            'text': f'{original_text}{suffix}',
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
            'reply_markup': {'inline_keyboard': []},
        })
    return f'callback_{action}'


def handle_telegram_update(update):
    """Procesa una actualización del webhook de Telegram."""
    if not isinstance(update, dict):
        return 'invalid'

    if 'callback_query' in update:
        return _handle_callback(update['callback_query'])

    message = update.get('message') or {}
    chat = message.get('chat') or {}
    text = (message.get('text') or '').strip()
    chat_id = chat.get('id')
    if not chat_id or not text:
        return 'ignored'
    if chat.get('type') != 'private':
        return 'ignored'

    username = chat.get('username') or ''
    first, _, rest = text.partition(' ')
    command = first.split('@')[0].lower()
    arg = rest.strip()

    if command == '/start':
        return _handle_start(chat_id, username, arg)
    if command == '/estado':
        return _handle_status(chat_id)
    if command in ('/desenlazar', '/unlink'):
        return _handle_unlink(chat_id)
    if command in ('/ayuda', '/help'):
        _send(chat_id, _help_text())
        return 'help'
    _send(
        chat_id,
        'No entendí ese mensaje. Usa /ayuda para ver los comandos o enlaza tu cuenta desde Payrole → Recordatorios → Telegram.',
    )
    return 'unknown'


def telegram_header_secret_valid(received):
    expected = telegram_webhook_secret()
    if not expected or not received:
        return False
    return hmac.compare_digest(str(received), expected)
