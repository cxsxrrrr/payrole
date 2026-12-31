from rest_framework import viewsets, status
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
            Service.objects.select_related('account')
            .filter(user=self.request.user)
            .order_by('next_payment_date', 'id')
        )

    def perform_create(self, serializer):
        service = serializer.save(user=self.request.user)
        ensure_auto_reminder(service)

    @action(detail=True, methods=['post'])
    def pay(self, request, pk=None):
        service = self.get_object()
        if service.status != 'active':
            return Response({'error': 'El servicio no está activo.'}, status=status.HTTP_400_BAD_REQUEST)

        account = service.account
        if account is not None and (not account.is_active or account.currency != service.currency):
            account = None
        if account is None:
            candidates = request.user.accounts.filter(is_active=True, currency=service.currency)
            account = candidates.filter(is_default=True).first() or candidates.first()
        if account is None:
            return Response(
                {'error': f'No hay una cuenta activa en {service.currency}. Crea una cuenta en esa moneda primero.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payment = Payment.objects.create(
            user=request.user,
            account=account,
            service=service,
            amount=service.amount,
            currency=service.currency,
            description=f"Pago del servicio: {service.name}",
            status='pending',
        )
        process_payment(payment)
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)
