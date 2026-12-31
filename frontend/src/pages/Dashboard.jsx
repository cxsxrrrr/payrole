import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { errorMessage, getCached } from '../api/axios';
import { AreaFlowChart } from '../components/charts';
import { Badge, Button, EmptyState, PageLoader } from '../components/ui';
import { useToast } from '../components/toast-context';
import useReducedMotion from '../hooks/useReducedMotion';
import {
  ArrowUpRight, ArrowDownRight, Landmark, BellRing, Clock3, Wallet2, RefreshCw,
} from 'lucide-react';

function fmtRate(value) {
  const num = Number(value);
  if (num >= 1000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (num >= 1) return num.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

export default function Dashboard() {
  const notify = useToast();
  const reducedMotion = useReducedMotion();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [paidId, setPaidId] = useState(null);
  const [payingId, setPayingId] = useState(null);

  const load = useCallback(
    (force = false) =>
      getCached('/dashboard/summary/', {}, { ttl: 15000, force })
        .then((res) => setSummary(res.data))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load().catch((err) => notify(errorMessage(err), 'danger'));
  }, [load, notify]);

  const flowData = useMemo(() => summary?.monthly_flow || [], [summary]);

  const totals = useMemo(() => {
    if (!summary) return [];
    return [
      {
        label: 'Balance total',
        value: summary.total_balance,
        sub: summary.accounts_count ? `${summary.accounts_count} cuentas` : 'Sin cuentas',
        icon: Wallet2,
        tone: 'primary',
      },
      {
        label: 'Ingresos',
        value: summary.total_income,
        sub: 'acumulado',
        icon: ArrowUpRight,
        tone: 'mint',
      },
      {
        label: 'Gastos',
        value: summary.total_expense,
        sub: 'acumulado',
        icon: ArrowDownRight,
        tone: 'hot',
      },
      {
        label: 'Flujo neto',
        value: summary.net_flow,
        sub: summary.net_flow >= 0 ? 'positivo' : 'negativo',
        icon: Landmark,
        tone: 'violet',
      },
    ];
  }, [summary]);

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
      await load();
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

  const balances = Object.entries(summary?.balances_by_currency || {});
  const maxBalance = Math.max(1e-9, ...balances.map(([, info]) => Math.abs(Number(info.balance) || 0)));
  const upcoming = summary?.upcoming || [];
  const rawDate = new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);

  return (
    <div className="page animate-fade-up">
      <header className="page-head">
        <div>
          <h1>Resumen de finanzas</h1>
          <p className="page-sub">{dateLabel}</p>
        </div>
        <div className="page-actions">
          <Button
            variant="ghost"
            loading={loading}
            onClick={() => {
              setLoading(true);
              load(true).catch((err) => notify(errorMessage(err), 'danger'));
            }}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Actualizar
          </Button>
        </div>
      </header>

      {totals.length > 0 && (
        <section className="stat-grid" aria-label="Totales en dólares">
          {totals.map((t, i) => {
            const Icon = t.icon;
            return (
              <article
                key={t.label}
                className={`stat-card stat-card--${t.tone} animate-fade-up`}
                style={{ '--i': i }}
              >
                <div className="stat-card__top">
                  <span className="stat-card__label">{t.label}</span>
                  <span className="stat-card__icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                </div>
                <p className="stat-card__value">
                  {Number(t.value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="stat-card__sub">USD · {t.sub}</p>
              </article>
            );
          })}
        </section>
      )}

      <section className="dash-grid dash-grid--chart">
        <div className="nb-card">
          <div className="card-head">
            <div>
              <h2>Flujo de dinero</h2>
              <p className="page-sub" style={{ marginTop: '0.15rem', fontSize: '0.78rem' }}>Últimos 6 meses</p>
            </div>
            <div className="chart-legend" aria-hidden="true">
              <span className="chart-legend__item">
                <i className="chart-legend__swatch chart-legend__swatch--in" /> Ingresos
              </span>
              <span className="chart-legend__item">
                <i className="chart-legend__swatch chart-legend__swatch--out" /> Gastos
              </span>
            </div>
          </div>
          <AreaFlowChart
            data={flowData}
            height={300}
            reducedMotion={reducedMotion}
            ariaLabel="Gráfico de áreas del flujo de dinero de los últimos 6 meses: ingresos en verde menta y gastos en rojo."
          />
        </div>

        <div className="nb-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-head">
            <h2>Próximos vencimientos</h2>
            <Badge tone={upcoming.length ? 'amber' : 'emerald'}>{upcoming.length} próximos</Badge>
          </div>

          <div className="list grow">
            {upcoming.map((u, i) => {
              const key = `${u.kind[0]}${u.id}`;
              const flash = paidId === key;
              const busy = payingId === key;
              const isService = u.kind === 'service';
              const isOverdue = u.status === 'overdue';
              const tone = isService ? 'tile--violet' : isOverdue ? 'tile--hot' : 'tile--pink';
              const Icon = isService ? Wallet2 : isOverdue ? BellRing : Clock3;
              return (
                <div
                  key={key}
                  className={`list-row animate-fade-up ${flash ? 'pay-flash' : ''}`}
                  style={{ '--i': i }}
                >
                  <span className={`tile ${tone}`} aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <div className="list-row__body">
                    <p className="list-row__title" title={u.label}>{u.label}</p>
                    <p className="list-row__meta">
                      <span>
                        {new Date(u.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                      </span>
                      {u.amount != null && (
                        <span>· {fmtRate(u.amount)} {u.currency}</span>
                      )}
                    </p>
                  </div>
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
            })}
            {upcoming.length === 0 && (
              <EmptyState
                icon={BellRing}
                title="Todo al día"
                text="No hay vencimientos próximos. Añade servicios para verlos aquí."
              />
            )}
          </div>
        </div>
      </section>

      <section className="dash-grid dash-grid--bottom">
        <div className="nb-card">
          <div className="card-head">
            <h2>Balances por moneda</h2>
          </div>
          {balances.length > 0 ? (
            <div className="balance-list">
              {balances.map(([currency, info]) => {
                const pct = Math.round(100 * (Math.abs(Number(info.balance) || 0) / maxBalance));
                return (
                  <div key={currency} className="balance-item">
                    <div className="balance-row">
                      <span>
                        <span className="balance-currency">{currency}</span>
                        <span className="balance-count">
                          {info.count} cuenta{info.count > 1 ? 's' : ''}
                        </span>
                      </span>
                      <span className="numeric balance-amount">{fmtRate(info.balance)}</span>
                    </div>
                    {(info.pending_in > 0 || info.pending_out > 0) && (
                      <div className="pending-row">
                        {info.pending_in > 0 && (
                          <Badge tone="amber">+{fmtRate(info.pending_in)} pendiente</Badge>
                        )}
                        {info.pending_out > 0 && (
                          <Badge tone="rose">−{fmtRate(info.pending_out)} pendiente</Badge>
                        )}
                      </div>
                    )}
                    <div
                      className="progress"
                      role="progressbar"
                      aria-label={`Peso relativo del balance en ${currency}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, pct)}
                    >
                      <div className="progress__bar" style={{ width: `${Math.max(6, Math.min(100, pct))}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Landmark} title="Sin cuentas" text="Crea una cuenta para ver tus balances por moneda." />
          )}
        </div>

        <div className="nb-card">
          <div className="card-head">
            <h2>Movimientos recientes</h2>
            <span className="section-label">Últimos 6</span>
          </div>
          {(summary?.recent_transactions || []).length > 0 ? (
            <div>
              {summary.recent_transactions.map((t, i) => (
                <div key={t.id} className="recent-row animate-fade-up" style={{ '--i': i }}>
                  <span
                    className={`tile ${t.type === 'income' ? 'tile--mint' : 'tile--hot'}`}
                    aria-hidden="true"
                  >
                    {t.type === 'income' ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />}
                  </span>
                  <div className="list-row__body">
                    <p className="list-row__title" title={t.description}>{t.description}</p>
                    <p className="list-row__meta">
                      {new Date(t.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>
                  <span className={`amount-pill ${t.type === 'income' ? 'amount-pill--in' : 'amount-pill--out'}`}>
                    {t.type === 'income' ? '+' : '−'} {fmtRate(t.amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={Wallet2} title="Sin movimientos" text="Registra tu primera transacción." />
          )}
        </div>
      </section>
    </div>
  );
}
