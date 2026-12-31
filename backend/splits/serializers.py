from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from .models import ExpenseShare, GroupMember, SplitExpense, SplitGroup, SplitSettlement
from .services import compute_shares


class GroupMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model = GroupMember
        fields = ['id', 'name', 'email', 'is_self']
        read_only_fields = ['id', 'is_self']


class NewMemberSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    email = serializers.EmailField(required=False, allow_blank=True, max_length=254)

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('El nombre es obligatorio.')
        return value


class SplitGroupSerializer(serializers.ModelSerializer):
    members = GroupMemberSerializer(many=True, read_only=True)
    my_balance = serializers.SerializerMethodField()
    my_name = serializers.CharField(max_length=100, write_only=True, required=False, allow_blank=True)
    new_members = NewMemberSerializer(many=True, write_only=True, required=False)

    class Meta:
        model = SplitGroup
        fields = [
            'id', 'name', 'description', 'currency', 'created_at', 'updated_at',
            'members', 'my_balance', 'my_name', 'new_members',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'members', 'my_balance']

    def get_my_balance(self, obj):
        balances = self.context.get('my_balances')
        if balances is None:
            return 0.0
        return float((balances.get(obj.id) or {}).get('my_balance', 0))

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
        members = [GroupMember(group=group, name=self_name, is_self=True)]
        for item in new_members:
            members.append(GroupMember(
                group=group,
                name=item['name'].strip(),
                email=(item.get('email') or '').strip(),
            ))
        GroupMember.objects.bulk_create(members)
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

    class Meta:
        model = SplitExpense
        fields = [
            'id', 'group', 'description', 'amount', 'currency', 'paid_by', 'paid_by_name',
            'date', 'split_method', 'notes', 'shares', 'splits', 'created_at',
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
        group = attrs.get('group') or (self.instance.group if self.instance else None)
        if group is None:
            raise serializers.ValidationError({'group': 'El grupo es obligatorio.'})
        if request is not None and group.user_id != request.user.id:
            raise serializers.ValidationError({'group': 'Este grupo no te pertenece.'})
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
        validated_data.pop('splits', None)
        user = validated_data.pop('created_by', None) or self.context['request'].user
        group = validated_data['group']
        validated_data['currency'] = group.currency
        with transaction.atomic():
            expense = SplitExpense.objects.create(created_by=user, **validated_data)
            self._create_shares(expense, shares)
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


class SplitSettlementSerializer(serializers.ModelSerializer):
    from_name = serializers.CharField(source='from_member.name', read_only=True)
    to_name = serializers.CharField(source='to_member.name', read_only=True)
    group = serializers.PrimaryKeyRelatedField(queryset=SplitGroup.objects.all())
    from_member = serializers.PrimaryKeyRelatedField(queryset=GroupMember.objects.all())
    to_member = serializers.PrimaryKeyRelatedField(queryset=GroupMember.objects.all())

    class Meta:
        model = SplitSettlement
        fields = [
            'id', 'group', 'from_member', 'from_name', 'to_member', 'to_name',
            'amount', 'date', 'notes', 'created_at',
        ]
        read_only_fields = ['id', 'from_name', 'to_name', 'created_at']
        extra_kwargs = {'notes': {'required': False, 'allow_blank': True}}

    def validate(self, attrs):
        request = self.context.get('request')
        group = attrs.get('group') or (self.instance.group if self.instance else None)
        if group is None:
            raise serializers.ValidationError({'group': 'El grupo es obligatorio.'})
        if request is not None and group.user_id != request.user.id:
            raise serializers.ValidationError({'group': 'Este grupo no te pertenece.'})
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
        return attrs

    def create(self, validated_data):
        user = validated_data.pop('created_by', None) or self.context['request'].user
        return SplitSettlement.objects.create(created_by=user, **validated_data)

    def update(self, instance, validated_data):
        validated_data.pop('created_by', None)
        validated_data.pop('group', None)
        return super().update(instance, validated_data)
