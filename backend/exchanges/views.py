from rest_framework import viewsets, status, mixins
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter
from django.utils import timezone
from decimal import Decimal

from .models import CurrencyPair, ExchangeRate, ExchangeOperation, DailyRate, AccountConversion
from .serializers import (
    CurrencyPairSerializer,
    ExchangeRateSerializer,
    ExchangeOperationSerializer,
    DailyRateSerializer,
    AccountConversionSerializer,
)
from .services import (
    build_board,
    upsert_pair,
    resolve_rate,
    suggest_daily_rates,
    capture_today_if_missing,
    delete_account_conversion,
)


class DailyRateViewSet(viewsets.ModelViewSet):
    serializer_class = DailyRateSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        # Tasas generales: una sola tabla compartida, sin filtrar por usuario.
        return DailyRate.objects.all().order_by('-date', '-id')

    def list(self, request, *args, **kwargs):
        capture_today_if_missing()
        return super().list(request, *args, **kwargs)

    @action(detail=False, methods=['get'])
    def suggest(self, request):
        suggestion = suggest_daily_rates()
        capture_today_if_missing(suggestion=suggestion)
        return Response(suggestion)

    @action(detail=False, methods=['post'])
    def upsert(self, request):
        """Crea o actualiza el registro del día indicado (por defecto hoy)."""
        def to_decimal(value):
            if value in (None, ''):
                return None
            try:
                return Decimal(str(value))
            except Exception:
                return None

        date_value = request.data.get('date') or timezone.localdate().isoformat()
        rate_fields = ('usd_bs', 'eur_bs', 'usdt_bs')
        raw_rates = {field: request.data.get(field) for field in rate_fields}
        parsed = {}
        for field, raw in raw_rates.items():
            if raw in (None, ''):
                parsed[field] = None
                continue
            value = to_decimal(raw)
            if value is None or value <= 0:
                return Response(
                    {'error': f'La tasa {field.replace("_bs", "").upper()} debe ser un número mayor que cero.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            parsed[field] = value
        if all(value is None for value in parsed.values()):
            return Response(
                {'error': 'Indica al menos una tasa (BCV dólar, BCV euro o Binance).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        obj, _created = DailyRate.objects.update_or_create(
            date=date_value,
            defaults={
                'usd_bs': parsed['usd_bs'],
                'eur_bs': parsed['eur_bs'],
                'usdt_bs': parsed['usdt_bs'],
                'sources': request.data.get('sources', 'manual'),
                'notes': request.data.get('notes', ''),
            },
        )
        return Response(DailyRateSerializer(obj).data)

    @action(detail=False, methods=['get'])
    def series(self, request):
        try:
            days = max(1, min(int(request.query_params.get('days', 30)), 365))
        except (TypeError, ValueError):
            days = 30
        rows = DailyRate.objects.all().order_by('-date').values_list(
            'date', 'usd_bs', 'eur_bs', 'usdt_bs'
        )[:days]
        return Response([
            {
                'date': r[0].isoformat(),
                'usd_bs': float(r[1]) if r[1] is not None else None,
                'eur_bs': float(r[2]) if r[2] is not None else None,
                'usdt_bs': float(r[3]) if r[3] is not None else None,
            }
            for r in rows
        ])


class CurrencyPairViewSet(viewsets.ModelViewSet):
    queryset = CurrencyPair.objects.all()
    serializer_class = CurrencyPairSerializer
    permission_classes = [IsAuthenticated]

    def perform_create(self, serializer):
        pair = serializer.save()
        upsert_pair(pair.name, source=pair.source, auto_refresh=pair.auto_refresh)
        pair.refresh_from_db()

    @action(detail=True, methods=['get'])
    def latest(self, request, pk=None):
        pair = self.get_object()
        latest = pair.rates.order_by('-date').first()
        return Response({
            'pair': pair.name,
            'rate': str(latest.rate) if latest else None,
            'source': latest.source if latest else None,
            'updated_at': latest.date.isoformat() if latest else None,
        })


class ExchangeRateViewSet(viewsets.ModelViewSet):
    serializer_class = ExchangeRateSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_fields = ['pair']
    ordering_fields = ['date']

    def get_queryset(self):
        return ExchangeRate.objects.select_related('pair').order_by('-date', '-id')

    @action(detail=False, methods=['get'], url_path='board')
    def board(self, request):
        force = request.query_params.get('refresh') == 'true'
        return Response(build_board(force=force))

    @action(detail=False, methods=['post'], url_path='resolve')
    def resolve(self, request):
        pair_name = request.data.get('pair')
        amount = request.data.get('amount')
        if not pair_name or not amount:
            return Response({'error': 'Se requieren los campos pair y amount.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            total = resolve_rate(pair_name, Decimal(str(amount)))
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'pair': pair_name, 'amount': str(amount), 'total': str(total)})


class ExchangeOperationViewSet(viewsets.ModelViewSet):
    serializer_class = ExchangeOperationSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'operation_type', 'pair']
    ordering_fields = ['date', 'amount']

    def get_queryset(self):
        return (
            ExchangeOperation.objects.select_related('pair')
            .filter(user=self.request.user)
            .order_by('-date', '-id')
        )

    def perform_create(self, serializer):
        data = serializer.validated_data
        total = data['amount'] * data['rate']
        serializer.save(user=self.request.user, total=total)

    @action(detail=True, methods=['post'])
    def complete(self, request, pk=None):
        op = self.get_object()
        op.status = 'completed'
        op.save(update_fields=['status'])
        return Response(self.get_serializer(op).data)


class AccountConversionViewSet(
    mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    serializer_class = AccountConversionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            AccountConversion.objects.select_related('from_account', 'to_account')
            .filter(user=self.request.user)
            .order_by('-date', '-id')
        )

    def perform_destroy(self, instance):
        delete_account_conversion(instance)
