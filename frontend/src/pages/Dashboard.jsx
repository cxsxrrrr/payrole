import { useEffect, useMemo, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Badge, Button, EmptyState } from '../components/ui';
import {
  ArrowUpRight, ArrowDownRight, Landmark, BellRing, Clock3, Wallet2, RefreshCw,
} from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const fmt = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmtRate(value) {
  const num = Number(value);
  if (num >= 1000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (num >= 1) return num.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [paidId, setPaidId] = useState(null);
  const [payingId, setPayingId] = useState(null);

  const load = () =>
    api.get('/dashboard/summary/').then((res) => setSummary(res.data)).finally(() => setLoading(false));

  useEffect(() => {
    load();
  }, []);

  const flowData = useMemo(() => (summary?.monthly_flow || []), [summary]);

  const totals = useMemo(() => {
    if (!summary) return [];
    return [
      {
        label: 'Balance total',
        value: summary.total_balance,
        sub: summary.accounts_count ? `${summary.accounts_count} cuentas` : 'Sin cuentas',
        icon: Wallet2,
        tone: 'violet',
      },
      {
        label: 'Ingresos',
        value: summary.total_income,
        sub: 'acumulado',
        icon: ArrowUpRight,
        tone: 'emerald',
      },
      {
        label: 'Gastos',
        value: summary.total_expense,
        sub: 'acumulado',
        icon: ArrowDownRight,
        tone: 'rose',
      },
      {
        label: 'Flujo neto',
        value: summary.net_flow,
        sub: summary.net_flow >= 0 ? 'positivo' : 'negativo',
        icon: Landmark,
        tone: summary.net_flow >= 0 ? 'emerald' : 'rose',
      },
    ];
  }, [summary]);

  const markPaid = async (upcoming) => {
    setPayingId(upcoming.kind === 'service' ? `s${upcoming.id}` : `p${upcoming.id}`);
    try {
      if (upcoming.kind === 'service') {
        await api.post(`/services/services/${upcoming.id}/pay/`);
      } else if (upcoming.kind === 'payment') {
        await api.post(`/payments/payments/${upcoming.id}/process/`);
      } else if (upcoming.kind === 'reminder') {
        await api.post(`/reminders/reminders/${upcoming.id}/dismiss/`);
      }
      setPaidId(upcoming.kind === 'reminder' ? `r${upcoming.id}` : upcoming.kind === 'service' ? `s${upcoming.id}` : `p${upcoming.id}`);
      await load();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setPayingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <RefreshCw className="animate-spin text-violet-400" size={28} />
      </div>
    );
  }

  const balances = Object.entries(summary?.balances_by_currency || {});

  return (
    <div className="space-y-8 animate-fade-up">
      <header className="flex items-end justify-between gap-6 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Resumen de finanzas</h1>
          <p className="text-sm text-mote mt-1">
            {new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <button
          onClick={() => { setLoading(true); load().catch(() => {}); }}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-sm border border-line text-mote hover:text-ink hover:bg-white/5 transition"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Actualizar
        </button>
      </header>

      <section className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {totals.map((t, i) => {
          const Icon = t.icon;
          const tones = {
            violet: 'text-violet-300 bg-violet-500/20 border-violet-400/25',
            emerald: 'text-emerald-300 bg-emerald-500/20 border-emerald-400/25',
            rose: 'text-rose-300 bg-rose-500/20 border-rose-400/25',
          };
          return (
            <div key={t.label} className="glass p-5 shadow-lift animate-fade-up" style={{ animationDelay: `${i * 60}ms` }}>
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-mote">{t.label}</span>
                <span className={`h-8 w-8 grid place-items-center rounded-lg border ${tones[t.tone]}`}>
                  <Icon size={15} />
                </span>
              </div>
              <p className={`numeric text-2xl xl:text-[28px] font-semibold tracking-tight ${t.value < 0 ? 'text-rose-300' : 'text-ink'}`}>
                {Number(t.value).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </p>
              <p className="text-xs text-faint mt-1">USD · {t.sub}</p>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-[1fr_400px] gap-6">
        <div className="glass p-6 shadow-lift">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight">Flujo de dinero</h2>
              <p className="text-xs text-faint mt-0.5">Últimos 6 meses</p>
            </div>
            <div className="flex gap-4 text-xs text-mote">
              <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-400 inline-block" /> Ingresos</span>
              <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-rose-400 inline-block" /> Gastos</span>
            </div>
          </div>
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={flowData} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradIncome" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#34d399" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="#34d399" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradExpense" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fb7185" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#fb7185" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="month" tick={{ fill: '#808ba4', fontSize: 12 }} axisLine={false} tickLine={false} dy={6} />
                <YAxis tick={{ fill: '#808ba4', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${v}`} />
                <Tooltip
                  contentStyle={{ background: '#121827', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12, color: '#e8ecf4' }}
                  labelStyle={{ color: '#96a2b8', fontWeight: 600 }}
                  formatter={(value, name) => [`$${fmt.format(value)}`, name === 'income' ? 'Ingresos' : 'Gastos']}
                />
                <Area type="monotone" dataKey="income" name="income" stroke="#34d399" strokeWidth={2.2} fill="url(#gradIncome)" />
                <Area type="monotone" dataKey="expense" name="expense" stroke="#fb7185" strokeWidth={2.2} fill="url(#gradExpense)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass p-6 shadow-lift flex flex-col">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-display text-lg font-semibold tracking-tight">Próximos vencimientos</h2>
            <Badge tone={summary?.upcoming?.length ? 'amber' : 'emerald'}>
              {(summary?.upcoming || []).length} próximos
            </Badge>
          </div>

          <div className="flex-1 space-y-2.5">
            {(summary?.upcoming || []).map((u, i) => {
              const key = `${u.kind[0]}${u.id}`;
              const flash = paidId === key;
              const busy = payingId === key;
              const isService = u.kind === 'service';
              const isOverdue = u.status === 'overdue';
              return (
                <div
                  key={key}
                  className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-all duration-300 ${
                    flash ? 'pay-flash' : 'border-line bg-white/5 hover:bg-white/10'
                  }`}
                  style={{ animationDelay: `${i * 50}ms` }}
                >
                  <span className={`h-9 w-9 shrink-0 grid place-items-center rounded-lg border ${
                    isService
                      ? 'border-violet-400/25 bg-violet-500/10 text-violet-300'
                      : isOverdue
                        ? 'border-rose-400/25 bg-rose-500/10 text-rose-300'
                        : 'border-sky-400/25 bg-sky-500/10 text-sky-300'
                  }`}>
                    {isService ? <Wallet2 size={16} /> : isOverdue ? <BellRing size={16} /> : <Clock3 size={16} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink truncate">{u.label}</p>
                    <p className="text-xs text-faint">
                      {new Date(u.date + 'T00:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                      {u.amount != null && <> · {fmtRate(u.amount)} {u.currency}</>}
                    </p>
                  </div>
                  <Button
                    variant={isOverdue ? 'danger' : isService ? 'emerald' : 'ghost'}
                    size="sm"
                    loading={busy}
                    disabled={busy || flash}
                    onClick={() => markPaid(u)}
                    className="shrink-0"
                  >
                    {flash ? 'Listo' : isOverdue ? 'Visto' : 'Pagar'}
                  </Button>
                </div>
              );
            })}
            {(!summary?.upcoming || summary.upcoming.length === 0) && (
              <EmptyState
                icon={BellRing}
                title="Todo al día"
                text="No hay vencimientos próximos. Añade servicios para verlos aquí."
              />
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-[400px_1fr] gap-6">
        <div className="glass p-6 shadow-lift">
          <h2 className="font-display text-lg font-semibold tracking-tight mb-5">Balances por moneda</h2>
          <div className="space-y-4">
            {balances.map(([currency, info]) => (
              <div key={currency}>
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-sm font-semibold text-ink tracking-wide">{currency}</span>
                  <span className="numeric text-sm text-mote">{info.count} cuenta{info.count > 1 ? 's' : ''}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="numeric text-lg font-semibold text-ink">{fmtRate(info.balance)}</span>
                </div>
                {(info.pending_in > 0 || info.pending_out > 0) && (
                  <div className="text-xs font-medium mt-0.5 space-x-3">
                    {info.pending_in > 0 && <span className="text-amber-300">(+{fmtRate(info.pending_in)} pendiente)</span>}
                    {info.pending_out > 0 && <span className="text-rose-300">(−{fmtRate(info.pending_out)} pendiente)</span>}
                  </div>
                )}
                <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-violet-400"
                    style={{
                      width: `${Math.max(6, 100 * (info.balance / Math.max(1e-9, Math.max(...balances.map(([, b]) => b.balance))))) }%`,
                    }}
                  />
                </div>
              </div>
            ))}
            {balances.length === 0 && (
              <EmptyState icon={Landmark} title="Sin cuentas" text="Crea una cuenta para ver tus balances por moneda." />
            )}
          </div>
        </div>

        <div className="glass p-6 shadow-lift">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-display text-lg font-semibold tracking-tight">Movimientos recientes</h2>
            <span className="text-xs text-faint">últimos 6</span>
          </div>
          <div className="divide-y divide-line">
            {(summary?.recent_transactions || []).map((t, i) => (
              <div key={t.id} className="flex items-center gap-3 py-3 animate-fade-up" style={{ animationDelay: `${i * 40}ms` }}>
                <span className={`h-9 w-9 shrink-0 grid place-items-center rounded-lg border ${
                  t.type === 'income'
                    ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-400/25 bg-rose-500/10 text-rose-300'
                }`}>
                  {t.type === 'income' ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink truncate">{t.description}</p>
                  <p className="text-xs text-faint">{new Date(t.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                </div>
                <span className={`numeric text-sm font-semibold ${t.type === 'income' ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {t.type === 'income' ? '+' : '−'} {fmtRate(t.amount)}
                </span>
              </div>
            ))}
            {(!summary?.recent_transactions || summary.recent_transactions.length === 0) && (
              <EmptyState icon={Wallet2} title="Sin movimientos" text="Registra tu primera transacción." />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
