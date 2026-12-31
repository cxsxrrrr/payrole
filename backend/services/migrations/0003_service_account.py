import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0005_account_payment_fields'),
        ('services', '0002_service_svc_user_status_date_idx'),
    ]

    operations = [
        migrations.AddField(
            model_name='service',
            name='account',
            field=models.ForeignKey(
                blank=True,
                help_text='Cuenta con la que se paga el servicio (opcional; si falta se usa la predeterminada)',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='services',
                to='accounts.account',
            ),
        ),
    ]
