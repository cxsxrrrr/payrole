import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0005_account_payment_fields'),
        ('payments', '0003_payment_pay_user_status_created_idx'),
    ]

    operations = [
        migrations.AddField(
            model_name='payment',
            name='account',
            field=models.ForeignKey(
                blank=True,
                help_text='Cuenta desde la que se paga (también tarjeta, PayPal, banco, etc.)',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='payments',
                to='accounts.account',
            ),
        ),
    ]
