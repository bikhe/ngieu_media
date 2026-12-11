"""Cookie-based JWT authentication.

Tokens are delivered in httpOnly cookies instead of localStorage so that a
successful XSS cannot exfiltrate long-lived credentials. Cookie-authenticated
unsafe requests (POST/PUT/PATCH/DELETE) are additionally protected with
Django's CSRF machinery: the frontend reads the csrftoken cookie and echoes
it in the X-CSRFToken header.
"""
from datetime import timedelta

from django.conf import settings
from django.contrib.sessions.backends.db import SessionStore
from django.utils.crypto import constant_time_compare
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken, Token
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication


def _dummy_get_response(request):
    return None


class CSRFCheck(CsrfViewMiddleware):
    """CsrfViewMiddleware variant whose _reject returns the failure reason.

    The stock middleware returns the CSRF failure-view HttpResponse from
    process_view(), which is useless when interpolated into a PermissionDenied
    detail. Mirrors rest_framework.authentication.CSRFCheck.
    """

    def _reject(self, request, reason):
        return reason


class StreamTicket(Token):
    token_type = 'stream'
    lifetime = timedelta(seconds=30)


class SessionRefreshToken(RefreshToken):
    @classmethod
    def for_user(cls, user):
        token = super().for_user(user)
        # Keep revocable state server-side. No JWT or password goes into the session.
        session = SessionStore()
        session['media_user'] = user.pk
        session['media_auth'] = user.get_session_auth_hash()
        session.set_expiry(cls.lifetime)
        session.create()
        token['sid'] = session.session_key
        return token


def revoke_session(request):
    for name, token_type in ((settings.JWT_REFRESH_COOKIE, RefreshToken),
                             (settings.JWT_ACCESS_COOKIE, AccessToken)):
        raw = request.COOKIES.get(name)
        if not raw:
            continue
        try:
            sid = token_type(raw).get('sid')
        except TokenError:
            continue
        if sid:
            SessionStore(session_key=sid).delete()


class CookieJWTAuthentication(JWTAuthentication):
    """Authenticates via Authorization header (B2B clients, SSE broker) or
    via the httpOnly access cookie (browsers)."""

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        session = SessionStore(session_key=validated_token.get('sid'))
        if session.get('media_user') != user.pk or not constant_time_compare(
            session.get('media_auth', ''), user.get_session_auth_hash()
        ):
            raise InvalidToken('Session expired')
        return user

    def authenticate(self, request):
        header = self.get_header(request)
        if header is not None:
            return super().authenticate(request)

        raw_token = request.COOKIES.get(settings.JWT_ACCESS_COOKIE)
        if raw_token is None:
            return None

        validated_token = self.get_validated_token(raw_token)
        user = self.get_user(validated_token)

        if request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            self._enforce_csrf(request)

        return user, validated_token

    def _enforce_csrf(self, request):
        # Same approach as DRF's SessionAuthentication.enforce_csrf.
        check = CSRFCheck(_dummy_get_response)
        check.process_request(request)
        rejection_reason = check.process_view(request, None, (), {})
        if rejection_reason:
            raise PermissionDenied(f'CSRF Failed: {rejection_reason}')


def set_auth_cookies(response, access: str, refresh: str) -> None:
    """Attach httpOnly access/refresh cookies to a login/refresh response."""
    secure = getattr(settings, 'JWT_COOKIE_SECURE', False)
    samesite = getattr(settings, 'JWT_COOKIE_SAMESITE', 'Lax')
    access_lifetime = int(settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME'].total_seconds())
    refresh_lifetime = int(settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'].total_seconds())

    response.set_cookie(
        settings.JWT_ACCESS_COOKIE, access,
        max_age=access_lifetime, httponly=True, secure=secure, samesite=samesite, path='/', domain=getattr(settings, 'JWT_COOKIE_DOMAIN', None)
    )
    response.set_cookie(
        settings.JWT_REFRESH_COOKIE, refresh,
        max_age=refresh_lifetime, httponly=True, secure=secure, samesite=samesite, path='/', domain=getattr(settings, 'JWT_COOKIE_DOMAIN', None)
    )


def clear_auth_cookies(response) -> None:
    """Remove host-only credentials."""
    response.delete_cookie('stream_ticket', path=settings.STREAM_COOKIE_PATH)
    for name in (settings.JWT_ACCESS_COOKIE, settings.JWT_REFRESH_COOKIE):
        response.delete_cookie(name, path='/')
