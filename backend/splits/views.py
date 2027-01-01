from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.models import User
from accounts.services import resolve_user_by_email

from .models import (
    ExpenseShare, GroupMember, Notification, RecurringSplitExpense, SplitExpense,
    SplitGroup, SplitInvitation, SplitSettlement,
)
from .serializers import (
    GroupMemberSerializer,
    InviteUserSerializer,
    NewMemberSerializer,
    NotificationSerializer,
    RecurringSplitExpenseSerializer,
    SplitExpenseSerializer,
    SplitGroupSerializer,
    SplitInvitationSerializer,
    SplitSettlementSerializer,
)
from .services import (
    delete_split_settlement, global_summary, group_summary, invite_member_account,
    member_is_self, member_name_for_user, notify_split_expense_debtors,
    process_due_recurring_split_expenses, self_balances_by_group, user_display_name,
    user_in_group, visible_groups,
)


def _invitation_context(view):
    return view.get_serializer_context()


class SplitGroupViewSet(viewsets.ModelViewSet):
    serializer_class = SplitGroupSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            visible_groups(self.request.user)
            .prefetch_related('members', 'invitations__invited_user')
            .order_by('-updated_at', '-id')
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['my_balances'] = self_balances_by_group(self.request.user)
        return ctx

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def list(self, request, *args, **kwargs):
        process_due_recurring_split_expenses(user=request.user)
        return super().list(request, *args, **kwargs)

    def perform_destroy(self, instance):
        if instance.user_id != self.request.user.id:
            raise PermissionDenied('Solo quien creó el grupo puede eliminarlo.')
        instance.delete()

    def retrieve(self, request, *args, **kwargs):
        group = self.get_object()
        process_due_recurring_split_expenses(group=group)
        summary = group_summary(group, request.user)
        data = self.get_serializer(group).data
        data['summary'] = summary
        return Response(data)

    @action(detail=False, methods=['get'])
    def summary(self, request):
        process_due_recurring_split_expenses(user=request.user)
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
        # Si el correo pertenece a una cuenta de Payrole, se invita al instante.
        invitation = invite_member_account(group, request.user, member)
        data = GroupMemberSerializer(member, context={'request': request, 'group': group}).data
        email = (member.email or '').strip()
        if invitation is not None:
            data['invitation_sent'] = True
            data['invited_email'] = invitation.invited_user.email
        elif email and resolve_user_by_email(email) is None:
            data['invitation_unmatched'] = True
        return Response(data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='invite')
    def invite(self, request, pk=None):
        """Invita a una cuenta existente de Payrole por correo; le llega una notificación."""
        group = self.get_object()
        serializer = InviteUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email'].strip().lower()
        target = resolve_user_by_email(email)
        if target is None:
            return Response(
                {'email': 'No encontramos una cuenta de Payrole con ese correo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if target.id == request.user.id:
            return Response(
                {'email': 'No puedes invitarte a ti mismo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if target.id == group.user_id or group.members.filter(user=target).exists():
            return Response(
                {'email': 'Esa persona ya pertenece al grupo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if group.invitations.filter(invited_user=target, status='pending').exists():
            return Response(
                {'email': 'Ya hay una invitación pendiente para esa persona.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Si ya existía un miembro manual con ese correo, se vincula al aceptar la invitación.
        placeholder = group.members.filter(user__isnull=True, email__iexact=email).first()
        with transaction.atomic():
            invitation = SplitInvitation.objects.create(
                group=group,
                invited_by=request.user,
                invited_user=target,
                member=placeholder,
            )
            Notification.objects.create(
                user=target,
                kind='split_invitation',
                title='Invitación a gastos compartidos',
                message=f'{user_display_name(request.user)} te invitó al grupo «{group.name}».',
                invitation=invitation,
            )
        return Response(
            SplitInvitationSerializer(invitation, context=_invitation_context(self)).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['delete'], url_path=r'members/(?P<member_id>\d+)')
    def remove_member(self, request, pk=None, member_id=None):
        group = self.get_object()
        member = group.members.filter(pk=member_id).first()
        if member is None:
            return Response({'error': 'Miembro no encontrado.'}, status=status.HTTP_404_NOT_FOUND)
        is_owner_member = (
            (member.user_id is not None and member.user_id == group.user_id)
            or (member.user_id is None and member.is_self)
        )
        if member_is_self(member, group, request.user):
            return Response(
                {'error': 'No puedes quitarte a ti mismo del grupo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if is_owner_member:
            return Response(
                {'error': 'No se puede quitar al creador del grupo.'},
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
        user = self.request.user
        qs = (
            SplitExpense.objects.filter(Q(group__user=user) | Q(group__members__user=user))
            .distinct()
            .select_related('group', 'paid_by')
            .prefetch_related('shares__member')
            .order_by('-date', '-id')
        )
        group_id = self.request.query_params.get('group')
        if group_id:
            qs = qs.filter(group_id=group_id)
        return qs

    def list(self, request, *args, **kwargs):
        process_due_recurring_split_expenses(user=request.user)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        expense = serializer.save(created_by=self.request.user)
        notify_split_expense_debtors(expense)


class RecurringSplitExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = RecurringSplitExpenseSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = (
            RecurringSplitExpense.objects.filter(group__in=visible_groups(user))
            .select_related('group', 'paid_by')
            .order_by('next_date', 'id')
        )
        group_id = self.request.query_params.get('group')
        if group_id:
            qs = qs.filter(group_id=group_id)
        return qs

    def list(self, request, *args, **kwargs):
        process_due_recurring_split_expenses(user=request.user)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=['post'])
    def toggle(self, request, pk=None):
        recurring = self.get_object()
        recurring.status = 'paused' if recurring.status == 'active' else 'active'
        recurring.save(update_fields=['status', 'updated_at'])
        return Response(self.get_serializer(recurring).data)


class SplitSettlementViewSet(viewsets.ModelViewSet):
    serializer_class = SplitSettlementSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = (
            SplitSettlement.objects.filter(Q(group__user=user) | Q(group__members__user=user))
            .distinct()
            .select_related('group', 'from_member', 'to_member', 'account')
            .order_by('-date', '-id')
        )
        group_id = self.request.query_params.get('group')
        if group_id:
            qs = qs.filter(group_id=group_id)
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @transaction.atomic
    def perform_destroy(self, instance):
        delete_split_settlement(instance)


class SplitInvitationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = SplitInvitationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        base = SplitInvitation.objects.select_related(
            'group', 'invited_by', 'invited_user', 'member',
        )
        if self.action in ('accept', 'reject'):
            return base.filter(invited_user=user)
        if self.action == 'cancel':
            return base.filter(
                Q(invited_by=user)
                | Q(group__user=user)
                | Q(group__members__user=user)
            ).distinct()
        return base.filter(Q(invited_user=user) | Q(invited_by=user))

    def _mark_read(self, invitation, user):
        Notification.objects.filter(
            invitation=invitation, user=user, is_read=False,
        ).update(is_read=True, read_at=timezone.now())

    @action(detail=True, methods=['post'])
    def accept(self, request, pk=None):
        invitation = self.get_object()
        with transaction.atomic():
            invitation = (
                SplitInvitation.objects.select_for_update()
                .select_related('group', 'invited_by', 'invited_user', 'member')
                .get(pk=invitation.pk)
            )
            if invitation.status != 'pending':
                return Response(
                    {'detail': 'Esta invitación ya no está pendiente.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            group = invitation.group
            member = None
            if invitation.member_id:
                candidate = GroupMember.objects.filter(
                    pk=invitation.member_id, group=group,
                ).first()
                if candidate and candidate.user_id in (None, request.user.id):
                    member = candidate
            if member is None:
                member = GroupMember.objects.filter(group=group, user=request.user).first()
            if member is None:
                member = GroupMember.objects.create(
                    group=group,
                    user=request.user,
                    name=member_name_for_user(request.user, group),
                    email=(request.user.email or ''),
                )
            else:
                changed = []
                if member.user_id is None:
                    member.user_id = request.user.id
                    changed.append('user')
                if not member.email and request.user.email:
                    member.email = request.user.email
                    changed.append('email')
                if changed:
                    member.save(update_fields=changed)

            invitation.status = 'accepted'
            invitation.responded_at = timezone.now()
            invitation.member = member
            invitation.save(update_fields=['status', 'responded_at', 'member'])

            self._mark_read(invitation, invitation.invited_user)
            if invitation.invited_by_id != request.user.id:
                Notification.objects.create(
                    user=invitation.invited_by,
                    kind='split_invitation_accepted',
                    title='Invitación aceptada',
                    message=f'{user_display_name(request.user)} aceptó tu invitación al grupo «{group.name}».',
                    invitation=invitation,
                )
        return Response({
            'detail': 'Invitación aceptada.',
            'group_id': group.id,
            'invitation': SplitInvitationSerializer(invitation, context=_invitation_context(self)).data,
        })

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        invitation = self.get_object()
        with transaction.atomic():
            invitation = (
                SplitInvitation.objects.select_for_update()
                .select_related('group', 'invited_by', 'invited_user', 'member')
                .get(pk=invitation.pk)
            )
            if invitation.status != 'pending':
                return Response(
                    {'detail': 'Esta invitación ya no está pendiente.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            invitation.status = 'rejected'
            invitation.responded_at = timezone.now()
            invitation.save(update_fields=['status', 'responded_at'])
            group = invitation.group
            self._mark_read(invitation, invitation.invited_user)
            if invitation.invited_by_id != request.user.id:
                Notification.objects.create(
                    user=invitation.invited_by,
                    kind='split_invitation_rejected',
                    title='Invitación rechazada',
                    message=f'{user_display_name(request.user)} rechazó tu invitación al grupo «{group.name}».',
                    invitation=invitation,
                )
        return Response({
            'detail': 'Invitación rechazada.',
            'invitation': SplitInvitationSerializer(invitation, context=_invitation_context(self)).data,
        })

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        invitation = self.get_object()
        with transaction.atomic():
            invitation = (
                SplitInvitation.objects.select_for_update()
                .select_related('group', 'invited_by', 'invited_user', 'member')
                .get(pk=invitation.pk)
            )
            if invitation.status != 'pending':
                return Response(
                    {'detail': 'Solo se pueden cancelar invitaciones pendientes.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            invitation.status = 'cancelled'
            invitation.responded_at = timezone.now()
            invitation.save(update_fields=['status', 'responded_at'])
            self._mark_read(invitation, invitation.invited_user)
        return Response({
            'detail': 'Invitación cancelada.',
            'invitation': SplitInvitationSerializer(invitation, context=_invitation_context(self)).data,
        })


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            Notification.objects.filter(user=self.request.user)
            .select_related('invitation__group', 'invitation__invited_by', 'invitation__invited_user')
            .order_by('-created_at', '-id')
        )

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()[:50]
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['post'])
    def read(self, request, pk=None):
        notification = self.get_object()
        if not notification.is_read:
            notification.is_read = True
            notification.read_at = timezone.now()
            notification.save(update_fields=['is_read', 'read_at'])
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=['post'], url_path='read-all')
    def read_all(self, request):
        updated = Notification.objects.filter(
            user=request.user, is_read=False,
        ).update(is_read=True, read_at=timezone.now())
        return Response({'detail': 'Notificaciones marcadas como leídas.', 'updated': updated})
