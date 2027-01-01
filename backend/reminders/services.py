from datetime import datetime, time, timedelta

import requests
from django.conf import settings
from django.utils import timezone

from .models import Reminder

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


def send_reminder_email(reminder):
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
            reminder.status = 'sent'
            reminder.save(update_fields=['status'])
            return 'sent'
        return 'provider_error'
    except requests.RequestException:
        return 'provider_error'


def send_due_reminder_notifications():
    """Envía los recordatorios vencidos por Telegram y usa email como respaldo."""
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
        result = send_reminder_telegram(reminder)
        if result == 'sent':
            sent += 1
            by_telegram += 1
            continue
        email_result = send_reminder_email(reminder)
        if email_result == 'sent':
            sent += 1
            by_email += 1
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
            title=title,
            message=message,
            due_date=due,
            frequency='once',
        ))
    if new_reminders:
        Reminder.objects.bulk_create(new_reminders)
    return len(new_reminders)
