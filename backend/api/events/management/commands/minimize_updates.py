from django.core.management.base import BaseCommand

from events.models import UpdateLog


class Command(BaseCommand):
    help = 'Count obsolete update payloads. Use --apply to strip private fields after review.'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true')

    def handle(self, *args, **options):
        count = 0
        batch = []
        for record in UpdateLog.objects.exclude(extra_data={}).order_by('pk').iterator(chunk_size=500):
            data = record.notification_data
            if record.extra_data == data:
                continue
            count += 1
            if options['apply']:
                record.extra_data = data
                batch.append(record)
                if len(batch) == 500:
                    UpdateLog.objects.bulk_update(batch, ['extra_data'])
                    batch.clear()
        if batch:
            UpdateLog.objects.bulk_update(batch, ['extra_data'])
        self.stdout.write(('Updated ' if options['apply'] else 'Would update ') + str(count))
