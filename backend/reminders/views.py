from rest_framework import viewsets, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from .models import Reminder
from .serializers import ReminderSerializer
from .services import send_reminder_email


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

    @action(detail=True, methods=['post'])
    def snooze(self, request, pk=None):
        reminder = self.get_object()
        from datetime import timedelta
        reminder.due_date += timedelta(days=1)
        reminder.status = 'pending'
        reminder.save(update_fields=['due_date', 'status'])
        return Response(self.get_serializer(reminder).data)