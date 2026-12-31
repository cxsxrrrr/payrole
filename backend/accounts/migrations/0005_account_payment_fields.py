from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0004_account_acc_user_currency_idx'),
    ]

    operations = [
        migrations.AddField(
            model_name='account',
            name='provider',
            field=models.CharField(blank=True, default='', max_length=100),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name='account',
            name='last_four',
            field=models.CharField(blank=True, default='', max_length=4),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name='account',
            name='expiry_date',
            field=models.CharField(blank=True, default='', max_length=7),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name='account',
            name='is_default',
            field=models.BooleanField(default=False),
        ),
    ]
