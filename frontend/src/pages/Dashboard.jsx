import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage, getCached } from '../api/axios';
import { AreaFlowChart, CategoryDonutChart } from '../components/charts';
import AnimatedNumber from '../components/AnimatedNumber';
import { Badge, Button, EmptyState, PageLoader, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import useReducedMotion from '../hooks/useReducedMotion';
import useMediaQuery from '../hooks/useMediaQuery';
import {
  ArrowUpRight, ArrowDownRight, Landmark, BellRing, Clock3, Wallet2, RefreshCw, ArrowRight,
  Plus, Repeat, CalendarDays, Bell, HandCoins, PiggyBank, CalendarClock,
} from 'lucide-react';

function fmtRate(value) {
  const num = Number(value);
  if (num >= 1000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (num >= 1) return num.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

function fmtUsd(value, signed = false) {
  const num = Number(value) || 0;
  const sign = num < 0 ? '−' : signed && num > 0 ? '+' : '';
  const body = Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}$ ${body}`;
}

function fmtShortDate(iso) {
  return new Date(iso).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' });
}

export default function Dashboard() {
  const notify = useToast();
  const reducedMotion = useReducedMotion();
  const isMobile = useMediaQuery('(max-width: 699px)');
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [paidId, setPaidId] = useState(null);
  const [payingId, setPayingId] = useState(null);
  const [alertOpen, setAlertOpen] = useState(true);
  const [heroMode, setHeroMode] = useState('total');
  const [slide, setSlide] = useState(0);
  const [catMonth, setCatMonth] = useState('all');

  const load = useCallback(
    (force = false) =>
      getCached('/dashboard/summary/', {}, { ttl: 15000, force })
        .then((res) => {
          setSummary(res.data);
          setLastUpdated(new Date());
        })
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load().catch((err) => notify(errorMessage(err), 'danger'));
  }, [load, notify]);

  // Saldos y vencimientos se revalidan solos (cada 30 s, al volver a la pestaña o al enfocar)
  useAutoRefresh(() => {
    load(true).catch(() => {});
  }, 30000);

  const flowData = useMemo(() => summary?.monthly_flow || [], [summary]);
  const categoryExpenses = useMemo(() => summary?.expenses_by_category || [], [summary]);
  const categoryMonths = useMemo(() => summary?.expenses_category_months || [], [summary]);

  const markPaid = async (upcoming) => {
    const key = `${upcoming.kind[0]}${upcoming.id}`;
    setPayingId(key);
    try {
      if (upcoming.kind === 'service') {
        await api.post(`/services/services/${upcoming.id}/pay/`);
      } else if (upcoming.kind === 'payment') {
        await api.post(`/payments/payments/${upcoming.id}/process/`);
      } else if (upcoming.kind === 'reminder') {
        await api.post(`/reminders/reminders/${upcoming.id}/dismiss/`);
      }
      setPaidId(key);
      await load(true);
      notify(
        upcoming.kind === 'reminder' ? 'Recordatorio marcado como visto' : 'Pago registrado',
        'success'
      );
      setTimeout(() => setPaidId((current) => (current === key ? null : current)), 1400);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setPayingId(null);
    }
  };

  if (loading && !summary) {
    return <PageLoader text="Cargando tu resumen…" />;
  }

  const activeCatMonth = catMonth !== 'all' && categoryMonths.some((m) => m.month === catMonth)
    ? catMonth
    : 'all';
  const selectedCatMonth = activeCatMonth === 'all'
    ? null
    : categoryMonths.find((m) => m.month === activeCatMonth);
  const categoryChartData = selectedCatMonth ? selectedCatMonth.categories : categoryExpenses;
  const categoryPeriodLabel = selectedCatMonth ? selectedCatMonth.label : 'Todos';
  const categoryPanel = (
    <div className="lb-panel app-dash-category">
      {categoryMonths.length > 1 && (
        <div className="app-dash-category__filter">
          <Segmented
            ariaLabel="Periodo de egresos por categoría"
            value={activeCatMonth}
            onChange={setCatMonth}
            options={[
              { value: 'all', label: 'Todos' },
              ...categoryMonths.map((m) => ({ value: m.month, label: m.label })),
            ]}
          />
        </div>
      )}
      <CategoryDonutChart
        data={categoryChartData}
        periodLabel={categoryPeriodLabel}
        ariaLabel="Egresos por categoría"
      />
    </div>
  );

  const balances = Object.entries(summary?.balances_by_currency || {});
  const maxBalance = Math.max(1e-9, ...balances.map(([, info]) => Math.abs(Number(info.balance) || 0)));
  const upcoming = summary?.upcoming || [];
  const recent = summary?.recent_transactions || [];
  const totalBalance = Number(summary?.total_balance) || 0;
  const savingsTotal = Number(summary?.savings_total) || 0;
  const totalIncome = Number(summary?.total_income) || 0;
  const totalExpense = Number(summary?.total_expense) || 0;
  const netFlow = Number(summary?.net_flow) || 0;
  const accountsCount = summary?.accounts_count || 0;
  const remindersCount = summary?.pending_reminders ?? upcoming.filter((u) => u.kind === 'reminder').length;
  const expensePct = totalIncome > 0 ? Math.round((totalExpense / totalIncome) * 100) : 0;
  const meterPct = Math.max(0, Math.min(100, expensePct));
  const next = upcoming[0];
  const updatedLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
    : null;
  const rawDate = new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);
  const statusText = loading
    ? 'Actualizando…'
    : updatedLabel
      ? `Actualizado ${updatedLabel} · se actualiza solo`
      : 'Se actualiza automáticamente';

  const refresh = () => {
    setLoading(true);
    load(true).catch((err) => notify(errorMessage(err), 'danger'));
  };

  const heroNumber = heroMode === 'total' ? totalBalance : netFlow;
  const heroFormat = heroMode === 'total' ? fmtUsd : (v) => fmtUsd(v, true);
  const heroSub = heroMode === 'total'
    ? `${accountsCount} cuenta${accountsCount === 1 ? '' : 's'} · convertido a USD con tasas de hoy${savingsTotal > 0 ? ` · ${fmtUsd(savingsTotal)} en ahorros bloqueados` : ''}`
    : `${netFlow >= 0 ? 'Positivo' : 'Negativo'} · ingresos − egresos históricos`;

  const upcomingRows = (limit) =>
    upcoming.slice(0, limit).map((u, i) => {
      const key = `${u.kind[0]}${u.id}`;
      const flash = paidId === key;
      const busy = payingId === key;
      const isService = u.kind === 'service';
      const isOverdue = u.status === 'overdue';
      const Icon = isService ? Wallet2 : isOverdue ? BellRing : Clock3;
      const tone = isService ? 'tile--violet' : isOverdue ? 'tile--hot' : 'tile--primary';
      return (
        <div
          key={key}
          className={`lb-row app-upcoming-row animate-fade-up ${flash ? 'pay-flash' : ''}`}
          style={{ '--i': i }}
        >
          <span className="app-upcoming-info">
            <span className={`tile ${tone} app-upcoming-icon`} aria-hidden="true">
              <Icon size={16} />
            </span>
            <span className="app-upcoming-text">
              <b title={u.label}>{u.label}</b>
              <small className="lb-label">
                {new Date(u.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                {u.amount != null ? ` · ${fmtRate(u.amount)} ${u.currency}` : ''}
              </small>
            </span>
          </span>
          <Button
            variant={isOverdue ? 'danger' : isService ? 'emerald' : 'ghost'}
            size="sm"
            loading={busy}
            disabled={busy || flash}
            onClick={() => markPaid(u)}
            className="shrink-0"
            aria-label={`${isOverdue ? 'Marcar como visto' : 'Pagar'}: ${u.label}`}
          >
            {flash ? 'Listo' : isOverdue ? 'Visto' : 'Pagar'}
          </Button>
        </div>
      );
    });

  const balancesBlock = balances.length > 0 ? (
    <div className="app-balance-list">
      {balances.map(([currency, info]) => {
        const pct = Math.round(100 * (Math.abs(Number(info.balance) || 0) / maxBalance));
        return (
          <div key={currency} className="app-balance-item">
            <div className="app-balance-row">
              <span>
                <span className="app-balance-currency">{currency}</span>
                <span className="app-balance-count">
                  {info.count} cuenta{info.count > 1 ? 's' : ''}
                </span>
              </span>
              <span className="numeric app-balance-amount" data-private>
                <AnimatedNumber value={info.balance} format={fmtRate} />
              </span>
            </div>
            {(info.pending_in > 0 || info.pending_out > 0 || Number(info.savings) > 0) && (
              <div className="pending-row">
                {Number(info.savings) > 0 && (
                  <Badge tone="emerald">Ahorros: {fmtRate(info.savings)}</Badge>
                )}
                {info.pending_in > 0 && <Badge tone="amber">+{fmtRate(info.pending_in)} pendiente</Badge>}
                {info.pending_out > 0 && <Badge tone="rose">−{fmtRate(info.pending_out)} pendiente</Badge>}
              </div>
            )}
            <div
              className="lb-meter"
              role="progressbar"
              aria-label={`Peso relativo del balance en ${currency}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, pct)}
            >
              <i style={{ width: `${Math.max(6, Math.min(100, pct))}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  ) : (
    <EmptyState icon={Landmark} title="Sin cuentas" text="Crea una cuenta para ver tus balances por moneda." />
  );

  if (isMobile) {
    return (
      <div className="app-dash-mobile animate-fade-up">
        <h1 className="sr-only">Dashboard · resumen de finanzas</h1>

        <div
          className="lb-pager"
          tabIndex={0}
          aria-label="Resumen de saldos, desliza para ver más"
          onScroll={(e) => {
            const el = e.currentTarget;
            const idx = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
            setSlide(Math.max(0, Math.min(1, idx)));
          }}
        >
          <div>
            <p className="lb-label">Balance total</p>
            <span className="lb-amount" data-private><AnimatedNumber value={totalBalance} format={fmtUsd} /></span>
            <small className="app-slide-note">
              {dateLabel} · {accountsCount} cuenta{accountsCount === 1 ? '' : 's'}
              {savingsTotal > 0 ? ` · ${fmtUsd(savingsTotal)} ahorros` : ''}
            </small>
          </div>
          <div>
            <p className="lb-label">Flujo neto</p>
            <span className={`lb-amount ${netFlow >= 0 ? 'lb-pos' : 'lb-neg'}`} data-private>
              <AnimatedNumber value={netFlow} format={(v) => fmtUsd(v, true)} />
            </span>
            <small className="app-slide-note">
              Ingresos {fmtUsd(totalIncome)} · Egresos {fmtUsd(totalExpense)}
            </small>
          </div>
        </div>
        <div className="lb-dots" aria-hidden="true">
          <i className={slide === 0 ? 'is-on' : ''} />
          <i className={slide === 1 ? 'is-on' : ''} />
        </div>

        <div className="lb-actions">
          <Link to="/transactions?nuevo=gasto" className="lb-action">
            <span className="lb-action__tile"><ArrowDownRight size={26} strokeWidth={2.4} aria-hidden="true" /></span>
            Egreso
          </Link>
          <Link to="/transactions?nuevo=ingreso" className="lb-action">
            <span className="lb-action__tile"><ArrowUpRight size={26} strokeWidth={2.4} aria-hidden="true" /></span>
            Ingreso
          </Link>
          <Link to="/exchanges" className="lb-action">
            <span className="lb-action__tile"><Repeat size={26} strokeWidth={2.4} aria-hidden="true" /></span>
            Cambiar
          </Link>
        </div>

        {next && (
          <div style={{ marginTop: 34 }}>
            <Link to="/calendar" className="lb-banner">
              <span>
                <b>
                  {next.label} {next.status === 'overdue' ? 'está vencido' : `vence el ${new Date(next.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'long' })}`}
                </b>
                <small>
                  {next.kind === 'reminder'
                    ? 'Toca para ver el calendario'
                    : `Programa el pago${next.amount != null ? ` de ${fmtRate(next.amount)} ${next.currency}` : ''}`}
                </small>
              </span>
              <svg width="46" height="46" viewBox="0 0 48 48" className="app-banner-art" aria-hidden="true">
                <circle cx="24" cy="24" r="21" fill="#fff" stroke="var(--lb-night)" strokeWidth="3" />
                <circle cx="24" cy="24" r="12" fill="var(--lb-pink)" />
                <circle cx="24" cy="24" r="4" fill="var(--lb-lemon)" />
              </svg>
            </Link>
          </div>
        )}

        <h2>Para ti</h2>
        <div className="lb-rail">
          <Link to="/services" className="lb-tile">
            <Wallet2 size={26} aria-hidden="true" />
            <b>Servicios</b>
            <small>Luz, agua e internet.</small>
          </Link>
          <Link to="/recurring?nuevo=1" className="lb-tile">
            <CalendarClock size={26} aria-hidden="true" />
            <b>Ingreso recurrente</b>
            <small>Nómina y pagos fijos.</small>
          </Link>
          <Link to="/reminders" className="lb-tile">
            <Bell size={26} aria-hidden="true" />
            <b>Recordatorios</b>
            <small>Lo que vence pronto.</small>
            {remindersCount > 0 && <span className="lb-badge">{remindersCount}</span>}
          </Link>
          <Link to="/savings" className="lb-tile">
            <PiggyBank size={26} aria-hidden="true" />
            <b>Ahorros</b>
            <small>Metas y simulador.</small>
          </Link>
          <Link to="/exchanges" className="lb-tile">
            <Repeat size={26} aria-hidden="true" />
            <b>Cambios</b>
            <small>Convierte entre monedas.</small>
          </Link>
          <Link to="/splits" className="lb-tile">
            <HandCoins size={26} aria-hidden="true" />
            <b>Compartidos</b>
            <small>Gastos con amigos.</small>
          </Link>
        </div>

        <h2>Flujo de dinero</h2>
        <div className="lb-panel app-dash-chart">
          <div className="lb-sec" style={{ marginBottom: 0 }}>
            <span className="lb-label">Últimos 6 meses</span>
            <div className="chart-legend" aria-hidden="true">
              <span className="chart-legend__item">
                <i className="chart-legend__swatch chart-legend__swatch--in" /> Ingresos
              </span>
              <span className="chart-legend__item">
                <i className="chart-legend__swatch chart-legend__swatch--out" /> Egresos
              </span>
            </div>
          </div>
          <div className="chart-fill">
            <AreaFlowChart
              fill
              data={flowData}
              height={220}
              reducedMotion={reducedMotion}
              ariaLabel="Gráfico de áreas del flujo de dinero de los últimos 6 meses: ingresos en verde menta y egresos en rojo."
            />
          </div>
        </div>

        <h2>Egresos por categoría</h2>
        {categoryPanel}

        <div className="lb-sec" style={{ margin: '28px 0 12px' }}>
          <h2 style={{ margin: 0 }}>Actividad reciente</h2>
          <Link to="/transactions" className="lb-link">Ver todo</Link>
        </div>
        <div className="lb-panel">
          {recent.length > 0 ? (
            recent.map((t) => (
              <div key={t.id} className="lb-row app-recent-row">
                <span>
                  <b>{t.description}</b>
                  <small className="lb-label">
                    {fmtShortDate(t.date)} · {t.type === 'income' ? 'Ingreso' : 'Egreso'}
                  </small>
                </span>
                <b className={`numeric ${t.type === 'income' ? 'lb-pos' : 'lb-neg'}`} data-private>
                  {t.type === 'income' ? '+' : '−'} {fmtRate(t.amount)} {t.currency}
                </b>
              </div>
            ))
          ) : (
            <EmptyState icon={Wallet2} title="Sin movimientos" text="Registra tu primera transacción." />
          )}
        </div>

        <h2>Próximos vencimientos</h2>
        <div className="lb-panel app-upcoming-list">
          {upcoming.length > 0 ? (
            <>
              {upcomingRows(5)}
              {upcoming.length > 5 && (
                <Link to="/calendar" className="lb-btn lb-btn--sm app-upcoming-more">
                  <span className="lb-btn__label">Ver todos los vencimientos <ArrowRight size={14} aria-hidden="true" /></span>
                </Link>
              )}
            </>
          ) : (
            <EmptyState icon={BellRing} title="Todo al día" text="No hay vencimientos próximos. Añade servicios para verlos aquí." />
          )}
        </div>

        <h2>Balances por moneda</h2>
        <div className="lb-panel">{balancesBlock}</div>

        <p className="lb-label app-dash-updated">
          <span className="app-live">
            <span className={`app-live__dot ${loading ? 'app-live__dot--busy' : ''}`} aria-hidden="true" />
            {statusText}
          </span>
          <br />
          <button type="button" className="lb-link" onClick={refresh} disabled={loading}>Actualizar</button>
        </p>
      </div>
    );
  }

  return (
    <div className="app-page animate-fade-up">
      <div className="app-dash-status">
        <p className="app-live" title="Los datos se refrescan cada 30 s y al volver a la pestaña">
          <span className={`app-live__dot ${loading ? 'app-live__dot--busy' : ''}`} aria-hidden="true" />
          {statusText}
        </p>
        <button type="button" className="lb-btn lb-btn--sm" onClick={refresh} disabled={loading} aria-busy={loading || undefined}>
          <span className="lb-btn__label">
            {loading && <span className="lb-spinner app-btn__spinner" aria-hidden="true" />}
            <RefreshCw size={15} aria-hidden="true" /> Actualizar
          </span>
        </button>
      </div>

      {alertOpen && next && (
        <div className="lb-alert app-dash-alert" role="status">
          <span>
            <b>{next.label}</b>{' '}
            {next.status === 'overdue'
              ? 'está vencido.'
              : `vence el ${new Date(next.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'long' })}.`}
            {next.amount != null ? ` · ${fmtRate(next.amount)} ${next.currency}` : ''}
          </span>
          <div className="lb-alert__actions">
            <button
              type="button"
              onClick={() => markPaid(next)}
              disabled={payingId === `${next.kind[0]}${next.id}`}
            >
              {paidId === `${next.kind[0]}${next.id}`
                ? 'Listo'
                : next.kind === 'reminder'
                  ? 'Marcar visto'
                  : 'Pagar'}
            </button>
            <button
              type="button"
              className="lb-alert__x"
              onClick={() => setAlertOpen(false)}
              aria-label="Cerrar aviso"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className="lb-grid app-dash-grid">
        <section className="lb-panel lb-hero lb-col-8" aria-labelledby="dash-hero-title">
          <div className="lb-hero__top">
            <div>
              <p className="lb-label" id="dash-hero-title">{dateLabel}</p>
              <span className="lb-stat" data-private>
                <AnimatedNumber value={heroNumber} format={heroFormat} />
              </span>
              <p className="lb-label app-hero-sub">{heroSub}</p>
            </div>
            <Segmented
              ariaLabel="Indicador principal a mostrar"
              value={heroMode}
              onChange={(v) => setHeroMode(v === 'net' ? 'net' : 'total')}
              options={[
                { value: 'total', label: 'Total' },
                { value: 'net', label: 'Neto' },
              ]}
            />
          </div>

          <div className="lb-acts">
            <Link to="/transactions?nuevo=gasto" className="lb-act" style={{ '--c': 'var(--lb-lemon)' }}>
              <Plus size={22} aria-hidden="true" />
              Registrar egreso
            </Link>
            <Link to="/transactions?nuevo=ingreso" className="lb-act" style={{ '--c': 'var(--lb-cobalt)' }}>
              <ArrowUpRight size={22} aria-hidden="true" />
              Registrar ingreso
            </Link>
            <Link to="/exchanges" className="lb-act" style={{ '--c': 'var(--lb-mint)' }}>
              <Repeat size={22} aria-hidden="true" />
              Cambiar
            </Link>
          </div>
        </section>

        <section className="lb-panel lb-col-4" aria-labelledby="dash-month-title">
          <p className="lb-label" id="dash-month-title">Balance histórico</p>
          <span className={`lb-stat ${netFlow >= 0 ? 'lb-pos' : 'lb-neg'}`} data-private>
            <AnimatedNumber value={netFlow} format={(v) => fmtUsd(v, true)} />
          </span>
          <div
            className="lb-meter"
            role="img"
            aria-label={`Gastado el ${Math.min(100, expensePct)} % de los ingresos`}
          >
            <i style={{ width: `${Math.max(6, meterPct)}%` }} />
          </div>
          <p className="lb-label">
            {totalIncome > 0
              ? `Gastaste el ${expensePct} % de lo que ingresaste`
              : 'Aún no hay ingresos registrados'}
          </p>
          <div className="lb-row">
            <span>Ingresos</span>
            <b className="lb-pos" data-private>
              <AnimatedNumber value={totalIncome} format={(v) => `+${fmtUsd(v)}`} />
            </b>
          </div>
          <div className="lb-row">
            <span>Egresos</span>
            <b className="lb-neg" data-private>
              <AnimatedNumber value={totalExpense} format={(v) => `−${fmtUsd(v)}`} />
            </b>
          </div>
        </section>

        <div className="lb-col-12 lb-quicks">
          <Link to="/services" className="lb-quick">
            <Wallet2 size={22} aria-hidden="true" />
            <span className="lb-quick__title">Servicios</span>
            <span className="lb-label">Luz, agua, internet</span>
          </Link>
          <Link to="/recurring" className="lb-quick">
            <CalendarClock size={22} aria-hidden="true" />
            <span className="lb-quick__title">Recurrentes</span>
            <span className="lb-label">Nómina e ingresos fijos</span>
          </Link>
          <Link to="/calendar" className="lb-quick">
            <CalendarDays size={22} aria-hidden="true" />
            <span className="lb-quick__title">Calendario</span>
            <span className="lb-label">Fechas de pago</span>
          </Link>
          <Link to="/accounts" className="lb-quick">
            <Landmark size={22} aria-hidden="true" />
            <span className="lb-quick__title">Cuentas</span>
            <span className="lb-label">Saldos por cuenta</span>
          </Link>
          <Link to="/reminders" className="lb-quick">
            <Bell size={22} aria-hidden="true" />
            <span className="lb-quick__title">Recordatorios</span>
            <span className="lb-label">
              {remindersCount > 0 ? `${remindersCount} pendiente${remindersCount === 1 ? '' : 's'}` : 'Todo al día'}
            </span>
          </Link>
        </div>

        <section className="lb-col-8" aria-labelledby="dash-flow-title">
          <div className="lb-sec">
            <h2 id="dash-flow-title">Flujo de dinero</h2>
            <div className="chart-legend" aria-hidden="true">
              <span className="chart-legend__item">
                <i className="chart-legend__swatch chart-legend__swatch--in" /> Ingresos
              </span>
              <span className="chart-legend__item">
                <i className="chart-legend__swatch chart-legend__swatch--out" /> Egresos
              </span>
            </div>
          </div>
          <div className="lb-panel app-dash-chart">
            <div className="chart-fill">
              <AreaFlowChart
                fill
                data={flowData}
                height={300}
                reducedMotion={reducedMotion}
                ariaLabel="Gráfico de áreas del flujo de dinero de los últimos 6 meses: ingresos en verde menta y egresos en rojo."
              />
            </div>
          </div>
        </section>

        <section className="lb-col-4" aria-labelledby="dash-category-title">
          <div className="lb-sec">
            <h2 id="dash-category-title">Egresos por categoría</h2>
            <Badge tone="amber">{activeCatMonth === 'all' ? 'Todos los meses' : categoryPeriodLabel}</Badge>
          </div>
          {categoryPanel}
        </section>

        <section className="lb-col-8" aria-labelledby="dash-recent-title">
          <div className="lb-sec">
            <h2 id="dash-recent-title">Movimientos recientes</h2>
            <Link to="/transactions" className="lb-link">Ver todo</Link>
          </div>
          <div className="lb-panel app-dash-recent">
            {recent.length > 0 ? (
              <div className="lb-scroll">
                <table className="lb-table">
                  <thead>
                    <tr>
                      <th>Concepto</th>
                      <th>Fecha</th>
                      <th className="num">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((t) => (
                      <tr key={t.id}>
                        <td><b>{t.description}</b></td>
                        <td>{fmtShortDate(t.date)}</td>
                        <td className={`num ${t.type === 'income' ? 'lb-pos' : 'lb-neg'}`} data-private>
                          {t.type === 'income' ? '+' : '−'} {fmtRate(t.amount)} {t.currency}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={Wallet2} title="Sin movimientos" text="Registra tu primera transacción." />
            )}
          </div>
        </section>

        <section className="lb-col-4" aria-labelledby="dash-upcoming-title">
          <div className="lb-sec">
            <h2 id="dash-upcoming-title">Próximos vencimientos</h2>
            <Badge tone={upcoming.length ? 'amber' : 'emerald'}>{upcoming.length} próximos</Badge>
          </div>
          <div className="lb-panel app-upcoming-list">
            {upcoming.length > 0 ? (
              <>
                {upcomingRows(4)}
                {upcoming.length > 4 && (
                  <Link to="/calendar" className="lb-btn lb-btn--sm app-upcoming-more">
                    <span className="lb-btn__label">
                      Ver todos los vencimientos <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                )}
              </>
            ) : (
              <EmptyState
                icon={BellRing}
                title="Todo al día"
                text="No hay vencimientos próximos. Añade servicios para verlos aquí."
              />
            )}
          </div>
        </section>

        <section className="lb-col-12 app-dash-balances" aria-labelledby="dash-balances-title">
          <div className="lb-sec">
            <h2 id="dash-balances-title">Balances por moneda</h2>
          </div>
          <div className="lb-panel">{balancesBlock}</div>
        </section>
      </div>
    </div>
  );
}
