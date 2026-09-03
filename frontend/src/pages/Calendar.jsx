import { useEffect, useMemo, useState } from 'react';
import api from '../api/axios';
import { Badge, Button, EmptyState } from '../components/ui';
import { CalendarDays, ChevronLeft, ChevronRight, Wallet, Clock3, BellRing, Eye } from 'lucide-react';
import { Link } from 'react-router-dom';

const DAY_NAMES = ['do', 'lu', 'ma', 'mi', 'ju', 'vi', 'sá'];
const MONTHYEAR = 'es-VE';

const kindMeta = {
  service: { label: 'Servicio', tone: 'violet:bg-violet-500/20:text-violet-300 border-violet-400/25' },
  payment: { label: 'Pago', tone: 'sky:bg-sky-500/20:text-sky-300 border-sky-400/25' },
  reminder: { label: 'Recordatorio', tone: 'amber:bg-amber-400/20:text-amber-300 border-amber-300/25' },
};

function fmt(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function Calendar() {
  const today = new Date();
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const monthParam = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;

  useEffect(() => {
    setLoading(true);
    api
      .get('/dashboard/calendar/', { params: { month: monthParam } })
      .then((res) => setData(res.data))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [monthParam]);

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

  const upcoming = useMemo(() => {
    return [...(data?.events || [])].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 12);
  }, [data]);

  const monthLabel = month.toLocaleDateString(MONTHYEAR, { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Calendario de pagos</h1>
          <p className="text-sm text-mote mt-1">Servicios, pagos pendientes y recordatorios</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
            aria-label="Mes anterior"
            className="h-10 w-10 grid place-items-center rounded-xl border border-line text-mote hover:text-ink hover:bg-white/10 transition"
          >
            <ChevronLeft size={17} />
          </button>
          <span className="w-44 text-center font-display font-semibold capitalize text-ink">{monthLabel}</span>
          <button
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
            aria-label="Mes siguiente"
            className="h-10 w-10 grid place-items-center rounded-xl border border-line text-mote hover:text-ink hover:bg-white/10 transition"
          >
            <ChevronRight size={17} />
          </button>
          <Button variant="ghost" size="sm" className="ml-2" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>
            Hoy
          </Button>
        </div>
      </header>

      <div className="glass p-4 shadow-lift">
        <div className="grid grid-cols-7 mb-2">
          {DAY_NAMES.map((d) => (
            <p key={d} className="text-center text-xs font-semibold uppercase tracking-wider text-faint">{d}</p>
          ))}
        </div>
        {loading ? (
          <div className="p-14 text-center text-mote text-sm">Cargando calendario...</div>
        ) : (
          <div className="grid grid-cols-7 border border-line rounded-xl overflow-hidden">
            {grid.map((cell, i) => {
              const key = cell.date.toISOString().slice(0, 10);
              const dayEvents = eventsByDate.get(key) || [];
              const isToday = cell.date.toDateString() === today.toDateString();
              const isFirst = i % 7 === 0;
              return (
                <div
                  key={key + i}
                  className={`min-h-[92px] border-t border-l border-line p-1.5 sm:p-2 flex flex-col gap-1 ${
                    cell.outside ? 'bg-white/2 opacity-40' : 'bg-transparent'
                  } ${isFirst ? 'border-l-0' : ''} ${i < 7 ? 'border-t-0' : ''}`}
                >
                  <span
                    className={`h-6 w-6 grid place-items-center rounded-full text-xs font-semibold ${
                      isToday ? 'bg-violet-600 text-white' : 'text-mote'
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>
                  <div className="space-y-1">
                    {dayEvents.map((e) => {
                      const meta = kindMeta[e.kind];
                      return (
                        <Link
                          key={`${e.kind}-${e.id}`}
                          to={e.kind === 'service' ? '/services' : e.kind === 'payment' ? '/payments' : '/reminders'}
                          title={`${meta.label}: ${e.label}${e.amount != null ? ` · ${fmt(e.amount)} ${e.currency}` : ''}`}
                          className={`block rounded-md border px-1.5 py-1 text-[11px] font-medium truncate transition hover:brightness-125 ${meta.tone.split(':')[1]}`}
                        >
                          {e.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {data && data.service_month_cost > 0 && (
        <p className="text-sm text-mote">
          Costo estimado del mes en servicios: <span className="numeric font-semibold text-violet-300">${fmt(data.service_month_cost)}</span>
        </p>
      )}

      <section className="glass p-6 shadow-lift">
        <h2 className="font-display text-lg font-semibold tracking-tight mb-4">Próximos eventos</h2>
        {upcoming.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Sin eventos este mes" text="Añade servicios o recordatorios para verlos aquí." />
        ) : (
          <div className="divide-y divide-line">
            {upcoming.map((e) => {
              const meta = kindMeta[e.kind];
              const overdue = e.overdue;
              return (
                <div key={`${e.kind}-${e.id}`} className="flex items-center gap-3 py-3">
                  <span className={`h-9 w-9 shrink-0 grid place-items-center rounded-lg border ${
                    e.kind === 'service' ? 'border-violet-400/25 bg-violet-500/20 text-violet-300'
                    : e.kind === 'payment' ? 'border-sky-400/25 bg-sky-500/20 text-sky-300'
                    : overdue ? 'border-rose-400/25 bg-rose-500/20 text-rose-300' : 'border-amber-300/25 bg-amber-400/20 text-amber-300'
                  }`}>
                    {e.kind === 'service' ? <Wallet size={15} /> : e.kind === 'payment' ? <Eye size={15} /> : <BellRing size={15} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink truncate">{e.label}</p>
                    <p className="text-xs text-faint inline-flex items-center gap-1">
                      <Clock3 size={11} /> {new Date(e.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                      {e.amount != null && <> · {fmt(e.amount)} {e.currency}</>}
                    </p>
                  </div>
                  <Badge tone={overdue ? 'rose' : e.kind === 'service' ? 'violet' : e.kind === 'payment' ? 'sky' : 'amber'}>
                    {overdue ? 'vencido' : meta.label}
                  </Badge>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
