from django.db import migrations, models
import django.utils.timezone


def dedupe_daily_rates(apps, schema_editor):
    """Deja una sola tasa por fecha (la más reciente) antes de hacerla global."""
    DailyRate = apps.get_model('exchanges', 'DailyRate')
    seen_dates = set()
    rows = DailyRate.objects.all().order_by('date', '-updated_at', '-id')
    for row in rows:
        if row.date in seen_dates:
            row.delete()
        else:
            seen_dates.add(row.date)


class Migration(migrations.Migration):

    dependencies = [
        ('exchanges', '0004_exchangeoperation_op_user_status_date_idx_and_more'),
    ]

    operations = [
        migrations.RunPython(dedupe_daily_rates, migrations.RunPython.noop),
        migrations.AlterUniqueTogether(
            name='dailyrate',
            unique_together=set(),
        ),
        migrations.RemoveField(
            model_name='dailyrate',
            name='user',
        ),
        migrations.AlterField(
            model_name='dailyrate',
            name='date',
            field=models.DateField(default=django.utils.timezone.localdate, unique=True),
        ),
    ]
