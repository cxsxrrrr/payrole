from rest_framework import viewsets, status, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from .models import PaymentMethod, Payment
from .serializers import PaymentMethodSerializer, PaymentSerializer
from .services import process_payment


class PaymentMethodViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentMethodSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ['method_type', 'is_default', 'is_active']
    search_fields = ['name', 'provider']

    def get_queryset(self):
        return PaymentMethod.objects.filter(user=self.request.user).order_by('-is_default', '-created_at', '-id')

    def perform_create(self, serializer):
        method = serializer.save(user=self.request.user)
        if method.is_default:
            self._unset_other_defaults(method)

    def perform_update(self, serializer):
        method = serializer.save()
        if method.is_default:
            self._unset_other_defaults(method)

    def _unset_other_defaults(self, method):
        PaymentMethod.objects.filter(user=self.request.user, is_default=True).exclude(id=method.id).update(is_default=False)


class PaymentViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'currency', 'payment_method', 'service']
    search_fields = ['description', 'external_reference']
    ordering_fields = ['created_at', 'amount']

    def get_queryset(self):
        return (
            Payment.objects.select_related('payment_method', 'service')
            .filter(user=self.request.user)
            .order_by('-created_at', '-id')
        )

    def perform_create(self, serializer):
        method = serializer.validated_data.get('payment_method')
        service = serializer.validated_data.get('service')
        if method and method.user != self.request.user:
            raise serializers.ValidationError({'payment_method': 'Este método de pago no te pertenece.'})
        if service and service.user != self.request.user:
            raise serializers.ValidationError({'service': 'Este servicio no te pertenece.'})
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'])
    def process(self, request, pk=None):
        payment = self.get_object()
        if payment.status != 'pending':
            return Response({'error': 'Este pago no está pendiente.'}, status=status.HTTP_400_BAD_REQUEST)
        process_payment(payment)
        return Response(PaymentSerializer(payment).data)
