from rest_framework import viewsets, status, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from .models import Service
from .serializers import ServiceSerializer
from payments.models import Payment
from payments.serializers import PaymentSerializer
from payments.services import process_payment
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
            Service.objects.select_related('payment_method')
            .filter(user=self.request.user)
            .order_by('next_payment_date', 'id')
        )

    def perform_create(self, serializer):
        service = serializer.save(user=self.request.user)
        ensure_auto_reminder(service)

    @action(detail=True, methods=['post'])
    def pay(self, request, pk=None):
        service = self.get_object()
        method = service.payment_method
        if method is None:
            method = self.request.user.payment_methods.filter(is_active=True, is_default=True).first()
        if method is None:
            return Response(
                {'error': 'No hay un método de pago configurado. Crea uno primero.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if service.status != 'active':
            return Response({'error': 'El servicio no está activo.'}, status=status.HTTP_400_BAD_REQUEST)

        payment = Payment.objects.create(
            user=self.request.user,
            payment_method=method,
            service=service,
            amount=service.amount,
            currency=service.currency,
            description=f"Pago del servicio: {service.name}",
            status='pending',
        )
        process_payment(payment)
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)
