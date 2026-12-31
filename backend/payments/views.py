from rest_framework import viewsets, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from .models import Payment
from .serializers import PaymentSerializer
from .services import process_payment


class PaymentViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'currency', 'account', 'service']
    search_fields = ['description', 'external_reference']
    ordering_fields = ['created_at', 'amount']

    def get_queryset(self):
        return (
            Payment.objects.select_related('account', 'service')
            .filter(user=self.request.user)
            .order_by('-created_at', '-id')
        )

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'])
    def process(self, request, pk=None):
        payment = self.get_object()
        if payment.status != 'pending':
            return Response({'error': 'Este pago no está pendiente.'}, status=status.HTTP_400_BAD_REQUEST)
        process_payment(payment)
        return Response(PaymentSerializer(payment).data)
