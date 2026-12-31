from rest_framework import viewsets, status
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.decorators import api_view, action, permission_classes
from django.contrib.auth import authenticate
from rest_framework.authtoken.models import Token
from .models import User, Account
from .serializers import (
    UserSerializer,
    AccountSerializer,
    RegisterSerializer,
    ChangePasswordSerializer,
)


@api_view(['POST'])
@permission_classes([AllowAny])
def login_view(request):
    identifier = (request.data.get('email') or request.data.get('username') or '').strip()
    password = request.data.get('password')
    if not identifier or not password:
        return Response({'error': 'Email y contraseña son requeridos.'}, status=status.HTTP_400_BAD_REQUEST)
    user = authenticate(request, username=identifier, password=password)
    if user is None:
        user = authenticate(request, username=identifier.lower(), password=password)
    if user:
        token, _ = Token.objects.get_or_create(user=user)
        return Response({'token': token.key, 'user': UserSerializer(user).data})
    return Response({'error': 'Credenciales inválidas. Revisa el email/username y la contraseña.'}, status=status.HTTP_401_UNAUTHORIZED)


@api_view(['POST'])
@permission_classes([AllowAny])
def register_view(request):
    serializer = RegisterSerializer(data=request.data)
    if serializer.is_valid():
        user = serializer.save()
        token, _ = Token.objects.get_or_create(user=user)
        return Response(
            {'token': token.key, 'user': UserSerializer(user).data},
            status=status.HTTP_201_CREATED,
        )
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.all()
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return User.objects.filter(id=self.request.user.id)

    @action(detail=False, methods=['get'])
    def me(self, request):
        return Response(UserSerializer(request.user).data)

    @action(detail=False, methods=['patch'])
    def me_update(self, request):
        serializer = UserSerializer(request.user, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='me_sync')
    def me_sync(self, request):
        """Sincroniza correo y nombre desde Clerk con el usuario local.

        Clerk puede no incluir el correo en el JWT; el frontend lo envía al
        iniciar sesión para que invitaciones por correo encuentren la cuenta.
        """
        user = request.user
        email = (request.data.get('email') or '').strip()
        first_name = (request.data.get('first_name') or '').strip()
        last_name = (request.data.get('last_name') or '').strip()
        merged = False
        changed = []

        if email:
            existing = User.objects.filter(email__iexact=email).exclude(pk=user.pk).first()
            if existing is not None:
                is_placeholder = (user.email or '').lower().endswith('@clerk.payrole.local')
                has_data = user.accounts.exists() or user.transactions.exists() or user.services.exists()
                if is_placeholder and not existing.clerk_id and user.clerk_id and not has_data:
                    old_clerk_id = user.clerk_id
                    User.objects.filter(pk=user.pk).update(
                        clerk_id=None,
                        email=f'clerk-orphan-{user.pk}@clerk.payrole.local',
                    )
                    existing.clerk_id = old_clerk_id
                    existing.save(update_fields=['clerk_id'])
                    merged = True
                    user = existing
            elif user.email != email:
                user.email = email
                changed.append('email')

        if not merged:
            if first_name and user.first_name != first_name:
                user.first_name = first_name
                changed.append('first_name')
            if last_name and user.last_name != last_name:
                user.last_name = last_name
                changed.append('last_name')
            if changed:
                user.save(update_fields=changed)

        return Response({
            'user': UserSerializer(user).data,
            'merged': merged,
            'updated': bool(changed) or merged,
        })

    @action(detail=False, methods=['post'])
    def change_password(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={'request': request})
        if serializer.is_valid():
            request.user.set_password(serializer.validated_data['new_password'])
            request.user.save()
            return Response({'detail': 'Contraseña actualizada.'})
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class AccountViewSet(viewsets.ModelViewSet):
    serializer_class = AccountSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Account.objects.filter(user=self.request.user).order_by('-created_at', '-id')

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if self.action in ('list', 'retrieve'):
            from transactions.services import pending_totals_by_account
            ctx['pending_totals'] = pending_totals_by_account(self.request.user)
        return ctx

    def perform_create(self, serializer):
        account = serializer.save(user=self.request.user)
        if account.is_default:
            self._unset_other_defaults(account)

    def perform_update(self, serializer):
        account = serializer.save()
        if account.is_default:
            self._unset_other_defaults(account)

    def _unset_other_defaults(self, account):
        Account.objects.filter(user=self.request.user, is_default=True).exclude(
            pk=account.pk,
        ).update(is_default=False)
