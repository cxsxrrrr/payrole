from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('payments', '0005_unify_payment_methods_into_accounts'),
        ('services', '0004_remove_service_payment_method'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='payment',
            name='payment_method',
        ),
        migrations.DeleteModel(
            name='PaymentMethod',
        ),
    ]
