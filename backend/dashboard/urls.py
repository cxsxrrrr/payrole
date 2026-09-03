from django.urls import path
from .views import DashboardSummaryView, CalendarEventsView

urlpatterns = [
    path('summary/', DashboardSummaryView.as_view(), name='dashboard-summary'),
    path('calendar/', CalendarEventsView.as_view(), name='calendar-events'),
]
