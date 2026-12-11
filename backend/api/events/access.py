"""One visibility policy for cards, discussions and live updates."""
from django.db.models import Q

from .models import Event


def visible_events(user):
    events = Event.objects.all()
    if user.role == 'MAIN_ADMIN' or user.can_view_all_events:
        return events
    if user.role == 'MEDIA':
        return events.exclude(status__in=['PENDING', 'REJECTED']).filter(
            Q(status__in=['OPEN', 'IN_PROGRESS']) | Q(media_participants=user)
        ).distinct()
    return events.filter(responsible_person=user)


def team_events(user):
    events = visible_events(user)
    if user.role == 'MAIN_ADMIN':
        return events
    return events.filter(Q(responsible_person=user) | Q(media_participants=user)).distinct()


def manages_event(user, event):
    return user.role == 'MAIN_ADMIN' or (
        user.role == 'ORGANIZER' and event.responsible_person_id == user.pk
    )
