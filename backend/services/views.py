from rest_framework import viewsets, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from .billing import charge_service, process_due_services
from .models import Service
from .serializers import ServiceSerializer
from payments.serializers import PaymentSerializer
from reminders.services import ensure_auto_reminder


class ServiceViewSet(viewsets.ModelViewSet):
    serializer_class = ServiceSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'billing_cycle']
    search_fields = ['name', 'description']
    ordering_fields = ['next_payment_date', 'amount', 'created_at']

    def get_queryset(self):
        return (
            Service.objects.select_related('account')
            .filter(user=self.request.user)
            .order_by('next_payment_date', 'id')
        )

    def list(self, request, *args, **kwargs):
        process_due_services(user=request.user)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        service = serializer.save(user=self.request.user)
        ensure_auto_reminder(service)

    def perform_update(self, serializer):
        service = serializer.save()
        ensure_auto_reminder(service)

    @action(detail=True, methods=['post'])
    def pay(self, request, pk=None):
        service = self.get_object()
        if service.status != 'active':
            return Response({'error': 'El servicio no está activo.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            payment = charge_service(service, force_success=False, automatic=False)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)
