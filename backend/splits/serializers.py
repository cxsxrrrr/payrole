from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from accounts.models import Account, User
from accounts.services import resolve_user_by_email

from .models import (
    ExpenseShare, GroupMember, Notification, RecurringSplitExpense,
    SplitExpense, SplitGroup, SplitInvitation, SplitSettlement,
)
from .services import (
    compute_shares, create_settlement_transaction, invite_member_account,
    member_is_self, sync_settlement_transaction, user_display_name, user_in_group,
)


class GroupMemberSerializer(serializers.ModelSerializer):
    is_self = serializers.SerializerMethodField()
    has_account = serializers.SerializerMethodField()

    class Meta:
        model = GroupMember
        fields = ['id', 'name', 'email', 'is_self', 'has_account']

    def get_is_self(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return bool(obj.is_self)
        group = self.context.get('group')
        if group is None:
            group = obj.group
        return member_is_self(obj, group, request.user)

    def get_has_account(self, obj):
        return bool(obj.user_id)


class NewMemberSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    email = serializers.EmailField(required=False, allow_blank=True, max_length=254)

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('El nombre es obligatorio.')
        return value


class InviteUserSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class SplitInvitationSerializer(serializers.ModelSerializer):
    group = serializers.PrimaryKeyRelatedField(read_only=True)
    group_name = serializers.CharField(source='group.name', read_only=True)
    currency = serializers.CharField(source='group.currency', read_only=True)
    invited_by_name = serializers.SerializerMethodField()
    invited_email = serializers.EmailField(source='invited_user.email', read_only=True)
    invited_name = serializers.SerializerMethodField()

    class Meta:
        model = SplitInvitation
        fields = [
            'id', 'group', 'group_name', 'currency', 'status',
            'invited_by_name', 'invited_email', 'invited_name',
            'created_at', 'responded_at',
        ]

    def get_invited_by_name(self, obj):
        return user_display_name(obj.invited_by)

    def get_invited_name(self, obj):
        return user_display_name(obj.invited_user)


class NotificationSerializer(serializers.ModelSerializer):
    invitation = SplitInvitationSerializer(read_only=True)

    class Meta:
        model = Notification
        fields = ['id', 'kind', 'title', 'message', 'is_read', 'created_at', 'invitation']


class SplitGroupSerializer(serializers.ModelSerializer):
    members = serializers.SerializerMethodField()
    my_balance = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()
    pending_invitations = serializers.SerializerMethodField()
    invitations_created = serializers.SerializerMethodField()
    unmatched_emails = serializers.SerializerMethodField()
    my_name = serializers.CharField(max_length=100, write_only=True, required=False, allow_blank=True)
    new_members = NewMemberSerializer(many=True, write_only=True, required=False)

    class Meta:
        model = SplitGroup
        fields = [
            'id', 'name', 'description', 'currency', 'created_at', 'updated_at',
            'members', 'my_balance', 'is_owner', 'pending_invitations',
            'invitations_created', 'unmatched_emails',
            'my_name', 'new_members',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'members', 'my_balance']

    def get_invitations_created(self, obj):
        return getattr(self, '_invitations_created', [])

    def get_unmatched_emails(self, obj):
        return getattr(self, '_unmatched_emails', [])

    def get_members(self, obj):
        ctx = {**self.context, 'group': obj}
        return GroupMemberSerializer(obj.members.all(), many=True, context=ctx).data

    def get_my_balance(self, obj):
        balances = self.context.get('my_balances')
        if balances is None:
            return 0.0
        return float((balances.get(obj.id) or {}).get('my_balance', 0))

    def get_is_owner(self, obj):
        request = self.context.get('request')
        return bool(request and request.user.is_authenticated and obj.user_id == request.user.id)

    def get_pending_invitations(self, obj):
        request = self.context.get('request')
        rows = [
            inv for inv in obj.invitations.all()
            if inv.status == 'pending'
        ]
        rows.sort(key=lambda inv: inv.created_at, reverse=True)
        return [
            {
                'id': inv.id,
                'email': inv.invited_user.email,
                'name': user_display_name(inv.invited_user),
                'created_at': inv.created_at.isoformat(),
                'invited_by_me': bool(request and inv.invited_by_id == request.user.id),
            }
            for inv in rows
        ]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('El nombre del grupo es obligatorio.')
        return value

    def validate(self, attrs):
        new_members = attrs.get('new_members', [])
        if self.instance is None:
            if not new_members:
                raise serializers.ValidationError({'new_members': 'Añade al menos a otra persona al grupo.'})
            my_name = (attrs.get('my_name') or '').strip()
            request = self.context.get('request')
            user = request.user if request is not None else None
            self_name = my_name or ((user.first_name or '').strip() if user else '') or 'Yo'
            names = [self_name.lower()] + [m['name'].strip().lower() for m in new_members]
            if len(set(names)) != len(names):
                raise serializers.ValidationError({'new_members': 'Los nombres de los miembros no pueden repetirse.'})
        else:
            group = self.instance
            new_currency = attrs.get('currency')
            if new_currency and new_currency != group.currency and group.expenses.exists():
                raise serializers.ValidationError({
                    'currency': 'No puedes cambiar la moneda de un grupo que ya tiene gastos.'
                })
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        new_members = validated_data.pop('new_members', [])
        my_name = (validated_data.pop('my_name', '') or '').strip()
        user = validated_data.pop('user', None)
        if user is None:
            user = self.context['request'].user
        group = SplitGroup.objects.create(user=user, **validated_data)
        self_name = my_name or (user.first_name or '').strip() or 'Yo'
        members = [GroupMember(group=group, name=self_name, is_self=True, user=user)]
        for item in new_members:
            members.append(GroupMember(
                group=group,
                name=item['name'].strip(),
                email=(item.get('email') or '').strip(),
            ))
        created_members = GroupMember.objects.bulk_create(members)
        # Si el correo de un miembro añadido pertenece a una cuenta de Payrole,
        # se le envía una invitación pendiente (y su notificación) al instante.
        self._invitations_created = []
        self._unmatched_emails = []
        for member in created_members:
            if member.is_self:
                continue
            email = (member.email or '').strip()
            if not email:
                continue
            target = resolve_user_by_email(email)
            if target is None:
                self._unmatched_emails.append(email)
                continue
            invitation = invite_member_account(group, user, member)
            if invitation is not None:
                self._invitations_created.append({
                    'email': invitation.invited_user.email,
                    'name': member.name,
                })
        return group

    def update(self, instance, validated_data):
        validated_data.pop('new_members', None)
        validated_data.pop('my_name', None)
        validated_data.pop('user', None)
        return super().update(instance, validated_data)


class SplitShareInputSerializer(serializers.Serializer):
    member = serializers.IntegerField()
    value = serializers.DecimalField(max_digits=18, decimal_places=4, required=False, default=Decimal('1'))


class ExpenseShareSerializer(serializers.ModelSerializer):
    member_name = serializers.CharField(source='member.name', read_only=True)

    class Meta:
        model = ExpenseShare
        fields = ['id', 'member', 'member_name', 'amount', 'weight']


class SplitExpenseSerializer(serializers.ModelSerializer):
    shares = ExpenseShareSerializer(many=True, read_only=True)
    paid_by_name = serializers.CharField(source='paid_by.name', read_only=True)
    splits = SplitShareInputSerializer(many=True, write_only=True, required=False)
    group = serializers.PrimaryKeyRelatedField(queryset=SplitGroup.objects.all())
    paid_by = serializers.PrimaryKeyRelatedField(queryset=GroupMember.objects.all())
    recurring_frequency = serializers.ChoiceField(
        choices=RecurringSplitExpense.FREQUENCY_CHOICES,
        required=False,
        write_only=True,
        allow_null=True,
    )

    class Meta:
        model = SplitExpense
        fields = [
            'id', 'group', 'description', 'amount', 'currency', 'paid_by', 'paid_by_name',
            'date', 'split_method', 'notes', 'shares', 'splits', 'created_at',
            'recurring_frequency',
        ]
        read_only_fields = ['id', 'currency', 'paid_by_name', 'shares', 'created_at']
        extra_kwargs = {'notes': {'required': False, 'allow_blank': True}}

    def validate_description(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('La descripción es obligatoria.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        if attrs.get('recurring_frequency') and self.instance is not None:
            raise serializers.ValidationError({
                'recurring_frequency': 'Solo se puede configurar al crear el gasto.',
            })
        group = attrs.get('group') or (self.instance.group if self.instance else None)
        if group is None:
            raise serializers.ValidationError({'group': 'El grupo es obligatorio.'})
        if request is not None and not user_in_group(group, request.user):
            raise serializers.ValidationError({'group': 'No perteneces a este grupo.'})
        if self.instance is not None and 'group' in attrs and attrs['group'].pk != self.instance.group_id:
            raise serializers.ValidationError({'group': 'No se puede cambiar el grupo de un gasto.'})

        paid_by = attrs.get('paid_by') or (self.instance.paid_by if self.instance else None)
        if paid_by is None or paid_by.group_id != group.id:
            raise serializers.ValidationError({'paid_by': 'El miembro que pagó no pertenece al grupo.'})

        amount = attrs.get('amount', self.instance.amount if self.instance else None)
        method = attrs.get('split_method', self.instance.split_method if self.instance else 'equal')
        splits = attrs.get('splits')

        if splits is None:
            if self.instance is None:
                raise serializers.ValidationError({'splits': 'Indica cómo se reparte el gasto.'})
            if 'amount' in attrs or 'split_method' in attrs:
                raise serializers.ValidationError({'splits': 'Si cambias el monto o el método debes reenviar el reparto.'})
            return attrs

        if not splits:
            raise serializers.ValidationError({'splits': 'Debes indicar al menos un participante.'})
        member_ids = [item['member'] for item in splits]
        if len(set(member_ids)) != len(member_ids):
            raise serializers.ValidationError({'splits': 'Hay miembros repetidos en el reparto.'})
        members = {m.id: m for m in group.members.filter(id__in=member_ids)}
        if len(members) != len(member_ids):
            raise serializers.ValidationError({'splits': 'Algún participante no pertenece al grupo.'})
        entries = [(members[item['member']], item.get('value', Decimal('1'))) for item in splits]
        try:
            computed = compute_shares(amount, method, entries)
        except (ValueError, ArithmeticError) as exc:
            raise serializers.ValidationError({'splits': str(exc)})
        attrs['_computed_shares'] = computed
        attrs['_recurring_splits'] = [
            {
                'member': item['member'],
                'value': str(item.get('value', Decimal('1'))),
            }
            for item in splits
        ]
        return attrs

    def _create_shares(self, expense, shares):
        ExpenseShare.objects.bulk_create([
            ExpenseShare(
                expense=expense,
                member=item['member'],
                amount=item['amount'],
                weight=item['weight'],
            )
            for item in shares
        ])

    def create(self, validated_data):
        shares = validated_data.pop('_computed_shares', [])
        recurring_splits = validated_data.pop('_recurring_splits', None)
        recurring_frequency = validated_data.pop('recurring_frequency', None)
        validated_data.pop('splits', None)
        user = validated_data.pop('created_by', None) or self.context['request'].user
        group = validated_data['group']
        validated_data['currency'] = group.currency
        with transaction.atomic():
            expense = SplitExpense.objects.create(created_by=user, **validated_data)
            self._create_shares(expense, shares)
            if recurring_frequency and recurring_splits:
                from transactions.recurring import next_occurrence
                from django.utils import timezone as dj_timezone
                expense_date = expense.date
                if dj_timezone.is_aware(expense_date):
                    expense_date = dj_timezone.localtime(expense_date).date()
                else:
                    expense_date = expense_date.date()
                base = max(expense_date, dj_timezone.localdate())
                RecurringSplitExpense.objects.create(
                    group=group,
                    description=expense.description,
                    amount=expense.amount,
                    paid_by=expense.paid_by,
                    split_method=expense.split_method,
                    splits=recurring_splits,
                    notes=expense.notes,
                    frequency=recurring_frequency,
                    next_date=next_occurrence(base, recurring_frequency),
                    created_by=user,
                )
        return expense

    def update(self, instance, validated_data):
        shares = validated_data.pop('_computed_shares', None)
        validated_data.pop('splits', None)
        validated_data.pop('created_by', None)
        validated_data.pop('group', None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        with transaction.atomic():
            instance.save()
            if shares is not None:
                instance.shares.all().delete()
                self._create_shares(instance, shares)
        return instance


class RecurringSplitExpenseSerializer(serializers.ModelSerializer):
    paid_by_name = serializers.CharField(source='paid_by.name', read_only=True)
    group_name = serializers.CharField(source='group.name', read_only=True)
    currency = serializers.SerializerMethodField()

    class Meta:
        model = RecurringSplitExpense
        fields = [
            'id', 'group', 'group_name', 'description', 'amount', 'currency',
            'paid_by', 'paid_by_name', 'split_method', 'notes', 'splits',
            'frequency', 'next_date', 'status', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'group_name', 'currency', 'paid_by_name', 'created_at', 'updated_at']
        extra_kwargs = {'notes': {'required': False, 'allow_blank': True}}

    def get_currency(self, obj):
        return obj.group.currency

    def validate_description(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('La descripción es obligatoria.')
        return value

    def validate_amount(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError('El monto debe ser mayor que cero.')
        return value

    def _validate_splits_payload(self, splits, group, amount, method):
        if not isinstance(splits, list) or not splits:
            raise serializers.ValidationError({'splits': 'Indica cómo se reparte el gasto.'})
        normalized = []
        member_ids = []
        for item in splits:
            if not isinstance(item, dict):
                raise serializers.ValidationError({'splits': 'Reparto inválido.'})
            try:
                member_id = int(item.get('member'))
            except (TypeError, ValueError):
                raise serializers.ValidationError({'splits': 'Miembro inválido en el reparto.'})
            member_ids.append(member_id)
            value = item.get('value', '1')
            if value in (None, ''):
                value = '1'
            normalized.append({'member': member_id, 'value': str(value)})
        if len(set(member_ids)) != len(member_ids):
            raise serializers.ValidationError({'splits': 'Hay miembros repetidos en el reparto.'})
        members = {m.id: m for m in group.members.filter(id__in=member_ids)}
        if len(members) != len(member_ids):
            raise serializers.ValidationError({'splits': 'Algún participante no pertenece al grupo.'})
        entries = [
            (members[item['member']], Decimal(str(item['value'])))
            for item in normalized
        ]
        try:
            compute_shares(amount, method, entries)
        except (ValueError, ArithmeticError) as exc:
            raise serializers.ValidationError({'splits': str(exc)})
        return normalized

    def validate(self, attrs):
        request = self.context.get('request')
        group = attrs.get('group') or (self.instance.group if self.instance else None)
        if group is None:
            raise serializers.ValidationError({'group': 'El grupo es obligatorio.'})
        if request is not None and not user_in_group(group, request.user):
            raise serializers.ValidationError({'group': 'No perteneces a este grupo.'})
        if self.instance is not None and 'group' in attrs and attrs['group'].pk != self.instance.group_id:
            raise serializers.ValidationError({'group': 'No se puede cambiar el grupo de un gasto recurrente.'})
        paid_by = attrs.get('paid_by') or (self.instance.paid_by if self.instance else None)
        if paid_by is None or paid_by.group_id != group.id:
            raise serializers.ValidationError({'paid_by': 'El miembro que pagó no pertenece al grupo.'})
        amount = attrs.get('amount', self.instance.amount if self.instance else None)
        method = attrs.get('split_method', self.instance.split_method if self.instance else 'equal')
        if 'splits' in attrs:
            attrs['splits'] = self._validate_splits_payload(attrs['splits'], group, amount, method)
        elif self.instance is not None and ('amount' in attrs or 'split_method' in attrs):
            members = {m.id: m for m in group.members.all()}
            entries = []
            for item in (self.instance.splits or []):
                try:
                    member = members.get(int(item.get('member')))
                except (TypeError, ValueError):
                    member = None
                if member is not None:
                    value = item.get('value', '1')
                    entries.append((member, Decimal(str(value if value not in (None, '') else '1'))))
            try:
                compute_shares(amount, method, entries)
            except (ValueError, ArithmeticError) as exc:
                raise serializers.ValidationError({'amount': 'El reparto actual no es válido para el nuevo monto o método: ' + str(exc)})
        elif self.instance is None:
            raise serializers.ValidationError({'splits': 'Indica cómo se reparte el gasto.'})
        return attrs


class SplitSettlementSerializer(serializers.ModelSerializer):
    from_name = serializers.CharField(source='from_member.name', read_only=True)
    to_name = serializers.CharField(source='to_member.name', read_only=True)
    account_name = serializers.CharField(source='account.name', read_only=True)
    is_paid = serializers.SerializerMethodField()
    group = serializers.PrimaryKeyRelatedField(queryset=SplitGroup.objects.all())
    from_member = serializers.PrimaryKeyRelatedField(queryset=GroupMember.objects.all())
    to_member = serializers.PrimaryKeyRelatedField(queryset=GroupMember.objects.all())
    account = serializers.PrimaryKeyRelatedField(
        queryset=Account.objects.all(), required=False, allow_null=True,
    )

    class Meta:
        model = SplitSettlement
        fields = [
            'id', 'group', 'from_member', 'from_name', 'to_member', 'to_name',
            'amount', 'date', 'notes', 'account', 'account_name', 'direct_payment',
            'is_paid', 'created_at',
        ]
        read_only_fields = ['id', 'from_name', 'to_name', 'account_name', 'is_paid', 'created_at']
        extra_kwargs = {'notes': {'required': False, 'allow_blank': True}}

    def get_is_paid(self, obj):
        return True

    def validate(self, attrs):
        request = self.context.get('request')
        group = attrs.get('group') or (self.instance.group if self.instance else None)
        if group is None:
            raise serializers.ValidationError({'group': 'El grupo es obligatorio.'})
        if request is not None and not user_in_group(group, request.user):
            raise serializers.ValidationError({'group': 'No perteneces a este grupo.'})
        if self.instance is not None and 'group' in attrs and attrs['group'].pk != self.instance.group_id:
            raise serializers.ValidationError({'group': 'No se puede cambiar el grupo de un pago.'})
        from_member = attrs.get('from_member') or (self.instance.from_member if self.instance else None)
        to_member = attrs.get('to_member') or (self.instance.to_member if self.instance else None)
        if from_member is None or to_member is None:
            raise serializers.ValidationError('Debes indicar quién paga y quién recibe.')
        if from_member.group_id != group.id or to_member.group_id != group.id:
            raise serializers.ValidationError('Los miembros deben pertenecer al grupo.')
        if from_member.id == to_member.id:
            raise serializers.ValidationError('El miembro que paga y el que recibe deben ser distintos.')
        amount = attrs.get('amount', self.instance.amount if self.instance else None)
        if amount is not None and amount <= 0:
            raise serializers.ValidationError({'amount': 'El monto debe ser mayor que cero.'})

        direct_payment = attrs.get(
            'direct_payment',
            self.instance.direct_payment if self.instance else False,
        )
        account = attrs.get('account', getattr(self.instance, 'account', None))
        if direct_payment:
            # Pago directo entre miembros: no mueve cuentas ni requiere cuenta.
            attrs['account'] = None
            account = None
        elif self.instance is None and account is None:
            raise serializers.ValidationError({
                'account': 'Selecciona la cuenta para registrar el pago o marca «Pago directo».',
            })
        if account is not None:
            user = getattr(request, 'user', None)
            if user is not None and account.user_id != user.id:
                raise serializers.ValidationError({'account': 'Esta cuenta no te pertenece.'})
            if not account.is_active:
                raise serializers.ValidationError({'account': 'La cuenta está inactiva.'})
            if account.currency != group.currency:
                raise serializers.ValidationError({
                    'account': f'La cuenta debe estar en {group.currency} para registrar este pago.',
                })
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        user = validated_data.pop('created_by', None) or self.context['request'].user
        settlement = SplitSettlement.objects.create(created_by=user, **validated_data)
        create_settlement_transaction(settlement)
        return settlement

    @transaction.atomic
    def update(self, instance, validated_data):
        validated_data.pop('created_by', None)
        validated_data.pop('group', None)
        tx = instance.transaction
        old_account = tx.account if tx else None
        old_amount = tx.amount if tx else None
        instance = super().update(instance, validated_data)
        sync_settlement_transaction(instance, old_account=old_account, old_amount=old_amount)
        return instance
