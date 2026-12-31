import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage, getCached, isCanceled } from '../api/axios';
import { Badge, Button, EmptyState, PanelLoader } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import useMediaQuery from '../hooks/useMediaQuery';
import { CalendarDays, ChevronLeft, ChevronRight, Wallet, Clock3, BellRing, Eye } from 'lucide-react';

const DAY_NAMES = ['do', 'lu', 'ma', 'mi', 'ju', 'vi', 'sá'];
const MONTHYEAR = 'es-VE';
const MAX_EVENTS_PER_DAY = 3;
const MAX_UPCOMING = 12;

const kindMeta = {
  service: { label: 'Servicio', tone: 'violet', tile: 'tile--violet', eventClass: 'cal-event--service', icon: Wallet },
  payment: { label: 'Pago', tone: 'sky', tile: 'tile--pink', eventClass: 'cal-event--payment', icon: Eye },
  reminder: { label: 'Recordatorio', tone: 'amber', tile: 'tile--primary', eventClass: 'cal-event--reminder', icon: BellRing },
};

function fmt(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Calendar() {
  const notify = useToast();
  const isMobile = useMediaQuery('(max-width: 699px)');
  const today = new Date();
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedDay, setExpandedDay] = useState(null);
  const [selectedDay, setSelectedDay] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const forceNextRef = useRef(false);

  const monthParam = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;

  useEffect(() => {
    const controller = new AbortController();
    const force = forceNextRef.current;
    forceNextRef.current = false;
    getCached(
      '/dashboard/calendar/',
      { params: { month: monthParam }, signal: controller.signal },
      { ttl: 15000, force }
    )
      .then((res) => setData(res.data))
      .catch((err) => {
        if (isCanceled(err)) return;
        setData(null);
        notify(errorMessage(err), 'danger');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [monthParam, refreshKey, notify]);

  useAutoRefresh(() => {
    forceNextRef.current = true;
    setRefreshKey((k) => k + 1);
  }, 45000);

  const grid = useMemo(() => {
    const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const prevMonthDays = new Date(month.getFullYear(), month.getMonth(), 0).getDate();
    const cells = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      cells.push({ date: new Date(month.getFullYear(), month.getMonth() - 1, prevMonthDays - i), outside: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: new Date(month.getFullYear(), month.getMonth(), d), outside: false });
    }
    while (cells.length % 7 !== 0) {
      const last = cells[cells.length - 1];
      cells.push({ date: new Date(last.date.getFullYear(), last.date.getMonth(), last.date.getDate() + 1), outside: true });
    }
    return cells;
  }, [month]);

  const eventsByDate = useMemo(() => {
    const map = new Map();
    (data?.events || []).forEach((e) => {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date).push(e);
    });
    return map;
  }, [data]);

  const upcoming = useMemo(
    () => [...(data?.events || [])].sort((a, b) => a.date.localeCompare(b.date)).slice(0, MAX_UPCOMING),
    [data]
  );
  const totalEvents = data?.events?.length || 0;

  const rawMonthLabel = month.toLocaleDateString(MONTHYEAR, { month: 'long', year: 'numeric' });
  const monthLabel = rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1);
  const todayKey = ymd(today);

  // Vista móvil: rejilla mensual compacta + detalle del día seleccionado
  const monthFirstKey = ymd(new Date(month.getFullYear(), month.getMonth(), 1));
  const monthHasToday = grid.some((cell) => !cell.outside && ymd(cell.date) === todayKey);
  const fallbackDay = monthHasToday ? todayKey : monthFirstKey;
  const activeDay = selectedDay && grid.some((cell) => ymd(cell.date) === selectedDay)
    ? selectedDay
    : fallbackDay;
  const activeDate = new Date(`${activeDay}T00:00:00`);
  const activeEvents = eventsByDate.get(activeDay) || [];
  const rawActiveLabel = activeDate.toLocaleDateString(MONTHYEAR, {
    weekday: 'long', day: 'numeric', month: 'long',
  });
  const activeLabel = rawActiveLabel.charAt(0).toUpperCase() + rawActiveLabel.slice(1);

  const goToMonth = (next) => {
    const nextParam = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    if (nextParam === monthParam) return;
    setExpandedDay(null);
    setSelectedDay(null);
    setLoading(true);
    setMonth(next);
  };

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Calendario de pagos</h1>
          <p className="app-sub">Servicios, pagos pendientes y recordatorios</p>
        </div>
        <div className="app-actions month-nav">
          <button
            type="button"
            onClick={() => goToMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
            aria-label="Mes anterior"
            className="icon-btn"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span className="month-label" aria-live="polite">{monthLabel}</span>
          <button
            type="button"
            onClick={() => goToMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
            aria-label="Mes siguiente"
            className="icon-btn"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <Button variant="ghost" size="sm" onClick={() => goToMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>
            Hoy
          </Button>
        </div>
      </header>

      <section className="lb-panel calendar-shell" aria-label={`Calendario de ${monthLabel}`}>
        <div className="card-head">
          <h2 className="inline-title">
            <CalendarDays size={19} aria-hidden="true" /> Calendario mensual
          </h2>
          {data && data.service_month_cost > 0 && (
            <p className="today-note">
              Costo estimado en servicios: <span className="highlight">${fmt(data.service_month_cost)}</span>
            </p>
          )}
        </div>
        {loading ? (
          <PanelLoader text="Cargando calendario…" />
        ) : (
          <div className="calendar-scroll">
            <div className="calendar">
              <div className="calendar__days" aria-hidden="true">
                {DAY_NAMES.map((d) => (
                  <span key={d} className="calendar__dayname">{d}</span>
                ))}
              </div>
              {isMobile ? (
                <>
                  <div
                    className="calendar__grid calendar__grid--compact"
                    role="group"
                    aria-label={`Días de ${monthLabel}`}
                  >
                    {grid.map((cell, i) => {
                      const key = ymd(cell.date);
                      const dayEvents = eventsByDate.get(key) || [];
                      const isToday = key === todayKey;
                      const isSelected = key === activeDay;
                      const readable = cell.date.toLocaleDateString('es-VE', {
                        weekday: 'long', day: 'numeric', month: 'long',
                      });
                      return (
                        <button
                          type="button"
                          key={`${key}-${i}`}
                          className={[
                            'calendar__cell',
                            'calendar__cell--btn',
                            cell.outside ? 'calendar__cell--outside' : '',
                            isToday ? 'calendar__cell--today' : '',
                            isSelected ? 'calendar__cell--selected' : '',
                          ].filter(Boolean).join(' ')}
                          onClick={() => setSelectedDay(key)}
                          aria-pressed={isSelected}
                          aria-label={`${readable}: ${dayEvents.length} evento${dayEvents.length === 1 ? '' : 's'}`}
                        >
                          <span className={`calendar__num ${isToday ? 'calendar__num--today' : ''}`}>
                            {cell.date.getDate()}
                          </span>
                          <span className="calendar__dots" aria-hidden="true">
                            {dayEvents.slice(0, 3).map((e, idx) => (
                              <i
                                key={`${e.kind}-${e.id}-${idx}`}
                                className={`cal-dot cal-dot--${e.overdue ? 'overdue' : e.kind}`}
                              />
                            ))}
                            {dayEvents.length > 3 && <em>+{dayEvents.length - 3}</em>}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="calendar-day-panel">
                    <div className="calendar-day-head">
                      <p className="section-label">Eventos del {activeLabel}</p>
                      <span className="section-label">
                        {activeEvents.length} evento{activeEvents.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {activeEvents.length === 0 ? (
                      <p className="entity-card__note">Sin eventos este día.</p>
                    ) : (
                      <div className="list calendar-day-list">
                        {activeEvents.map((e) => {
                          const meta = kindMeta[e.kind] || kindMeta.reminder;
                          const Icon = meta.icon;
                          return (
                            <Link
                              key={`${e.kind}-${e.id}-${e.date}`}
                              to={e.kind === 'service' ? '/services' : e.kind === 'payment' ? '/payments' : '/reminders'}
                              className="list-row cal-day-row"
                              aria-label={`${meta.label}: ${e.label}${e.amount != null ? `, ${fmt(e.amount)} ${e.currency}` : ''}${e.overdue ? ', vencido' : ''}`}
                            >
                              <span className={`tile ${e.overdue ? 'tile--hot' : meta.tile}`} aria-hidden="true">
                                <Icon size={16} />
                              </span>
                              <div className="list-row__body">
                                <p className="list-row__title" title={e.label}>{e.label}</p>
                                <p className="list-row__meta">
                                  {e.amount != null && <span>{fmt(e.amount)} {e.currency}</span>}
                                  <span>{meta.label}</span>
                                </p>
                              </div>
                              <Badge tone={e.overdue ? 'rose' : meta.tone}>
                                {e.overdue ? 'Vencido' : meta.label}
                              </Badge>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="calendar__grid">
                  {grid.map((cell, i) => {
                    const key = ymd(cell.date);
                    const dayEvents = eventsByDate.get(key) || [];
                    const isToday = key === todayKey;
                    const isExpanded = expandedDay === key;
                    const visibleEvents = isExpanded ? dayEvents : dayEvents.slice(0, MAX_EVENTS_PER_DAY);
                    const hiddenCount = dayEvents.length - visibleEvents.length;
                    const classes = [
                      'calendar__cell',
                      cell.outside ? 'calendar__cell--outside' : '',
                      isToday ? 'calendar__cell--today' : '',
                    ].filter(Boolean).join(' ');
                    return (
                      <div key={key + i} className={classes}>
                        <span
                          className={`calendar__num ${isToday ? 'calendar__num--today' : ''}`}
                          aria-current={isToday ? 'date' : undefined}
                        >
                          {cell.date.getDate()}
                        </span>
                        <div className="calendar__events">
                          {visibleEvents.map((e) => {
                            const meta = kindMeta[e.kind] || kindMeta.reminder;
                            return (
                              <Link
                                key={`${e.kind}-${e.id}`}
                                to={e.kind === 'service' ? '/services' : e.kind === 'payment' ? '/payments' : '/reminders'}
                                title={`${meta.label}: ${e.label}${e.amount != null ? ` · ${fmt(e.amount)} ${e.currency}` : ''}`}
                                aria-label={`${meta.label}: ${e.label}${e.amount != null ? `, ${fmt(e.amount)} ${e.currency}` : ''}${e.overdue ? ', vencido' : ''}`}
                                className={`cal-event ${e.overdue ? 'cal-event--overdue' : meta.eventClass}`}
                              >
                                {e.label}
                              </Link>
                            );
                          })}
                          {hiddenCount > 0 && (
                            <button
                              type="button"
                              className="cal-more"
                              onClick={() => setExpandedDay(key)}
                              aria-label={`Ver ${hiddenCount} eventos más del ${cell.date.getDate()} de ${monthLabel}`}
                            >
                              +{hiddenCount} más
                            </button>
                          )}
                          {isExpanded && dayEvents.length > MAX_EVENTS_PER_DAY && (
                            <button
                              type="button"
                              className="cal-more"
                              onClick={() => setExpandedDay(null)}
                              aria-label={`Contraer eventos del ${cell.date.getDate()} de ${monthLabel}`}
                            >
                              Ver menos
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="lb-panel" aria-labelledby="upcoming-title">
        <div className="card-head">
          <h2 id="upcoming-title">Próximos eventos</h2>
          {data && (
            <span className="section-label">
              {totalEvents > MAX_UPCOMING
                ? `Primeros ${MAX_UPCOMING} de ${totalEvents} eventos`
                : `${totalEvents} eventos`}
            </span>
          )}
        </div>
        {loading ? (
          <PanelLoader text="Cargando eventos…" />
        ) : upcoming.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Sin eventos este mes" text="Añade servicios o recordatorios para verlos aquí." />
        ) : (
          <div className="list">
            {upcoming.map((e) => {
              const meta = kindMeta[e.kind] || kindMeta.reminder;
              const Icon = meta.icon;
              return (
                <div key={`${e.kind}-${e.id}`} className="list-row calendar-upcoming-row">
                  <span className={`tile ${e.overdue ? 'tile--hot' : meta.tile}`} aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <div className="list-row__body">
                    <p className="list-row__title" title={e.label}>{e.label}</p>
                    <p className="list-row__meta">
                      <Clock3 size={12} aria-hidden="true" />
                      <span className="list-row__meta__text">
                        {new Date(e.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                        {e.amount != null ? `\u00A0· ${fmt(e.amount)} ${e.currency}` : ''}
                      </span>
                    </p>
                  </div>
                  <Badge tone={e.overdue ? 'rose' : meta.tone}>{e.overdue ? 'Vencido' : meta.label}</Badge>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
