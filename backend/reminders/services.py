import calendar
from datetime import datetime, time, timedelta

import requests
from django.conf import settings
from django.utils import timezone

from .models import NativeReminderDelivery, Reminder

AUTO_REMINDER_DAYS_BEFORE = 3


def _auto_reminder_due(service):
    due_date = service.next_payment_date - timedelta(days=AUTO_REMINDER_DAYS_BEFORE)
    return timezone.make_aware(datetime.combine(due_date, time(9, 0)))


def _auto_reminder_texts(service):
    return (
        f'Pago próximo: {service.name}',
        f'{service.amount} {service.currency} — vence el {service.next_payment_date.isoformat()}.',
    )


def ensure_auto_reminder(service):
    """Crea o actualiza el recordatorio automático 3 días antes del próximo pago."""
    if service.billing_cycle == 'one_time':
        return None
    due = _auto_reminder_due(service)
    title, message = _auto_reminder_texts(service)
    pending = list(Reminder.objects.filter(service=service, status='pending'))
    auto = [r for r in pending if r.title.startswith('Pago próximo:')]
    if auto:
        reminder = auto[0]
        changed = []
        if reminder.due_date != due:
            reminder.due_date = due
            changed.append('due_date')
        if reminder.title != title:
            reminder.title = title
            changed.append('title')
        if reminder.message != message:
            reminder.message = message
            changed.append('message')
        if changed:
            reminder.save(update_fields=changed)
        return reminder
    if pending:
        return None
    return Reminder.objects.create(
        user=service.user,
        service=service,
        reminder_type='service',
        title=title,
        message=message,
        due_date=due,
        frequency='once',
    )


def _build_html(reminder):
    amount = f"{reminder.service.amount} {reminder.service.currency}" if reminder.service else ''
    due = timezone.localtime(reminder.due_date).strftime('%d/%m/%Y %H:%M')
    vence = reminder.service.next_payment_date.strftime('%d/%m/%Y') if reminder.service else ''
    message = reminder.message or 'Tienes un pago pendiente.'
    return f"""<!doctype html>
<html><body style="margin:0;background:#0a0e17;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0a0e17;padding:28px 0;">
    <tr><td align="center">
      <table role="presentation" width="440" cellspacing="0" cellpadding="0"
        style="background:#0d1220;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:28px;">
        <tr><td>
          <h2 style="margin:0 0 8px;color:#e8ecf4;font-size:20px;">{reminder.title}</h2>
          <p style="margin:0 0 14px;color:#96a2b8;font-size:14px;line-height:1.55;">{message}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
            style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:12px;">
            <tr>
              <td style="padding:12px 16px;color:#808ba4;font-size:12px;">Vence</td>
              <td style="padding:12px 16px;color:#e8ecf4;font-size:12px;text-align:right;">{due}</td>
            </tr>
            {f'<tr><td style="padding:0 16px 12px;color:#808ba4;font-size:12px;">Monto</td><td style="padding:0 16px 12px;color:#34d399;font-size:12px;text-align:right;font-weight:bold;">{amount}</td></tr>' if amount else ''}
            {f'<tr><td style="padding:0 16px 12px;color:#808ba4;font-size:12px;">Pago del servicio</td><td style="padding:0 16px 12px;color:#e8ecf4;font-size:12px;text-align:right;">{vence}</td></tr>' if vence else ''}
          </table>
          <p style="margin:20px 0 0;color:#5c6880;font-size:12px;">Enviado desde tu consola de finanzas Payrole.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>"""


