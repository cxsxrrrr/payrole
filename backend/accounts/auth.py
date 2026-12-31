"""Autenticación con Clerk: verifica el JWT de sesión contra el JWKS público."""
import jwt
from django.conf import settings
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from .models import User

_jwk_client = None


def get_jwk_client():
    global _jwk_client
    if _jwk_client is None:
        from jwt import PyJWKClient
        _jwk_client = PyJWKClient(
            f"{settings.CLERK_JWT_ISSUER}/.well-known/jwks.json",
            cache_keys=True,
        )
    return _jwk_client


class ClerkJWTAuthentication(BaseAuthentication):
    """Acepta `Authorization: Bearer <token de sesión de Clerk>`."""

    keyword = 'Bearer'

    def authenticate(self, request):
        header = request.META.get('HTTP_AUTHORIZATION')
        if not header:
            return None
        parts = header.split()
        if len(parts) != 2 or parts[0].lower() != self.keyword.lower():
            return None
        if not settings.CLERK_JWT_ISSUER:
            raise AuthenticationFailed('Clerk no está configurado en este backend.')
        token = parts[1]
        try:
            signing_key = get_jwk_client().get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=['RS256'],
                issuer=settings.CLERK_JWT_ISSUER,
                options={'verify_exp': True},
            )
        except jwt.PyJWTError:
            raise AuthenticationFailed('Token de Clerk inválido o expirado.')

        clerk_id = payload.get('sub')
        if not clerk_id:
            raise AuthenticationFailed('El token de Clerk no tiene usuario.')

        user = self._get_or_create_user(clerk_id, payload)
        return (user, token)

    def _get_or_create_user(self, clerk_id, payload):
        user = User.objects.filter(clerk_id=clerk_id).first()
        if user is not None:
            email = (payload.get('email') or '').strip()
            if email and (user.email or '').strip().lower() != email.lower():
                from .services import merge_user_data
                other = User.objects.filter(email__iexact=email).exclude(pk=user.pk).first()
                if other is None:
                    user.email = email
                    user.save(update_fields=['email'])
                elif not other.clerk_id:
                    merge_user_data(other, user)
                    user.email = email
                    user.save(update_fields=['email'])
            return user

        email = (payload.get('email') or '').strip() or None
        if email:
            user = User.objects.filter(email__iexact=email).first()
            if user is not None:
                if user.clerk_id and user.clerk_id != clerk_id:
                    # Otra cuenta activa ya está vinculada a ese correo.
                    pass
                else:
                    user.clerk_id = clerk_id
                    user.save(update_fields=['clerk_id'])
                    return user

        username = f"clerk-{clerk_id[:12]}"
        try:
            return User.objects.create(
                username=username,
                email=email or f"{username}@clerk.payrole.local",
                clerk_id=clerk_id,
            )
        except Exception:
            return User.objects.get(username=username)
