from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('services', '0003_service_account'),
        ('payments', '0005_unify_payment_methods_into_accounts'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='service',
            name='payment_method',
        ),
    ]
