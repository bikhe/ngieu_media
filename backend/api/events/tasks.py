import logging
import requests
from celery import shared_task
from datetime import timedelta
from django.conf import settings
from django.contrib.sessions.backends.db import SessionStore
from django.utils import timezone
from .models import Event, UpdateLog, User

logger = logging.getLogger(__name__)

@shared_task
def notify_user(user_id):
    if not settings.ENABLE_TELEGRAM_BOT or not settings.TELEGRAM_BOT_TOKEN:
        return
    chat_id = User.objects.filter(pk=user_id, is_active=True).values_list('telegram_id', flat=True).first()
    if not chat_id:
        return
    try:
        requests.post(
            f"https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}/sendMessage",
            json={"chat_id": chat_id, "text": "В Media Events есть обновления. Откройте приложение."},
            timeout=5,
        ).raise_for_status()
    except requests.RequestException:
        logger.warning("Telegram notification failed")


@shared_task
def check_event_deadlines():
    ENABLE_STRICT_DEADLINES = getattr(settings, 'ENABLE_STRICT_DEADLINES', True)
    if ENABLE_STRICT_DEADLINES:
        updated_count = Event.objects.filter(
            status='IN_PROGRESS', 
            deadline__lt=timezone.now()
        ).update(status='OVERDUE')
        logger.info(f"Marked {updated_count} events as OVERDUE.")

@shared_task
def cleanup_update_logs():
    SessionStore.clear_expired()
    days = settings.UPDATE_LOG_RETENTION_DAYS
    if days > 0:
        cutoff = timezone.now() - timedelta(days=days)
        count, _ = UpdateLog.objects.filter(timestamp__lt=cutoff).delete()
        logger.info("Expired %d update notifications", count)
