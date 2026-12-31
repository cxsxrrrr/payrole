from decimal import Decimal

from rest_framework import viewsets, status, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from .models import Category, Transaction, PartialPayment, RecurringIncome
from .serializers import (
    CategorySerializer, TransactionSerializer, PartialPaymentSerializer, RecurringIncomeSerializer,
)
from .services import (
    adjust_after_create,
    adjust_after_update,
    adjust_after_delete,
    create_partial_payment,
    pending_queryset,
)
from .recurring import (
    create_recurring_from_transaction,
    create_recurring_transaction,
    next_occurrence,
    process_due_recurring_incomes,
)


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ['transaction_type']
    search_fields = ['name']

    def get_queryset(self):
        return Category.objects.filter(user=self.request.user).order_by('name', 'id')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class TransactionViewSet(viewsets.ModelViewSet):
    serializer_class = TransactionSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['transaction_type', 'status', 'account', 'category']
    search_fields = ['description']
    ordering_fields = ['date', 'amount', 'created_at']

    def get_queryset(self):
        return (
            Transaction.objects.select_related('account', 'category')
            .prefetch_related('partial_payments')
            .filter(user=self.request.user)
            .order_by('-date', '-id')
        )

    def list(self, request, *args, **kwargs):
        process_due_recurring_incomes(user=request.user)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        from django.db import transaction as db_transaction
        with db_transaction.atomic():
            tx = serializer.save(user=self.request.user)
            adjust_after_create(tx)
            frequency = getattr(tx, '_recurring_frequency', None)
            if frequency and tx.transaction_type == 'income':
                create_recurring_from_transaction(tx, frequency)

    def perform_update(self, serializer):
        old_account = serializer.instance.account
        old_amount = serializer.instance.amount
        old_status = serializer.instance.status
        old_type = serializer.instance.transaction_type
        tx = serializer.save()
        adjust_after_update(tx, old_account, old_amount, old_status, old_type)

    def perform_destroy(self, instance):
        adjust_after_delete(instance)
        instance.delete()

    @action(detail=True, methods=['get', 'post'], url_path='partial-payments')
    def partial_payments(self, request, pk=None):
        transaction = self.get_object()
        if request.method == 'GET':
            qs = transaction.partial_payments.all()
            return Response(PartialPaymentSerializer(qs, many=True).data)

        description = request.data.get('description')
        amount = request.data.get('amount')
        notes = request.data.get('notes', '')
        if not amount:
            return Response({'error': 'Falta el monto del abono.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            partial = create_partial_payment(request.user, transaction, amount, notes=notes)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        transaction.refresh_from_db()
        return Response(
            {
                'partial': PartialPaymentSerializer(partial).data,
                'transaction': TransactionSerializer(transaction).data,
            },
            status=status.HTTP_201_CREATED,
        )


class RecurringIncomeViewSet(viewsets.ModelViewSet):
    serializer_class = RecurringIncomeSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'frequency', 'account', 'currency']
    search_fields = ['name']
    ordering_fields = ['next_date', 'amount', 'created_at']

    def get_queryset(self):
        return (
            RecurringIncome.objects.select_related('account')
            .filter(user=self.request.user)
            .order_by('next_date', 'id')
        )

    def list(self, request, *args, **kwargs):
        process_due_recurring_incomes(user=request.user)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'], url_path='run')
    def run(self, request, pk=None):
        recurring = self.get_object()
        tx = create_recurring_transaction(recurring, recurring.next_date)
        recurring.next_date = next_occurrence(recurring.next_date, recurring.frequency)
        recurring.save(update_fields=['next_date', 'updated_at'])
        return Response(
            {
                'detail': f'Ingreso registrado: {tx.description}',
                'transaction': TransactionSerializer(tx, context={'request': request}).data,
                'recurring': self.get_serializer(recurring).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'])
    def toggle(self, request, pk=None):
        recurring = self.get_object()
        recurring.status = 'paused' if recurring.status == 'active' else 'active'
        recurring.save(update_fields=['status', 'updated_at'])
        return Response(self.get_serializer(recurring).data)
