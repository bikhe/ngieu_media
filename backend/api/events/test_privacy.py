"""Data minimisation, revocation and isolation tests using synthetic users."""
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Comment, Event, UpdateLog, User
from .tasks import cleanup_update_logs, notify_user
from .tests_utils import random_password


class PrivacyTests(TestCase):
    def setUp(self):
        self.password = random_password()
        self.owner = User.objects.create_user('owner', telegram_id='123')
        self.member = User.objects.create_user('member', role='MEDIA', password=self.password)
        self.outsider = User.objects.create_user('other', role='MEDIA')
        self.event = Event.objects.create(
            responsible_person=self.owner, title='Catalogue', date=timezone.now().date(),
            status='OPEN', description='private', short_comment='note', max_participants=2,
            document_link='https://example.test/plan', result_link='https://example.test/result',
            participant_details={str(self.member.pk): {'location_id': 3}},
        )
        self.event.media_participants.add(self.member)
        self.url = f'/api/events/{self.event.pk}/'
        self.client = APIClient()

    def feed(self, user):
        self.client.force_authenticate(user=user)
        return self.client.get('/api/updates/', {'since_id': 0}).data['logs']

    def comments(self, user):
        return [row for row in self.feed(user) if row['entity_type'] == 'comment']

    def test_catalogue_and_private_card(self):
        self.client.force_authenticate(user=self.outsider)
        for card in [self.client.get(self.url).data, self.client.get('/api/events/').data[0]]:
            self.assertEqual(card['participants_count'], 1)
            for key in ('responsible_person', 'media_participants', 'participant_details', 'description',
                        'short_comment', 'result_link', 'document_link'):
                self.assertNotIn(key, card)
        for user in [self.member, self.owner]:
            self.client.force_authenticate(user=user)
            self.assertEqual(self.client.get(self.url).data['result_link'], self.event.result_link)

    def test_legacy_and_new_chat_rows(self):
        comment = Comment.objects.create(event=self.event, author=self.member, text='private')
        log = UpdateLog.objects.get(entity_type='comment')
        self.assertEqual(log.extra_data, {'event_id': self.event.pk})
        UpdateLog.objects.filter(pk=log.pk).update(extra_data={
            'event_id': self.event.pk, 'author': 'member', 'text': comment.text,
        })
        self.assertEqual(self.comments(self.outsider), [])
        self.assertEqual(self.comments(self.member)[0]['extra_data'], {'event_id': self.event.pk})
        with patch('events.views.ENABLE_EVENT_CHAT', False):
            self.assertEqual(self.comments(self.owner), [])
        self.event.media_participants.remove(self.member)
        self.assertEqual(self.comments(self.member), [])
        self.assertEqual(self.client.get(self.url + 'comments/').status_code, 403)
        self.event.status = 'COMPLETED'
        self.event.save()
        self.assertEqual(self.comments(self.outsider), [])
        self.assertEqual(self.client.get(self.url).status_code, 404)
        call_command('minimize_updates', stdout=StringIO())
        log.refresh_from_db()
        self.assertIn('text', log.extra_data)
        call_command('minimize_updates', '--apply', stdout=StringIO())
        log.refresh_from_db()
        self.assertEqual(log.extra_data, {'event_id': self.event.pk})
        self.assertTrue(Comment.objects.filter(pk=comment.pk).exists())

    def test_global_read_does_not_grant_unrelated_access(self):
        viewer = User.objects.create_user('viewer', can_view_all_events=True)
        Comment.objects.create(event=self.event, author=self.member, text='private')
        UpdateLog.objects.create(entity_type='loan', entity_id=400)
        self.assertEqual({row['entity_type'] for row in self.feed(viewer)}, {'event'})
        self.assertNotIn('document_link', self.client.get(self.url).data)
        for path in ('export_csv/', 'analytics/'):
            self.assertEqual(self.client.get('/api/events/' + path).status_code, 403)
        self.assertEqual(self.client.patch(self.url, {'title': 'change'}).status_code, 403)
        self.assertEqual(self.client.post(self.url + 'assign_participant/', {'user_id': self.outsider.pk}).status_code, 403)
        self.assertEqual(self.client.delete(self.url).status_code, 403)

    @override_settings(ENABLE_TELEGRAM_BOT=False, TELEGRAM_BOT_TOKEN='fake')
    def test_disabled_means_no_queue_or_sign_in(self):
        self.client.force_authenticate(user=self.member)
        with patch('events.tasks.notify_user.delay') as delay, self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.post(self.url + 'comments/', {'text': 'private'}).status_code, 201)
        delay.assert_not_called()
        for path in ('link', 'register', 'auth'):
            self.assertEqual(self.client.post(f'/api/telegram/{path}/', {}).status_code, 404)

    @override_settings(ENABLE_TELEGRAM_BOT=True, TELEGRAM_BOT_TOKEN='fake')
    @patch('events.tasks.requests.post')
    def test_minimal_notification_and_unlink_before_delivery(self, post):
        self.client.force_authenticate(user=self.member)
        with patch('events.tasks.notify_user.delay') as delay, self.captureOnCommitCallbacks(execute=True):
            self.client.post(self.url + 'comments/', {'text': 'private'})
        delay.assert_called_once_with(self.owner.pk)
        notify_user(self.owner.pk)
        payload = post.call_args.kwargs['json']
        self.assertEqual(payload['chat_id'], '123')
        self.assertNotIn('private', str(payload))
        self.assertNotIn(self.event.title, str(payload))
        self.client.force_authenticate(user=self.owner)
        self.client.post('/api/users/me/', {'unlink_telegram': True}, format='json')
        notify_user(self.owner.pk)
        post.assert_called_once()
        self.owner.refresh_from_db()
        self.assertIsNone(self.owner.telegram_id)

    @override_settings(PRIVACY_OPERATOR='Example', PRIVACY_CONTACT='team@example.test',
                       PRIVACY_POLICY_URL='https://example.test/privacy', TELEGRAM_BOT_TOKEN='fake')
    def test_public_information_is_allowlisted(self):
        response = self.client.get('/api/public-config/')
        self.assertEqual(response.data, {
            'operator': 'Example', 'contact': 'team@example.test',
            'policy_url': 'https://example.test/privacy', 'telegram_enabled': False,
        })

    @override_settings(JWT_ACCESS_COOKIE='__Host-access', JWT_REFRESH_COOKIE='__Host-refresh',
                       JWT_COOKIE_SECURE=True, STREAM_COOKIE_PATH='/api/updates/stream')
    def test_secure_cookie_scope(self):
        login = self.client.post('/api/token/', {'username': self.member.username, 'password': self.password})
        for name in ['__Host-access', '__Host-refresh']:
            self.assertTrue(login.cookies[name]['secure'])
            self.assertTrue(login.cookies[name]['httponly'])
            self.assertEqual(login.cookies[name]['domain'], '')
            self.assertEqual(login.cookies[name]['path'], '/')
        ticket = self.client.post('/api/updates/').cookies['stream_ticket']
        self.assertTrue(ticket['secure'])
        self.assertEqual(ticket['path'], '/api/updates/stream')
        logout = self.client.post('/api/token/logout/')
        self.assertTrue(logout.cookies['__Host-access']['secure'])
        self.assertEqual(logout.cookies['stream_ticket']['path'], ticket['path'])

    def test_scope_and_revocation(self):
        self.client.post('/api/token/', {'username': self.member.username, 'password': self.password})
        access = self.client.cookies['access'].value
        refresh = self.client.cookies['refresh'].value
        ticket = self.client.post('/api/updates/').cookies['stream_ticket'].value
        other = APIClient()
        self.assertEqual(other.get('/api/updates/', HTTP_X_STREAM_TICKET=ticket).status_code, 200)
        self.assertEqual(other.get('/api/updates/', {'ticket': ticket}).status_code, 401)
        self.assertEqual(other.get('/api/updates/', HTTP_X_STREAM_TICKET=access).status_code, 401)
        self.assertEqual(other.get('/api/users/me/', HTTP_AUTHORIZATION='Bearer ' + ticket).status_code, 401)
        self.client.post('/api/token/logout/')
        self.assertEqual(other.get('/api/updates/', HTTP_X_STREAM_TICKET=ticket).status_code, 401)
        self.assertEqual(other.get('/api/users/me/', HTTP_AUTHORIZATION='Bearer ' + access).status_code, 401)
        self.assertEqual(other.post('/api/token/refresh/', {'refresh': refresh}).status_code, 401)

    def test_password_change_ends_other_sessions(self):
        other = APIClient()
        for client in (self.client, other):
            client.post('/api/token/', {'username': self.member.username, 'password': self.password})
        self.client.post('/api/users/change_password/', {'old_password': self.password, 'new_password': random_password()})
        self.assertEqual(self.client.get('/api/users/me/').status_code, 200)
        self.assertEqual(other.get('/api/users/me/').status_code, 401)
        self.assertEqual(other.post('/api/token/refresh/').status_code, 401)

    def test_audit_has_no_content_or_query(self):
        self.client.force_authenticate(user=self.member)
        with self.assertLogs('events.audit', level='INFO') as logs:
            response = self.client.post(self.url + 'comments/?other=secret', {'text': 'private'})
        self.assertIn('no-store', response['Cache-Control'])
        line = logs.output[0]
        self.assertIn('event-comments', line)
        self.assertIn(f'"actor": {self.member.pk}', line)
        self.assertNotIn('secret', line)
        self.assertNotIn('private', line)

    @override_settings(UPDATE_LOG_RETENTION_DAYS=2)
    def test_cleanup_respects_configured_cutoff(self):
        old = UpdateLog.objects.first()
        UpdateLog.objects.filter(pk=old.pk).update(timestamp=timezone.now() - timedelta(days=3))
        count = UpdateLog.objects.count()
        with override_settings(UPDATE_LOG_RETENTION_DAYS=0):
            cleanup_update_logs()
            self.assertEqual(UpdateLog.objects.count(), count)
        cleanup_update_logs()
        self.assertEqual(UpdateLog.objects.count(), count - 1)
        self.assertFalse(UpdateLog.objects.filter(pk=old.pk).exists())
