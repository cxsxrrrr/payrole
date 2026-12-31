from django.db.models import Q
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import ExpenseShare, GroupMember, SplitExpense, SplitGroup, SplitSettlement
from .serializers import (
    GroupMemberSerializer,
    NewMemberSerializer,
    SplitExpenseSerializer,
    SplitGroupSerializer,
    SplitSettlementSerializer,
)
from .services import global_summary, group_summary, self_balances_by_group


class SplitGroupViewSet(viewsets.ModelViewSet):
    serializer_class = SplitGroupSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            SplitGroup.objects.filter(user=self.request.user)
            .prefetch_related('members')
            .order_by('-updated_at', '-id')
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['my_balances'] = self_balances_by_group(self.request.user)
        return ctx

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def retrieve(self, request, *args, **kwargs):
        group = self.get_object()
        summary = group_summary(group)
        data = self.get_serializer(group).data
        data['summary'] = summary
        return Response(data)

    @action(detail=False, methods=['get'])
    def summary(self, request):
        return Response(global_summary(request.user))

    @action(detail=True, methods=['post'], url_path='members')
    def add_member(self, request, pk=None):
        group = self.get_object()
        serializer = NewMemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        name = serializer.validated_data['name'].strip()
        if group.members.filter(name__iexact=name).exists():
            return Response(
                {'error': 'Ya existe un miembro con ese nombre en el grupo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        member = GroupMember.objects.create(
            group=group,
            name=name,
            email=(serializer.validated_data.get('email') or '').strip(),
        )
        return Response(GroupMemberSerializer(member).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path=r'members/(?P<member_id>\d+)')
    def remove_member(self, request, pk=None, member_id=None):
        group = self.get_object()
        member = group.members.filter(pk=member_id).first()
        if member is None:
            return Response({'error': 'Miembro no encontrado.'}, status=status.HTTP_404_NOT_FOUND)
        if member.is_self:
            return Response(
                {'error': 'No puedes quitarte a ti mismo del grupo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        has_activity = (
            ExpenseShare.objects.filter(member=member).exists()
            or SplitExpense.objects.filter(paid_by=member).exists()
            or SplitSettlement.objects.filter(Q(from_member=member) | Q(to_member=member)).exists()
        )
        if has_activity:
            return Response(
                {'error': 'No se puede quitar: el miembro tiene gastos o pagos registrados.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        member.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SplitExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = SplitExpenseSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = (
            SplitExpense.objects.filter(group__user=self.request.user)
            .select_related('group', 'paid_by')
            .prefetch_related('shares__member')
            .order_by('-date', '-id')
        )
        group_id = self.request.query_params.get('group')
        if group_id:
            qs = qs.filter(group_id=group_id)
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class SplitSettlementViewSet(viewsets.ModelViewSet):
    serializer_class = SplitSettlementSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = (
            SplitSettlement.objects.filter(group__user=self.request.user)
            .select_related('group', 'from_member', 'to_member')
            .order_by('-date', '-id')
        )
        group_id = self.request.query_params.get('group')
        if group_id:
            qs = qs.filter(group_id=group_id)
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)
