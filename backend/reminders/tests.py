from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from services.models import Service
from .models import Reminder
from .services import send_due_reminder_notifications
from .telegram import (
    generate_link_code,
    handle_telegram_update,
    link_telegram_chat,
    telegram_webhook_secret,
)

BOT_SETTINGS = dict(
    TELEGRAM_BOT_TOKEN='123456:TEST-TOKEN',
    TELEGRAM_BOT_USERNAME='payrolevebot',
    TELEGRAM_WEBHOOK_SECRET='',
)


@override_settings(**BOT_SETTINGS)
class TelegramLinkTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='ana', email='ana@example.com', password='x'
        )
        self.other = User.objects.create_user(
            username='luis', email='luis@example.com', password='x'
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _update(self, text, chat_id=348742582, username='ceftones'):
        return {
            'update_id': 1,
            'message': {
                'message_id': 10,
                'chat': {'id': chat_id, 'type': 'private', 'first_name': 'c!', 'username': username},
                'text': text,
            },
        }

    def test_link_endpoint_generates_deep_link_and_status(self):
        res = self.client.post('/api/reminders/telegram/link/')
        self.assertEqual(res.status_code, 200)
        code = res.data['code']
        self.assertIn('https://t.me/payrolevebot?start=', res.data['deep_link'])
        self.assertIn(code, res.data['deep_link'])

        status = self.client.get('/api/reminders/telegram/status/')
        self.assertFalse(status.data['linked'])

    def test_webhook_links_chat_and_only_that_user_is_linked(self):
        code = generate_link_code(self.user)
        sent = []

        def fake_api(method, payload=None, timeout=10):
            sent.append((method, payload))
            return {'ok': True, 'result': {}}

        with patch('reminders.telegram.telegram_api', side_effect=fake_api):
            result = handle_telegram_update(self._update(f'/start {code}'))

        self.assertEqual(result, 'linked')
        self.user.refresh_from_db()
        self.other.refresh_from_db()
        self.assertEqual(self.user.telegram_chat_id, 348742582)
        self.assertEqual(self.user.telegram_username, 'ceftones')
        self.assertIsNone(self.other.telegram_chat_id)
        self.assertEqual(self.user.telegram_link_code, '')
        self.assertTrue(self.user.telegram_linked_at)
        self.assertEqual(sent[0][0], 'sendMessage')
        self.assertIn('enlazado', sent[0][1]['text'])
        self.assertEqual(sent[0][1]['chat_id'], 348742582)

        status = self.client.get('/api/reminders/telegram/status/')
        self.assertTrue(status.data['linked'])

    def test_webhook_rejects_invalid_or_expired_code(self):
        self.user.telegram_link_code = 'BADCODE'
        self.user.telegram_link_expires_at = timezone.now() - timedelta(minutes=1)
        self.user.save()
        sent = []

        def fake_api(method, payload=None, timeout=10):
            sent.append(payload)
            return {'ok': True}

        with patch('reminders.telegram.telegram_api', side_effect=fake_api):
            result = handle_telegram_update(self._update('/start BADCODE'))

        self.assertEqual(result, 'start_expired')
        self.user.refresh_from_db()
        self.assertIsNone(self.user.telegram_chat_id)
        self.assertIn('expiró', sent[0]['text'])

    def test_webhook_requires_secret_header(self):
        client = APIClient()
        res = client.post(
            '/api/reminders/telegram/webhook/',
            {'update_id': 1},
            format='json',
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN='wrong',
        )
        self.assertEqual(res.status_code, 403)

        secret = telegram_webhook_secret()
        with patch('reminders.views.tg.handle_telegram_update') as handler:
            res = client.post(
                '/api/reminders/telegram/webhook/',
                {'update_id': 1},
                format='json',
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
        self.assertEqual(res.status_code, 200)
        handler.assert_called_once()

    def test_webhook_moves_chat_to_new_account_instead_of_duplicating(self):
        link_telegram_chat(self.other, 348742582, 'ceftones')
        code = generate_link_code(self.user)
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            handle_telegram_update(self._update(f'/start {code}'))
        self.user.refresh_from_db()
        self.other.refresh_from_db()
        self.assertEqual(self.user.telegram_chat_id, 348742582)
        self.assertIsNone(self.other.telegram_chat_id)

    def test_unlink_and_test_message(self):
        link_telegram_chat(self.user, 348742582, 'ceftones')
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}) as api:
            res = self.client.post('/api/reminders/telegram/test/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(api.call_args.args[0], 'sendMessage')
        self.assertEqual(api.call_args.args[1]['chat_id'], 348742582)

        res = self.client.post('/api/reminders/telegram/unlink/')
        self.assertEqual(res.status_code, 200)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.telegram_chat_id)
        self.assertEqual(self.user.telegram_username, '')


