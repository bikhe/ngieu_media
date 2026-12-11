"""Login/refresh/logout views that deliver JWTs as httpOnly cookies.

The token values are never returned in the response body, so no JavaScript
(legitimate or malicious) ever holds a long-lived credential.
"""
import django.middleware.csrf
from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.http import require_POST
from rest_framework.response import Response
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .authentication import (
    CookieJWTAuthentication, SessionRefreshToken, clear_auth_cookies, revoke_session, set_auth_cookies,
)


class SessionPairSerializer(TokenObtainPairSerializer):
    token_class = SessionRefreshToken


def _ensure_csrf_cookie(request) -> None:
    """Have CsrfViewMiddleware attach a csrftoken cookie on the way out so the
    SPA can echo it in X-CSRFToken for unsafe methods.

    The secret is rotated on every login — like Django's own login — so a
    CSRF token fixed by a previous (unauthenticated) session cannot survive
    into the authenticated one.
    """
    django.middleware.csrf.rotate_token(request)


class CookieTokenObtainPairView(TokenObtainPairView):
    serializer_class = SessionPairSerializer
    # Credential-based views: never authenticate the caller's existing cookie
    # session. Otherwise a still-valid access cookie with a stale csrftoken
    # would get the login/refresh POST itself rejected with 403 CSRF Failed,
    # leaving no way to recover the session.
    authentication_classes = []

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        if response.status_code == 200 and 'access' in response.data:
            set_auth_cookies(response, response.data['access'], response.data['refresh'])
            del response.data['access']
            del response.data['refresh']
            response.data['status'] = 'ok'
            _ensure_csrf_cookie(request)
        return response


class CookieTokenRefreshView(TokenRefreshView):
    authentication_classes = []  # see CookieTokenObtainPairView

    def post(self, request, *args, **kwargs):
        # The refresh token normally lives in the httpOnly cookie; fall back to
        # the request body for non-browser clients.
        refresh = request.COOKIES.get(settings.JWT_REFRESH_COOKIE) or request.data.get('refresh')
        if not refresh:
            raise InvalidToken('No refresh token provided')

        try:
            token = SessionRefreshToken(refresh)
            CookieJWTAuthentication().get_user(token)
        except (AuthenticationFailed, TokenError):
            response = Response({'detail': 'Session expired'}, status=401)
            clear_auth_cookies(response)
            return response

        response = Response({'status': 'ok'})
        set_auth_cookies(response, str(token.access_token), refresh)
        _ensure_csrf_cookie(request)
        return response


@require_POST
def logout_view(request):
    """POST /api/token/logout/ — clears the auth cookies.

    A plain Django view: CsrfViewMiddleware validates the X-CSRFToken header
    for this POST, and clearing cookies works even when they already expired.
    """
    revoke_session(request)
    response = JsonResponse({'status': 'ok'})
    clear_auth_cookies(response)
    return response
