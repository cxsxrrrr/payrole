from decimal import Decimal

from django.db.models import Count, DecimalField, Sum, Value
from django.db.models.functions import Coalesce
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import api_view
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import SavingsEntry, SavingsGoal, SavingsSettings
from .serializers import (
    SavingsEntrySerializer,
    SavingsGoalSerializer,
    SavingsSettingsSerializer,
)
from .services import simulate_savings


class SavingsGoalViewSet(viewsets.ModelViewSet):
    serializer_class = SavingsGoalSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ['status', 'currency', 'priority']
    search_fields = ['name', 'description']
    ordering_fields = ['created_at', 'target_date', 'target_amount', 'name']

    def get_queryset(self):
        saved = Coalesce(
            Sum('entries__amount'),
            Value(Decimal('0')),
            output_field=DecimalField(max_digits=18, decimal_places=2),
        )
        return (
            SavingsGoal.objects.filter(user=self.request.user)
            .annotate(saved_total=saved, entries_total=Count('entries'))
            .order_by('status', '-created_at', '-id')
        )

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class SavingsEntryViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = SavingsEntrySerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        queryset = (
            SavingsEntry.objects.filter(goal__user=self.request.user)
            .select_related('goal')
            .order_by('-date', '-id')
        )
        goal_id = self.request.query_params.get('goal')
        if goal_id:
            queryset = queryset.filter(goal_id=goal_id)
        return queryset

    def perform_destroy(self, instance):
        goal = instance.goal
        instance.delete()
        saved = goal.entries.aggregate(total=Sum('amount'))['total'] or Decimal('0')
        reached = Decimal(saved) >= Decimal(goal.target_amount)
        desired = 'completed' if reached else 'active'
        if goal.status != desired:
            goal.status = desired
            goal.save(update_fields=['status', 'updated_at'])


def _get_settings(user):
    settings_obj, _ = SavingsSettings.objects.get_or_create(user=user)
    return settings_obj


@api_view(['GET', 'PATCH'])
def savings_settings(request):
    obj = _get_settings(request.user)
    if request.method == 'PATCH':
        serializer = SavingsSettingsSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
    return Response(SavingsSettingsSerializer(obj).data)


@api_view(['POST'])
def savings_simulate(request):
    obj = _get_settings(request.user)
    if request.data:
        serializer = SavingsSettingsSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
    else:
        serializer = SavingsSettingsSerializer(obj)
    simulation = simulate_savings(
        annual_rate=obj.annual_rate,
        initial_amount=obj.initial_amount,
        monthly_contribution=obj.monthly_contribution,
        term_months=obj.term_months,
    )
    simulation['currency'] = obj.currency
    simulation['initial_amount'] = float(obj.initial_amount)
    simulation['monthly_contribution'] = float(obj.monthly_contribution)
    return Response({
        'settings': serializer.data,
        'simulation': simulation,
    })
