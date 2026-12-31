import logging

import requests
from django.conf import settings
from django.db import transaction

from .models import User

logger = logging.getLogger(__name__)

CLERK_USERS_API = 'https://api.clerk.com/v1/users'


def merge_user_data(source, target):
    """Fusiona los datos de `source` en `target` y elimina `source`.

    Se usa cuando una cuenta de Clerk (autenticada) tiene el mismo correo que
    un usuario antiguo sin Clerk: el usuario activo conserva su clerk_id y
    hereda cuentas, movimientos, servicios, grupos, notificaciones, etc.
    """
    if source.pk == target.pk:
        return

    with transaction.atomic():
        from transactions.models import Category, Transaction
        from exchanges.models import DailyRate
        from splits.models import GroupMember, SplitInvitation

        # Categorías: si el destino ya tiene una equivalente, se mueven los
        # movimientos y se descarta la duplicada.
        for category in Category.objects.filter(user=source):
            duplicate = (
                Category.objects.filter(
                    user=target,
                    name__iexact=category.name,
                    transaction_type=category.transaction_type,
                )
                .exclude(pk=category.pk)
                .first()
            )
            if duplicate is not None:
                Transaction.objects.filter(category=category).update(category=duplicate)
                category.delete()
            else:
                category.user = target
                category.save(update_fields=['user'])

        # Tipos de cambio diarios: unique (user, date).
        for rate in DailyRate.objects.filter(user=source):
            duplicate = DailyRate.objects.filter(user=target, date=rate.date).exclude(pk=rate.pk).first()
            if duplicate is not None:
                rate.delete()
            else:
                rate.user = target
                rate.save(update_fields=['user'])

        # Tokens de auth antiguos: el usuario activo conserva el suyo.
        from rest_framework.authtoken.models import Token
        Token.objects.filter(user=source).delete()

        # Miembros de grupos: unique (group, user) cuando user no es null.
        for member in GroupMember.objects.filter(user=source):
            duplicate = GroupMember.objects.filter(group_id=member.group_id, user=target).exclude(pk=member.pk).exists()
            if duplicate:
                member.user = None
                member.save(update_fields=['user'])
            else:
                member.user = target
                member.save(update_fields=['user'])

        # Invitaciones recibidas: unique pending (group, invited_user).
        for invitation in SplitInvitation.objects.filter(invited_user=source):
            conflict = (
                SplitInvitation.objects.filter(
                    group_id=invitation.group_id, invited_user=target, status='pending',
                )
                .exclude(pk=invitation.pk)
                .exists()
            )
            if invitation.status == 'pending' and conflict:
                invitation.invited_user = target
                invitation.status = 'cancelled'
                invitation.save(update_fields=['invited_user', 'status'])
            else:
                invitation.invited_user = target
                invitation.save(update_fields=['invited_user'])

        handled = {
            ('transactions.Category', 'user'),
            ('exchanges.DailyRate', 'user'),
            ('authtoken.Token', 'user'),
            ('splits.GroupMember', 'user'),
            ('splits.SplitInvitation', 'invited_user'),
        }
        # Resto de relaciones (cuentas, transacciones, servicios, pagos,
        # recordatorios, grupos, notificaciones, invitaciones enviadas…).
        for rel in User._meta.related_objects:
            field = rel.field
            model = rel.related_model
            if (model._meta.label, field.name) in handled:
                continue
            model.objects.filter(**{field.name: source}).update(**{field.name: target})

        source.delete()


def _clerk_user_by_email(email):
    """Busca una cuenta de Clerk por correo si hay CLERK_SECRET_KEY configurada."""
    key = (getattr(settings, 'CLERK_SECRET_KEY', '') or '').strip()
    if not key:
        return None
    headers = {'Authorization': f'Bearer {key}'}
    for params in (
        {'email_address': [email], 'limit': 20},
        {'email_address[]': email, 'limit': 20},
    ):
        try:
            response = requests.get(CLERK_USERS_API, params=params, headers=headers, timeout=6)
        except requests.RequestException as exc:
            logger.warning('No se pudo consultar Clerk: %s', exc)
            return None
        if response.status_code != 200:
            continue
        try:
            data = response.json()
        except ValueError:
            return None
        if not isinstance(data, list):
            return None
        for row in data:
            emails = [
                (item.get('email_address') or '').strip().lower()
                for item in row.get('email_addresses', [])
            ]
            if email.lower() in emails and row.get('id'):
                return row
        return None
    return None


def resolve_user_by_email(email):
    """Encuentra al usuario de Payrole dueño de `email`.

    1. Busca en la tabla local (case-insensitive).
    2. Si no hay coincidencia directa y Clerk está configurado, consulta Clerk
       por el correo y vincula/crea el usuario local con su clerk_id.
    """
    email = (email or '').strip()
    if not email:
        return None
    local = User.objects.filter(email__iexact=email).first()
    if local is not None and local.clerk_id:
        return local

    row = _clerk_user_by_email(email)
    if row:
        clerk_id = row['id']
        user = User.objects.filter(clerk_id=clerk_id).first()
        if user is not None:
            if local is not None and local.pk != user.pk and not local.clerk_id:
                merge_user_data(local, user)
                local = None
            fields = []
            if (user.email or '').strip().lower() != email.lower():
                if not User.objects.filter(email__iexact=email).exclude(pk=user.pk).exists():
                    user.email = email
                    fields.append('email')
            for attr, value in (
                ('first_name', row.get('first_name') or ''),
                ('last_name', row.get('last_name') or ''),
            ):
                if value and not getattr(user, attr):
                    setattr(user, attr, value)
                    fields.append(attr)
            if fields:
                user.save(update_fields=fields)
            return user
        if local is not None and not local.clerk_id:
            local.clerk_id = clerk_id
            if (local.email or '').strip().lower() != email.lower():
                local.email = email
            local.save(update_fields=['clerk_id', 'email'])
            return local
        if local is None:
            username = f'clerk-{clerk_id[:12]}'
            try:
                return User.objects.create(
                    username=username,
                    email=email,
                    clerk_id=clerk_id,
                    first_name=row.get('first_name') or '',
                    last_name=row.get('last_name') or '',
                )
            except Exception:
                return User.objects.filter(clerk_id=clerk_id).first()
        return local

    return local
