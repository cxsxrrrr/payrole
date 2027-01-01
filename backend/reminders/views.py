import logging
import secrets

from rest_framework import viewsets, status
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.decorators import action, api_view, authentication_classes, permission_classes
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from accounts.models import User
from . import telegram as tg
from .models import Reminder
from .serializers import ReminderSerializer
from .services import claim_native_reminders, send_reminder_email

logger = logging.getLogger(__name__)


class ReminderViewSet(viewsets.ModelViewSet):
    serializer_class = ReminderSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'frequency', 'service']
    search_fields = ['title', 'message']
    ordering_fields = ['due_date', 'created_at']

    def get_queryset(self):
        return Reminder.objects.select_related('service').filter(user=self.request.user).order_by('due_date', 'id')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'])
    def dismiss(self, request, pk=None):
        reminder = self.get_object()
        reminder.status = 'dismissed'
        reminder.save(update_fields=['status'])
        reminder.native_deliveries.filter(delivered_at__isnull=True).delete()
        return Response(self.get_serializer(reminder).data)

    @action(detail=True, methods=['post'], url_path='send-email')
    def send_email(self, request, pk=None):
        reminder = self.get_object()
        result = send_reminder_email(reminder)
        messages = {
            'sent': {'detail': 'Recordatorio enviado por email.'},
            'not_configured': {'error': 'Resend no está configurado: agrega RESEND_API_KEY en .env. El recordatorio sigue vigente.'},
            'no_email': {'error': 'El usuario no tiene email registrado.'},
            'provider_error': {'error': 'Resend devolvió un error. Intenta de nuevo.'},
        }
        response = messages[result]
        status_code = status.HTTP_200_OK if result == 'sent' else status.HTTP_400_BAD_REQUEST
        return Response(response, status=status_code)

    @action(detail=True, methods=['post'], url_path='send-telegram')
    def send_telegram(self, request, pk=None):
        reminder = self.get_object()
        result = tg.send_reminder_telegram(reminder)
        messages = {
            'sent': {'detail': 'Recordatorio enviado por Telegram.'},
            'not_configured': {'error': 'El bot de Telegram no está configurado en el servidor.'},
            'not_linked': {'error': 'Tu cuenta no tiene Telegram enlazado. Conéctalo en la tarjeta de Telegram.'},
            'provider_error': {'error': 'Telegram devolvió un error. Intenta de nuevo.'},
        }
        response = messages[result]
        status_code = status.HTTP_200_OK if result == 'sent' else status.HTTP_400_BAD_REQUEST
        return Response(response, status=status_code)

    @action(detail=True, methods=['post'])
    def snooze(self, request, pk=None):
        reminder = self.get_object()
        from datetime import timedelta
        reminder.due_date += timedelta(days=1)
        reminder.status = 'pending'
        reminder.save(update_fields=['due_date', 'status'])
        return Response(self.get_serializer(reminder).data)


def _native_url(request, token):
    path = f'/api/reminders/native/pending/?token={token}'
    return request.build_absolute_uri(path)


def _native_settings_payload(request, user):
    token = user.native_reminder_token or ''
    return {
        'enabled': bool(token),
        'token': token,
        'url': _native_url(request, token) if token else '',
    }


@api_view(['GET'])
def native_settings(request):
    return Response(_native_settings_payload(request, request.user))


@api_view(['POST'])
def native_enable(request):
    user = request.user
    if not user.native_reminder_token:
        user.native_reminder_token = secrets.token_urlsafe(24)
        user.save(update_fields=['native_reminder_token'])
    return Response(_native_settings_payload(request, user))


@api_view(['POST'])
def native_disable(request):
    user = request.user
    user.native_reminder_token = ''
    user.save(update_fields=['native_reminder_token'])
    from .models import NativeReminderDelivery
    NativeReminderDelivery.objects.filter(user=user, delivered_at__isnull=True).delete()
    return Response(_native_settings_payload(request, user))


@api_view(['POST'])
def native_rotate(request):
    user = request.user
    user.native_reminder_token = secrets.token_urlsafe(24)
    user.save(update_fields=['native_reminder_token'])
    return Response(_native_settings_payload(request, user))


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def native_reminders_pending(request):
    """Endpoint para el Atajo de iOS: devuelve y reclama recordatorios nativos vencidos."""
    token = (request.query_params.get('token') or '').strip()
    user = User.objects.filter(native_reminder_token=token).first() if token else None
    if user is None:
        return Response({'detail': 'Token inválido.'}, status=status.HTTP_403_FORBIDDEN)
    reminders = claim_native_reminders(user)
    return Response({
        'count': len(reminders),
        'reminders': reminders,
    })


@api_view(['GET'])
def telegram_status(request):
    user = request.user
    return Response({
        'linked': bool(user.telegram_chat_id),
        'username': user.telegram_username or '',
        'linked_at': user.telegram_linked_at,
        'bot_username': tg.get_bot_username(),
        'bot_configured': bool(tg.get_bot_token()),
    })


@api_view(['POST'])
def telegram_link(request):
    if not tg.get_bot_token():
        return Response(
            {'error': 'El bot de Telegram no está configurado en el servidor.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    code = tg.generate_link_code(request.user)
    return Response({
        'code': code,
        'deep_link': tg.build_link_url(code),
        'bot_username': tg.get_bot_username(),
        'expires_in': tg.LINK_CODE_TTL_MINUTES * 60,
    })


@api_view(['POST'])
def telegram_unlink(request):
    tg.unlink_telegram_chat(request.user)
    return Response({'detail': 'Telegram desenlazado.', 'linked': False})


@api_view(['POST'])
def telegram_test(request):
    result, message = tg.send_telegram_test(request.user)
    data = {'detail': message} if result == 'sent' else {'error': message}
    status_code = status.HTTP_200_OK if result == 'sent' else status.HTTP_400_BAD_REQUEST
    return Response(data, status=status_code)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def telegram_webhook(request):
    """Recibe actualizaciones de Telegram (webhook)."""
    if not tg.get_bot_token():
        return Response({'detail': 'Telegram no configurado.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    received = request.headers.get('X-Telegram-Bot-Api-Secret-Token', '')
    if not tg.telegram_header_secret_valid(received):
        return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)
    update = request.data if isinstance(request.data, dict) else {}
    try:
        tg.handle_telegram_update(update)
    except Exception:
        logger.exception('Error procesando actualización de Telegram')
    return Response({'ok': True})