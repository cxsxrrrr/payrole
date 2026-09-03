from django.contrib.auth.backends import ModelBackend
from django.contrib.auth import get_user_model

UserModel = get_user_model()


class EmailOrUsernameBackend(ModelBackend):
    """Autentica por email (USERNAME_FIELD) o por 'username', sin sensibilidad a mayúsculas."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        if username is None or password is None:
            return None
        identifier = str(username).strip().lower()
        if not identifier:
            return None
        for field in ['email', 'username']:
            try:
                user = UserModel.objects.get(**{f'{field}__iexact': identifier})
            except UserModel.DoesNotExist:
                continue
            except UserModel.MultipleObjectsReturned:
                try:
                    user = UserModel.objects.get(**{f'{field}__iexact': identifier, 'is_active': True})
                except UserModel.DoesNotExist:
                    return None
                except UserModel.MultipleObjectsReturned:
                    return None
            if user.check_password(password) and self.user_can_authenticate(user):
                return user
        return None
