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
        self.reminder.notify_email = True
        self.reminder.save(update_fields=['notify_email'])
        with patch('reminders.services.send_reminder_email', return_value='sent') as email:
            result = send_due_reminder_notifications()
        self.assertEqual(result['sent'], 1)
        self.assertEqual(result['telegram'], 0)
        self.assertEqual(result['email'], 1)
        email.assert_called_once()

    def test_channel_configuration_and_native_only_skip_server_dispatch(self):
        self.reminder.notify_telegram = False
        self.reminder.notify_email = True
        self.reminder.save(update_fields=['notify_telegram', 'notify_email'])
        with patch('reminders.telegram.telegram_api') as api, \
                patch('reminders.services.send_reminder_email', return_value='sent') as email:
            result = send_due_reminder_notifications()
        self.assertEqual(result['sent'], 1)
        self.assertEqual(result['email'], 1)
        self.assertEqual(result['telegram'], 0)
        email.assert_called_once()
        api.assert_not_called()
        self.reminder.refresh_from_db()
        self.assertEqual(self.reminder.status, 'sent')

        native_only = Reminder.objects.create(
            user=self.user, title='Solo nativa', due_date=timezone.now() - timedelta(minutes=1),
            notify_telegram=False, notify_email=False, notify_native=True,
        )
        result = send_due_reminder_notifications()
        self.assertEqual(result['sent'], 0)
        self.assertEqual(result['skipped'], 0)
        native_only.refresh_from_db()
        self.assertEqual(native_only.status, 'pending')
        self.assertIsNone(native_only.native_notified_at)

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

    def test_custom_frequency_validation_and_recurrence(self):
        from .services import finalize_reminder_after_send, next_reminder_due
        due = timezone.now() + timedelta(days=10)
        no_interval = self.client.post('/api/reminders/reminders/', {
            'title': 'Cada X', 'due_date': due.isoformat(), 'frequency': 'custom',
        }, format='json')
        self.assertEqual(no_interval.status_code, 400)
        self.assertIn('interval_days', no_interval.data)

        created = self.client.post('/api/reminders/reminders/', {
            'title': 'Cada 5 días', 'due_date': due.isoformat(), 'frequency': 'custom',
            'interval_days': 5, 'reminder_type': 'payment',
            'notify_telegram': False, 'notify_email': False, 'notify_native': True,
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['interval_days'], 5)
        self.assertEqual(created.data['reminder_type'], 'payment')
        self.assertFalse(created.data['notify_telegram'])
        self.assertTrue(created.data['notify_native'])
        reminder = Reminder.objects.get(pk=created.data['id'])
        self.assertEqual(next_reminder_due(reminder), reminder.due_date + timedelta(days=5))
        finalize_reminder_after_send(reminder)
        reminder.refresh_from_db()
        self.assertEqual(reminder.status, 'pending')
        self.assertEqual(reminder.due_date, due + timedelta(days=5))

        # Fin de mes en frecuencia mensual
        from datetime import datetime
        reminder.frequency = 'monthly'
        jan31 = timezone.make_aware(datetime(2027, 1, 31, 9, 0))
        self.assertEqual(next_reminder_due(reminder, jan31).date(), datetime(2027, 2, 28).date())

    def test_native_shortcut_settings_and_pending_claim(self):
        from .models import Reminder
        settings_res = self.client.get('/api/reminders/native/settings/')
        self.assertEqual(settings_res.status_code, 200)
        self.assertFalse(settings_res.data['enabled'])
        self.assertEqual(settings_res.data['token'], '')
        enabled_res = self.client.post('/api/reminders/native/enable/')
        self.assertEqual(enabled_res.status_code, 200)
        self.assertTrue(enabled_res.data['enabled'])
        token = enabled_res.data['token']
        self.assertTrue(token)
        self.assertIn('/api/reminders/native/pending/?token=', enabled_res.data['url'])

        reminder = Reminder.objects.create(
            user=self.user, title='Tomar agua', message='Hidrátate',
            due_date=timezone.now() - timedelta(minutes=1),
            reminder_type='general', frequency='once',
            notify_telegram=False, notify_email=False, notify_native=True,
        )
        hidden = Reminder.objects.create(
            user=self.user, title='Sin nativa', due_date=timezone.now() - timedelta(minutes=1),
            notify_telegram=False, notify_email=False, notify_native=False,
        )
        anon = APIClient()
        bad = anon.get('/api/reminders/native/pending/?token=invalido')
        self.assertEqual(bad.status_code, 403)
        res = anon.get(f'/api/reminders/native/pending/?token={token}')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['count'], 1)
        self.assertEqual(res.data['reminders'][0]['id'], reminder.id)
        self.assertEqual(res.data['reminders'][0]['title'], 'Tomar agua')
        reminder.refresh_from_db()
        self.assertEqual(reminder.status, 'sent')
        self.assertIsNotNone(reminder.native_notified_at)
        hidden.refresh_from_db()
        self.assertEqual(hidden.status, 'pending')
        # No se repite en la siguiente consulta
        again = anon.get(f'/api/reminders/native/pending/?token={token}')
        self.assertEqual(again.data['count'], 0)

    def test_native_claim_does_not_finalize_if_other_channel_enabled(self):
        from .models import Reminder
        token = self.client.post('/api/reminders/native/enable/').data['token']
        reminder = Reminder.objects.create(
            user=self.user, title='Con Telegram', due_date=timezone.now() - timedelta(minutes=1),
            notify_telegram=True, notify_email=False, notify_native=True,
        )
        anon = APIClient()
        res = anon.get(f'/api/reminders/native/pending/?token={token}')
        self.assertEqual(res.data['count'], 1)
        reminder.refresh_from_db()
        self.assertEqual(reminder.status, 'pending')
        self.assertIsNotNone(reminder.native_notified_at)
        again = anon.get(f'/api/reminders/native/pending/?token={token}')
        self.assertEqual(again.data['count'], 0)

    @override_settings(TELEGRAM_BOT_TOKEN='123456:TEST-TOKEN', TELEGRAM_BOT_USERNAME='payrolevebot')
    def test_native_delivery_is_not_lost_when_telegram_finalizes_first(self):
        from .models import NativeReminderDelivery, Reminder
        token = self.client.post('/api/reminders/native/enable/').data['token']
        self.user.telegram_chat_id = 348742582
        self.user.save(update_fields=['telegram_chat_id'])
        due = timezone.now() - timedelta(minutes=5)
        once = Reminder.objects.create(
            user=self.user, title='Pago único', message='Vence hoy', due_date=due,
            reminder_type='payment', frequency='once',
            notify_telegram=True, notify_email=False, notify_native=True,
        )
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            result = send_due_reminder_notifications()
        self.assertEqual(result['sent'], 1)
        once.refresh_from_db()
        self.assertEqual(once.status, 'sent')
        self.assertEqual(NativeReminderDelivery.objects.filter(reminder=once, delivered_at__isnull=True).count(), 1)

        anon = APIClient()
        res = anon.get(f'/api/reminders/native/pending/?token={token}')
        self.assertEqual(res.data['count'], 1)
        item = res.data['reminders'][0]
        self.assertEqual(item['title'], 'Pago único')
        self.assertEqual(item['reminder_type'], 'payment')
        self.assertEqual(item['due_date'], due.isoformat())
        self.assertEqual(anon.get(f'/api/reminders/native/pending/?token={token}').data['count'], 0)

        # Recurrente finalizado por Telegram: la copia nativa conserva la
        # ocurrencia original y el recordatorio avanza a la siguiente fecha.
        recurring = Reminder.objects.create(
            user=self.user, title='Diario', message='Cada día', due_date=due,
            reminder_type='general', frequency='daily',
            notify_telegram=True, notify_email=False, notify_native=True,
        )
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            send_due_reminder_notifications()
        recurring.refresh_from_db()
        self.assertEqual(recurring.status, 'pending')
        self.assertEqual(recurring.due_date, due + timedelta(days=1))
        res = anon.get(f'/api/reminders/native/pending/?token={token}')
        self.assertEqual(res.data['count'], 1)
        self.assertEqual(res.data['reminders'][0]['title'], 'Diario')
        self.assertEqual(res.data['reminders'][0]['due_date'], due.isoformat())
        self.assertEqual(anon.get(f'/api/reminders/native/pending/?token={token}').data['count'], 0)

        # Desactivar invalida la URL y borra pendientes nativos.
        Reminder.objects.create(
            user=self.user, title='Queda en cola', due_date=due,
            notify_telegram=True, notify_email=False, notify_native=True,
        )
        with patch('reminders.telegram.telegram_api', return_value={'ok': True}):
            send_due_reminder_notifications()
        self.assertEqual(NativeReminderDelivery.objects.filter(delivered_at__isnull=True).count(), 1)
        disabled = self.client.post('/api/reminders/native/disable/')
        self.assertEqual(disabled.status_code, 200)
        self.assertFalse(disabled.data['enabled'])
        self.assertEqual(disabled.data['url'], '')
        self.assertEqual(NativeReminderDelivery.objects.filter(delivered_at__isnull=True).count(), 0)
        self.assertEqual(anon.get(f'/api/reminders/native/pending/?token={token}').status_code, 403)
        # Si se vuelve a activar, se genera un token nuevo y los pendientes con
        # nativa vuelven a estar disponibles sin reenviar lo ya entregado.
        token2 = self.client.post('/api/reminders/native/enable/').data['token']
        self.assertNotEqual(token2, token)
        self.assertEqual(NativeReminderDelivery.objects.filter(delivered_at__isnull=True).count(), 0)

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
