"""Self-healing for the csrftoken cookie on cookie-authenticated clients.

The SPA reads `csrftoken` from document.cookie and echoes it in X-CSRFToken
for unsafe methods. If a logged-in client somehow lost that cookie (expired,
cleared for the host, or created before the shared cookie domain was
configured), every POST/PATCH/DELETE would fail with 403 "CSRF Failed" until
re-login, because nothing else re-issues it outside the login views.

This middleware re-issues the csrftoken on safe requests from clients that
present the access cookie but no csrftoken, so such sessions recover on the
next GET (e.g. /api/users/me/ at SPA startup). Clients that hold an unreadable
(stale-domain) csrftoken instead recover via the refresh endpoint, which also
re-issues the cookie — see the SPA's 403-retry in services/api.ts.
"""
import json
import logging

import django.middleware.csrf
from django.utils import timezone
from django.conf import settings

audit = logging.getLogger('events.audit')


class AccessAuditMiddleware:
    """Record API actions without bodies, query strings, cookies or free-form paths."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        match = request.resolver_match
        if not match or not request.path_info.startswith('/api/'):
            return response
        response['Cache-Control'] = 'private, no-store'
        if request.method == 'OPTIONS' or match.url_name == 'updates' and request.method == 'GET':
            return response
        obj = str(match.kwargs.get('pk', ''))
        audit.info(json.dumps({
            'time': timezone.now().isoformat(),
            'actor': getattr(request.user, 'pk', None),
            'method': request.method,
            'route': match.url_name,
            'object': obj if obj.isdecimal() else None,
            'status': response.status_code,
        }))
        return response


SAFE_METHODS = ('GET', 'HEAD', 'OPTIONS', 'TRACE')


class EnsureCsrfCookieMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if (
            request.method in SAFE_METHODS
            and settings.JWT_ACCESS_COOKIE in request.COOKIES
            and settings.CSRF_COOKIE_NAME not in request.COOKIES
        ):
            # Generates a secret and flags CSRF_COOKIE_NEEDS_UPDATE so
            # CsrfViewMiddleware (later in the response phase) attaches the
            # csrftoken cookie with the configured domain attributes.
            django.middleware.csrf.get_token(request)

        return self.get_response(request)