def next_reminder_due(reminder, base=None):
    """Próxima fecha de un recordatorio recurrente (None si es de una sola vez)."""
    frequency = reminder.frequency
    if frequency == 'once':
        return None
    base = base or reminder.due_date
    if frequency == 'daily':
        return base + timedelta(days=1)
    if frequency == 'weekly':
        return base + timedelta(days=7)
    if frequency == 'biweekly':
        return base + timedelta(days=14)
    if frequency == 'custom':
        days = reminder.interval_days or 1
        return base + timedelta(days=days)

    local = timezone.localtime(base) if timezone.is_aware(base) else base
    if frequency == 'yearly':
        year = local.year + 1
        month = local.month
    else:  # monthly
        year = local.year + (local.month // 12)
        month = local.month % 12 + 1
    last_day = calendar.monthrange(year, month)[1]
    next_date = local.date().replace(year=year, month=month, day=min(local.day, last_day))
    naive = datetime.combine(next_date, local.time().replace(tzinfo=None))
    return timezone.make_aware(naive, timezone.get_current_timezone())


def finalize_reminder_after_send(reminder):
    """Marca enviado o avanza la próxima fecha si el recordatorio es recurrente.

    Si la notificación nativa está activa y el Atajo aún no reclamó esta
    ocurrencia, se guarda una copia para entregársela en su próxima consulta
    (aunque Telegram/email ya haya finalizado o adelantado la fecha).
    """
    if (
        reminder.status == 'pending'
        and reminder.notify_native
        and reminder.native_notified_at is None
        and reminder.user_id
        and reminder.user.native_reminder_token
    ):
        NativeReminderDelivery.objects.create(
            user_id=reminder.user_id,
            reminder=reminder,
            title=reminder.title,
            message=reminder.message,
            due_date=reminder.due_date,
            reminder_type=reminder.reminder_type,
            frequency=reminder.frequency,
            service_name=reminder.service.name if reminder.service_id else '',
        )
    next_due = next_reminder_due(reminder)
    if next_due is None:
        reminder.status = 'sent'
        reminder.save(update_fields=['status'])
    else:
        reminder.due_date = next_due
        reminder.status = 'pending'
        reminder.native_notified_at = None
        reminder.save(update_fields=['due_date', 'status', 'native_notified_at'])


def send_reminder_email(reminder, finalize=True):
    """Envía el recordatorio por email vía Resend.
    Devuelve: 'sent' | 'not_configured' | 'no_email' | 'provider_error'."""
    if not settings.RESEND_API_KEY:
        return 'not_configured'
    if not reminder.user.email:
        return 'no_email'
    try:
        resp = requests.post(
            'https://api.resend.com/emails',
            headers={'Authorization': f'Bearer {settings.RESEND_API_KEY}', 'Content-Type': 'application/json'},
            json={
                'from': settings.RESEND_FROM,
                'to': [reminder.user.email],
                'subject': f'{reminder.title} — Payrole',
                'html': _build_html(reminder),
            },
            timeout=10,
        )
        if resp.status_code in (200, 201):
            if finalize:
                finalize_reminder_after_send(reminder)
            return 'sent'
        return 'provider_error'
    except requests.RequestException:
        return 'provider_error'


def _native_payload(reminder):
    return {
        'id': reminder.id,
        'title': reminder.title,
        'message': reminder.message,
        'due_date': reminder.due_date.isoformat(),
        'reminder_type': reminder.reminder_type,
        'frequency': reminder.frequency,
        'service_name': reminder.service.name if reminder.service_id else '',
    }


def claim_native_reminders(user):
    """Entrega al iOS Shortcut los recordatorios vencidos con notificación nativa activa.

    Devuelve una lista de diccionarios listos para JSON, ordenados por fecha.
    """
    if not user.native_reminder_token:
        return []
    now = timezone.now()
    reminders = list(
        Reminder.objects.filter(
            user=user,
            status='pending',
            notify_native=True,
            native_notified_at__isnull=True,
            due_date__lte=now,
        )
        .select_related('service')
        .order_by('due_date', 'id')
    )
    deliveries = list(
        NativeReminderDelivery.objects.filter(
            user=user,
            delivered_at__isnull=True,
            due_date__lte=now,
        ).order_by('due_date', 'id')
    )
    if not reminders and not deliveries:
        return []

    entries = []
    if reminders:
        Reminder.objects.filter(pk__in=[r.pk for r in reminders]).update(native_notified_at=now)
    for reminder in reminders:
        reminder.native_notified_at = now
        due = reminder.due_date
        payload = _native_payload(reminder)
        entries.append((due, payload))
        # Si solo usa notificación nativa, aquí mismo se marca/avanza la recurrencia.
        if not reminder.notify_telegram and not reminder.notify_email:
            finalize_reminder_after_send(reminder)
    if deliveries:
        NativeReminderDelivery.objects.filter(pk__in=[d.pk for d in deliveries]).update(delivered_at=now)
        for delivery in deliveries:
            entries.append((delivery.due_date, {
                'id': delivery.reminder_id,
                'title': delivery.title,
                'message': delivery.message,
                'due_date': delivery.due_date.isoformat(),
                'reminder_type': delivery.reminder_type,
                'frequency': delivery.frequency,
                'service_name': delivery.service_name,
            }))
    entries.sort(key=lambda item: item[0])
    return [payload for _, payload in entries]


def send_due_reminder_notifications():
    """Envía los recordatorios vencidos por los canales configurados."""
    from .telegram import send_reminder_telegram

    sent = 0
    skipped = 0
    by_telegram = 0
    by_email = 0
    queryset = (
        Reminder.objects.filter(status='pending', due_date__lte=timezone.now())
        .select_related('user', 'service')
    )
    for reminder in queryset:
        channels_used = False
        any_sent = False
        if reminder.notify_telegram:
            channels_used = True
            result = send_reminder_telegram(reminder, finalize=False)
            if result == 'sent':
                any_sent = True
                by_telegram += 1
        if reminder.notify_email:
            channels_used = True
            email_result = send_reminder_email(reminder, finalize=False)
            if email_result == 'sent':
                any_sent = True
                by_email += 1
        if not channels_used:
            # Solo notificación nativa: la entrega el endpoint del iOS Shortcut.
            continue
        if any_sent:
            finalize_reminder_after_send(reminder)
            sent += 1
        else:
            skipped += 1
    return {
        'sent': sent,
        'skipped': skipped,
        'telegram': by_telegram,
        'email': by_email,
    }


def send_due_reminder_emails():
    """Compatibilidad: despacha por Telegram con respaldo de email."""
    return send_due_reminder_notifications()


def process_due_reminders():
    """Crea en lote los recordatorios que falten para los servicios activos.
    Evita 2 consultas por servicio (exists + create): 2 consultas en total."""
    from services.models import Service
    services = list(
        Service.objects.filter(status='active')
        .exclude(billing_cycle='one_time')
        .select_related('user')
    )
    if not services:
        return 0
    existing = set(
        Reminder.objects.filter(service__in=services, status='pending')
        .values_list('service_id', flat=True)
    )
    tz = timezone.get_current_timezone()
    new_reminders = []
    for service in services:
        if service.id in existing:
            continue
        due_date = service.next_payment_date - timedelta(days=AUTO_REMINDER_DAYS_BEFORE)
        due = timezone.make_aware(datetime.combine(due_date, time(9, 0)), tz)
        title, message = _auto_reminder_texts(service)
        new_reminders.append(Reminder(
            user=service.user,
            service=service,
            reminder_type='service',
            title=title,
            message=message,
            due_date=due,
            frequency='once',
        ))
    if new_reminders:
        Reminder.objects.bulk_create(new_reminders)
    return len(new_reminders)
