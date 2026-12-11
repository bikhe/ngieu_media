"""Start an isolated Django API for Playwright."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend" / "api"))
os.environ.update(
    DJANGO_SETTINGS_MODULE="core.test_settings",
    ALLOWED_HOSTS="127.0.0.1",
    CSRF_TRUSTED_ORIGINS="http://127.0.0.1:5199",
    COOKIE_DOMAIN="none",
    JWT_COOKIE_SECURE="false",
)

import django
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db.models.signals import post_save


def main():
    with TemporaryDirectory(prefix="media-events-e2e-") as directory:
        settings.DATABASES["default"]["NAME"] = str(Path(directory) / "e2e.sqlite3")
        django.setup()

        from events.models import UpdateLog, publish_update_log_to_redis

        # Keep database polling active without connecting to a Redis instance.
        post_save.disconnect(publish_update_log_to_redis, sender=UpdateLog)
        call_command("migrate", interactive=False, verbosity=0)
        users = get_user_model().objects
        users.create_superuser("admin", password=os.environ["E2E_ADMIN_PASSWORD"])
        users.create_user("testdata_operator", role="MEDIA", password=os.environ["E2E_MEDIA_PASSWORD"])
        users.create_user("profile_e2e", role="MEDIA", password=os.environ["E2E_PROFILE_PASSWORD"])
        call_command("runserver", "127.0.0.1:8199", use_reloader=False)


if __name__ == "__main__":
    main()