@override_settings(**BOT_SETTINGS)
class TelegramReminderDeliveryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='ana', email='ana@example.com', password='x'
        )
        link_telegram_chat(self.user, 348742582, 'ceftones')
        self.reminder = Reminder.objects.create(
            user=self.user,
            title='Pago de Netflix',
            message='Vence pronto',
            due_date=timezone.now() - timedelta(minutes=5),
        )

    def test_send_telegram_action_sends_only_to_owner_chat(self):
        client = APIClient()
        client.force_authenticate(self.user)
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}) as api:
            res = client.post(f'/api/reminders/reminders/{self.reminder.pk}/send-telegram/')
        self.assertEqual(res.status_code, 200)
        payload = api.call_args.args[1]
        self.assertEqual(payload['chat_id'], 348742582)
        self.assertIn('Pago de Netflix', payload['text'])
        self.assertIn(f'r:done:{self.reminder.pk}', str(payload['reply_markup']))
        self.reminder.refresh_from_db()
        self.assertEqual(self.reminder.status, 'sent')

    def test_unlinked_user_gets_clear_error(self):
        self.user.telegram_chat_id = None
        self.user.save()
        client = APIClient()
        client.force_authenticate(self.user)
        res = client.post(f'/api/reminders/reminders/{self.reminder.pk}/send-telegram/')
        self.assertEqual(res.status_code, 400)
        self.assertIn('no tiene Telegram enlazado', res.data['error'])

    def test_due_notifications_prefer_telegram_and_skip_email(self):
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}) as api, \
                patch('reminders.services.send_reminder_email') as email:
            result = send_due_reminder_notifications()
        self.assertEqual(result['sent'], 1)
        self.assertEqual(result['telegram'], 1)
        self.assertEqual(result['email'], 0)
        email.assert_not_called()
        self.assertEqual(api.call_args.args[1]['chat_id'], 348742582)
        self.reminder.refresh_from_db()
        self.assertEqual(self.reminder.status, 'sent')

    def test_due_notifications_fall_back_to_email_when_not_linked(self):
        self.user.telegram_chat_id = None
        self.user.save()
        with patch('reminders.services.send_reminder_email', return_value='sent') as email:
            result = send_due_reminder_notifications()
        self.assertEqual(result['sent'], 1)
        self.assertEqual(result['telegram'], 0)
        self.assertEqual(result['email'], 1)
        email.assert_called_once()

    def test_callback_done_only_for_owner(self):
        self.reminder.status = 'sent'
        self.reminder.save()
        callback = {
            'update_id': 2,
            'callback_query': {
                'id': 'cb1',
                'data': f'r:done:{self.reminder.pk}',
                'message': {
                    'message_id': 99,
                    'chat': {'id': 348742582, 'type': 'private'},
                    'text': 'Pago de Netflix',
                },
            },
        }
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}) as api:
            result = handle_telegram_update(callback)
        self.assertEqual(result, 'callback_done')
        self.reminder.refresh_from_db()
        self.assertEqual(self.reminder.status, 'dismissed')
        methods = [call.args[0] for call in api.call_args_list]
        self.assertIn('answerCallbackQuery', methods)
        self.assertIn('editMessageText', methods)

        self.reminder.status = 'sent'
        self.reminder.save()
        callback['callback_query']['message']['chat']['id'] = 999999
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            result = handle_telegram_update(callback)
        self.assertEqual(result, 'callback_forbidden')
        self.reminder.refresh_from_db()
        self.assertEqual(self.reminder.status, 'sent')

    def test_callback_snooze_moves_due_date(self):
        original_due = self.reminder.due_date
        callback = {
            'update_id': 3,
            'callback_query': {
                'id': 'cb2',
                'data': f'r:snooze:{self.reminder.pk}',
                'message': {
                    'message_id': 100,
                    'chat': {'id': 348742582, 'type': 'private'},
                    'text': 'Pago de Netflix',
                },
            },
        }
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            result = handle_telegram_update(callback)
        self.assertEqual(result, 'callback_snooze')
        self.reminder.refresh_from_db()
        self.assertEqual(self.reminder.status, 'pending')
        self.assertEqual(self.reminder.due_date, original_due + timedelta(days=1))


class ReminderValidationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='remval', email='remval@test.com', password='S3gura#123')
        self.other = User.objects.create_user(username='remother', email='remother@test.com', password='S3gura#123')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_reminder_requires_title_and_own_service(self):
        from django.utils import timezone
        payload = {
            'title': '   ',
            'due_date': (timezone.now() + timedelta(days=1)).isoformat(),
        }
        blank = self.client.post('/api/reminders/reminders/', payload, format='json')
        self.assertEqual(blank.status_code, 400)
        self.assertIn('title', blank.data)

        other_service = Service.objects.create(
            user=self.other, name='Ajeno', amount='10', currency='USD',
            next_payment_date=timezone.localdate(),
        )
        foreign = self.client.post('/api/reminders/reminders/', {
            'title': 'Cobro', 'due_date': (timezone.now() + timedelta(days=1)).isoformat(),
            'service': other_service.id,
        }, format='json')
        self.assertEqual(foreign.status_code, 400)
        self.assertIn('service', foreign.data)
