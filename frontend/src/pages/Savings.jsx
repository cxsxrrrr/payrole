import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { errorMessage, getAllCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PageLoader, Segmented, Select } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import {
  PiggyBank, Plus, Minus, Pencil, Trash2, History, CalendarDays,
  Calculator, TrendingUp, Target, CheckCircle2, Lock,
} from 'lucide-react';

const CURRENCIES = ['USD', 'EUR', 'VES', 'USDT'];
const EMOJIS = ['🎯', '💻', '✈️', '🏠', '🚗', '🎓', '🎁', '🛡️', '📱', '💍', '🏖️', '💰'];
const PRIORITY_LABEL = { low: 'Baja', medium: 'Media', high: 'Alta' };
const PRIORITY_TONE = { low: 'neutral', medium: 'sky', high: 'amber' };

const emptyGoalForm = {
  name: '',
  description: '',
  target_amount: '',
  currency: 'USD',
  target_date: '',
  emoji: '🎯',
  priority: 'medium',
  status: 'active',
};

const emptySimForm = {
  annual_rate: 5,
  initial_amount: 0,
  monthly_contribution: 0,
  term_months: 12,
  currency: 'USD',
};

function fmt(v, decimals = 2) {
  return Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatGoalDate(value) {
  if (!value) return '';
  return new Date(`${value}T00:00:00`).toLocaleDateString('es-VE', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

function timeToTarget(value) {
  if (!value) return null;
  const target = new Date(`${value}T23:59:59`);
  const diffDays = Math.ceil((target.getTime() - Date.now()) / 86400000);
  if (diffDays <= 0) return { days: diffDays, months: 0 };
  return { days: diffDays, months: Math.max(1, Math.ceil(diffDays / 30.44)) };
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** Misma fórmula que el backend: interés mensual sobre saldo inicial + abono al cierre. */
function simulateLocal(form) {
  const annual = Math.min(1000, Math.max(0, Number(form.annual_rate) || 0));
  const monthly = Math.max(0, Number(form.monthly_contribution) || 0);
  let balance = Math.max(0, Number(form.initial_amount) || 0);
  const months = Math.min(600, Math.max(1, Math.round(Number(form.term_months) || 1)));
  const rate = annual / 100 / 12;
  let contributed = balance;
  const schedule = [];
  for (let m = 1; m <= months; m += 1) {
    const interest = round2(balance * rate);
    balance = round2(balance + interest + monthly);
    contributed = round2(contributed + monthly);
    schedule.push({
      month: m,
      balance,
      contributed,
      interest: round2(balance - contributed),
    });
  }
  return {
    final_balance: round2(balance),
    total_contributions: round2(contributed),
    interest_earned: round2(balance - contributed),
    schedule,
  };
}

function SavingsChart({ schedule, currency }) {
  if (!schedule || schedule.length < 2) return null;
  const W = 640;
  const H = 190;
  const left = 18;
  const right = 18;
  const top = 16;
  const bottom = 26;
  const max = Math.max(...schedule.map((s) => s.balance), 1);
  const stepX = (W - left - right) / (schedule.length - 1);
  const plotH = H - top - bottom;
  const xOf = (i) => left + i * stepX;
  const yOf = (v) => top + plotH - (v / max) * plotH;
  const balancePoints = schedule.map((s, i) => `${xOf(i)},${yOf(s.balance)}`).join(' ');
  const contributedPoints = schedule.map((s, i) => `${xOf(i)},${yOf(s.contributed)}`).join(' ');
  const areaPath = `M ${xOf(0)},${top + plotH} L ${balancePoints.replace(/ /g, ' L ')} L ${xOf(schedule.length - 1)},${top + plotH} Z`;
  return (
    <figure className="savings-chart">
      <figcaption className="savings-chart__legend">
        <span><i className="savings-chart__dot savings-chart__dot--balance" /> Saldo proyectado</span>
        <span><i className="savings-chart__dot savings-chart__dot--contrib" /> Aportes</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="savings-chart__svg"
        role="img"
        aria-label={`Proyección del saldo en ${schedule.length} meses hasta ${currency} ${fmt(schedule[schedule.length - 1].balance)}`}
      >
        <defs>
          <linearGradient id="savingsGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="savings-chart__stop-top" />
            <stop offset="100%" className="savings-chart__stop-bottom" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((k) => (
          <line
            key={k}
            x1={left}
            x2={W - right}
            y1={top + plotH * k}
            y2={top + plotH * k}
            className="savings-chart__grid"
          />
        ))}
        <path d={areaPath} fill="url(#savingsGrad)" />
        <polyline points={contributedPoints} className="savings-chart__line savings-chart__line--contrib" />
        <polyline points={balancePoints} className="savings-chart__line savings-chart__line--balance" />
        <circle cx={xOf(schedule.length - 1)} cy={yOf(schedule[schedule.length - 1].balance)} r="4.5" className="savings-chart__point" />
        <text x={left} y={H - 6} className="savings-chart__axis">Mes 1</text>
        <text x={W - right} y={H - 6} textAnchor="end" className="savings-chart__axis">
          Mes {schedule.length}
        </text>
        <text x={W - right} y={Math.max(12, yOf(schedule[schedule.length - 1].balance) - 10)} textAnchor="end" className="savings-chart__value">
          {currency} {fmt(schedule[schedule.length - 1].balance)}
        </text>
      </svg>
    </figure>
  );
}

export default function Savings() {
  const notify = useToast();
  const [view, setView] = useState('goals');
  const [goals, setGoals] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [goalModal, setGoalModal] = useState(false);
  const [goalForm, setGoalForm] = useState(emptyGoalForm);
  const [goalSaving, setGoalSaving] = useState(false);
  const [goalError, setGoalError] = useState('');
  const [move, setMove] = useState(null);
  const [moveForm, setMoveForm] = useState({ amount: '', note: '', date: todayIso(), account: '' });
  const [moveSaving, setMoveSaving] = useState(false);
  const [moveError, setMoveError] = useState('');
  const [historyGoal, setHistoryGoal] = useState(null);
  const [historyEntries, setHistoryEntries] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [simForm, setSimForm] = useState(emptySimForm);
  const [simSaving, setSimSaving] = useState(false);
  const [simError, setSimError] = useState('');

  const loadGoals = useCallback(
    (force = false) =>
      getAllCached('/savings/goals/', {}, { ttl: 10000, force })
        .then((list) => setGoals(list))
        .catch((err) => notify(errorMessage(err), 'danger'))
        .finally(() => setLoading(false)),
    [notify]
  );

  const loadAccounts = useCallback(
    (force = false) =>
      getAllCached('/accounts/accounts/', {}, { ttl: 60000, force })
        .then((list) => setAccounts(list))
        .catch(() => {}),
    []
  );

  useEffect(() => {
    loadGoals();
    loadAccounts();
  }, [loadGoals, loadAccounts]);

  useAutoRefresh(() => {
    loadGoals(true);
  }, 45000);

  useEffect(() => {
    api.get('/savings/settings/')
      .then((res) => {
        setSimForm({
          annual_rate: Number(res.data.annual_rate),
          initial_amount: Number(res.data.initial_amount),
          monthly_contribution: Number(res.data.monthly_contribution),
          term_months: Number(res.data.term_months),
          currency: res.data.currency || 'USD',
        });
      })
      .catch(() => {});
  }, []);

  const totalsByCurrency = useMemo(() => {
    const map = {};
    goals.forEach((g) => {
      map[g.currency] = (map[g.currency] || 0) + Number(g.saved_amount || 0);
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [goals]);

  const activeCount = goals.filter((g) => g.status === 'active').length;
  const completedCount = goals.filter((g) => g.status === 'completed').length;
  const totalTarget = useMemo(() => {
    const map = {};
    goals.filter((g) => g.status === 'active').forEach((g) => {
      map[g.currency] = (map[g.currency] || 0) + Number(g.target_amount || 0);
    });
    return map;
  }, [goals]);

  const simResult = useMemo(() => simulateLocal(simForm), [simForm]);
  const schedule = simResult.schedule;

  const openCreateGoal = () => {
    setGoalForm({ ...emptyGoalForm });
    setGoalError('');
    setGoalModal(true);
  };

  const openEditGoal = (g) => {
    setGoalForm({
      id: g.id,
      name: g.name,
      description: g.description || '',
      target_amount: g.target_amount,
      currency: g.currency,
      target_date: g.target_date || '',
      emoji: g.emoji || '🎯',
      priority: g.priority || 'medium',
      status: g.status || 'active',
    });
    setGoalError('');
    setGoalModal(true);
  };

  const saveGoal = async () => {
    setGoalError('');
    if (!goalForm.name.trim()) {
      setGoalError('Escribe un nombre para la meta.');
      return;
    }
    if (!(Number(goalForm.target_amount) > 0)) {
      setGoalError('El monto de la meta debe ser mayor que cero.');
      return;
    }
    setGoalSaving(true);
    try {
      const payload = {
        name: goalForm.name.trim(),
        description: (goalForm.description || '').trim(),
        target_amount: goalForm.target_amount,
        currency: goalForm.currency,
        target_date: goalForm.target_date || null,
        emoji: goalForm.emoji || '🎯',
        priority: goalForm.priority,
        status: goalForm.status,
      };
      if (goalForm.id) await api.patch(`/savings/goals/${goalForm.id}/`, payload);
      else await api.post('/savings/goals/', payload);
      setGoalModal(false);
      notify(goalForm.id ? 'Meta actualizada' : 'Meta creada', 'success');
      loadGoals(true);
    } catch (err) {
      setGoalError(errorMessage(err));
    } finally {
      setGoalSaving(false);
    }
  };

  const removeGoal = async (g) => {
    if (!window.confirm(`¿Eliminar la meta «${g.name}» y todo su historial?`)) return;
    try {
      await api.delete(`/savings/goals/${g.id}/`);
      notify('Meta eliminada', 'success');
      loadGoals(true);
      loadAccounts(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const reopenGoal = async (g) => {
    setBusyId(g.id);
    try {
      await api.patch(`/savings/goals/${g.id}/`, { status: 'active' });
      notify('Meta reabierta', 'success');
      loadGoals(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const matchingAccounts = (currency) =>
    accounts.filter((a) => a.currency === currency && a.is_active !== false);

  const openMove = (g, mode) => {
    const candidates = matchingAccounts(g.currency);
    const defaultAccount = mode === 'deposit'
      ? (candidates.find((a) => a.is_default) || candidates[0])
      : null;
    setMove({ goal: g, mode });
    setMoveForm({
      amount: '',
      note: '',
      date: todayIso(),
      account: defaultAccount ? String(defaultAccount.id) : '',
    });
    setMoveError('');
  };

  const saveMove = async () => {
    if (!move) return;
    setMoveError('');
    const amount = Number(moveForm.amount);
    if (!(amount > 0)) {
      setMoveError('Escribe un monto mayor que cero.');
      return;
    }
    if (move.mode === 'deposit' && selectedMoveAccount && amount > Number(selectedMoveAccount.balance)) {
      setMoveError(
        `Saldo insuficiente en ${selectedMoveAccount.name}: disponible ${selectedMoveAccount.currency} ${fmt(selectedMoveAccount.balance)}.`
      );
      return;
    }
    if (move.mode === 'withdraw' && amount > Number(move.goal.saved_amount)) {
      setMoveError(
        `No puedes retirar más de lo ahorrado en esta meta (${move.goal.currency} ${fmt(move.goal.saved_amount)}).`
      );
      return;
    }
    setMoveSaving(true);
    try {
      const signed = move.mode === 'withdraw' ? -Math.abs(amount) : Math.abs(amount);
      await api.post('/savings/entries/', {
        goal: move.goal.id,
        account: moveForm.account ? Number(moveForm.account) : null,
        amount: signed.toFixed(2),
        note: (moveForm.note || '').trim(),
        date: moveForm.date || todayIso(),
      });
      notify(move.mode === 'withdraw' ? 'Retiro registrado' : 'Abono registrado', 'success');
      setMove(null);
      loadGoals(true);
      loadAccounts(true);
    } catch (err) {
      setMoveError(errorMessage(err));
    } finally {
      setMoveSaving(false);
    }
  };

  const openHistory = async (g) => {
    setHistoryGoal(g);
    setHistoryEntries([]);
    setHistoryLoading(true);
    try {
      const res = await api.get('/savings/entries/', { params: { goal: g.id } });
      setHistoryEntries(res.data || []);
    } catch (err) {
      notify(errorMessage(err), 'danger');
      setHistoryGoal(null);
    } finally {
      setHistoryLoading(false);
    }
  };

  const reloadHistory = async (goalId) => {
    setHistoryLoading(true);
    try {
      const res = await api.get('/savings/entries/', { params: { goal: goalId } });
      setHistoryEntries(res.data || []);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setHistoryLoading(false);
    }
  };

  const removeEntry = async (entry) => {
    if (!window.confirm('¿Eliminar este movimiento?')) return;
    try {
      await api.delete(`/savings/entries/${entry.id}/`);
      notify('Movimiento eliminado', 'success');
      if (historyGoal) reloadHistory(historyGoal.id);
      loadGoals(true);
      loadAccounts(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const saveSimulation = async () => {
    setSimError('');
    const annual = Number(simForm.annual_rate);
    const term = Number(simForm.term_months);
    if (annual < 0 || annual > 1000) {
      setSimError('La tasa anual debe estar entre 0 y 1000 %.');
      return;
    }
    if (Number(simForm.initial_amount) < 0 || Number(simForm.monthly_contribution) < 0) {
      setSimError('Los montos no pueden ser negativos.');
      return;
    }
    if (!(term >= 1 && term <= 600)) {
      setSimError('El plazo debe estar entre 1 y 600 meses.');
      return;
    }
    setSimSaving(true);
    try {
      const res = await api.post('/savings/simulate/', {
        annual_rate: String(simForm.annual_rate || 0),
        initial_amount: String(simForm.initial_amount || 0),
        monthly_contribution: String(simForm.monthly_contribution || 0),
        term_months: Number(simForm.term_months) || 1,
        currency: simForm.currency,
      });
      const s = res.data.settings;
      setSimForm({
        annual_rate: Number(s.annual_rate),
        initial_amount: Number(s.initial_amount),
        monthly_contribution: Number(s.monthly_contribution),
        term_months: Number(s.term_months),
        currency: s.currency,
      });
      notify('Simulación guardada', 'success');
    } catch (err) {
      setSimError(errorMessage(err));
    } finally {
      setSimSaving(false);
    }
  };

  const goalName = move?.goal?.name || '';
  const moveGoal = move?.goal;
  const moveAccounts = moveGoal ? matchingAccounts(moveGoal.currency) : [];
  const selectedMoveAccount = moveAccounts.find((a) => String(a.id) === String(moveForm.account)) || null;

  return (
    <div className="app-page animate-fade-up savings-page">
      <header className="app-page-head">
        <div>
          <h1>Ahorros</h1>
          <p className="app-sub">Metas para lo que quieres comprar o pagar y simulador de cuenta con interés. Lo abonado desde una cuenta queda bloqueado como ahorro.</p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openCreateGoal}>
            <Plus size={16} aria-hidden="true" /> Nueva meta
          </Button>
        </div>
      </header>

      <Segmented
        ariaLabel="Vista de ahorros"
        value={view}
        onChange={setView}
        options={[
          { value: 'goals', label: 'Metas' },
          { value: 'sim', label: 'Simulador' },
        ]}
      />

      {view === 'goals' && (
        <>
          <div className="stat-grid stat-grid--3">
            <div className="stat-card stat-card--mint">
              <div className="stat-card__top">
                <span className="stat-card__label">Ahorro total</span>
                <span className="stat-card__icon" aria-hidden="true"><PiggyBank size={18} /></span>
              </div>
              {totalsByCurrency.length === 0 ? (
                <span className="stat-card__value">—</span>
              ) : (
                <div className="savings-totals">
                  {totalsByCurrency.map(([currency, amount]) => (
                    <span key={currency} className="stat-card__value" data-private>
                      {fmt(amount)} <small>{currency}</small>
                    </span>
                  ))}
                </div>
              )}
              <span className="stat-card__sub">Suma de tus abonos por moneda</span>
            </div>
            <div className="stat-card stat-card--primary">
              <div className="stat-card__top">
                <span className="stat-card__label">Metas activas</span>
                <span className="stat-card__icon" aria-hidden="true"><Target size={18} /></span>
              </div>
              <span className="stat-card__value">{activeCount}</span>
              <span className="stat-card__sub">
                {Object.entries(totalTarget).map(([cur, val]) => `${cur} ${fmt(val, 0)}`).join(' · ') || 'Crea tu primera meta'}
              </span>
            </div>
            <div className="stat-card stat-card--violet">
              <div className="stat-card__top">
                <span className="stat-card__label">Metas cumplidas</span>
                <span className="stat-card__icon" aria-hidden="true"><CheckCircle2 size={18} /></span>
              </div>
              <span className="stat-card__value">{completedCount}</span>
              <span className="stat-card__sub">Lo que ya lograste</span>
            </div>
          </div>

          {loading && goals.length === 0 ? (
            <PageLoader text="Cargando metas…" />
          ) : goals.length === 0 ? (
            <div className="lb-panel">
              <EmptyState
                icon={PiggyBank}
                title="Sin metas de ahorro"
                text="Crea una meta para una PC, un viaje o cualquier cosa que quieras comprar o pagar."
                action={(
                  <Button variant="primary" onClick={openCreateGoal}>
                    <Plus size={16} aria-hidden="true" /> Nueva meta
                  </Button>
                )}
              />
            </div>
          ) : (
            <div className="card-grid savings-grid">
              {goals.map((g, i) => {
                const time = timeToTarget(g.target_date);
                const monthlyNeeded = time?.months > 0 ? Number(g.remaining) / time.months : 0;
                const pct = Math.min(100, Math.max(0, Number(g.progress) || 0));
                return (
                  <article key={g.id} className="lb-panel entity-card savings-card animate-fade-up" style={{ '--i': i }}>
                    <div className="entity-card__top">
                      <span className={`tile ${g.status === 'completed' ? 'tile--mint' : 'tile--lemon'} savings-card__emoji`} aria-hidden="true">
                        {g.emoji || '🎯'}
                      </span>
                      <span className="savings-card__badges">
                        {g.status === 'completed' && <Badge tone="emerald">Cumplida</Badge>}
                        <Badge tone={PRIORITY_TONE[g.priority] || 'neutral'}>{PRIORITY_LABEL[g.priority] || 'Media'}</Badge>
                      </span>
                    </div>

                    <div>
                      <h2 className="entity-card__title">{g.name}</h2>
                      {g.description && <p className="entity-card__note savings-card__desc">{g.description}</p>}
                    </div>

                    <div className="savings-card__amounts">
                      <span className="numeric entity-card__price" data-private>
                        {fmt(g.saved_amount)} <span>{g.currency}</span>
                      </span>
                      <span className="savings-card__target" data-private>
                        de {g.currency} {fmt(g.target_amount)}
                      </span>
                    </div>

                    <div
                      className="lb-meter savings-card__meter"
                      role="progressbar"
                      aria-label={`Progreso de ${g.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(pct)}
                    >
                      <i style={{ width: `${pct > 0 ? Math.max(6, pct) : 0}%` }} />
                    </div>

                    <div className="savings-card__stats">
                      <span><b>{Number(g.progress).toFixed(1)}%</b> completado</span>
                      <span data-private>
                        {g.is_reached ? 'Meta alcanzada 🎉' : `Faltan ${g.currency} ${fmt(g.remaining)}`}
                      </span>
                    </div>

                    {g.target_date && !g.is_reached && (
                      <p className="savings-card__hint">
                        <CalendarDays size={13} aria-hidden="true" />
                        {time?.months > 0 ? (
                          <span>
                            Para {formatGoalDate(g.target_date)}: ahorra <b data-private>{g.currency} {fmt(monthlyNeeded)}</b>/mes
                          </span>
                        ) : (
                          <span>La fecha meta ({formatGoalDate(g.target_date)}) ya pasó</span>
                        )}
                      </p>
                    )}

                    <div className="entity-card__actions savings-card__actions">
                      <Button variant="primary" size="sm" onClick={() => openMove(g, 'deposit')}>
                        <Plus size={14} aria-hidden="true" /> Abonar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={Number(g.saved_amount) <= 0}
                        onClick={() => openMove(g, 'withdraw')}
                      >
                        <Minus size={14} aria-hidden="true" /> Retirar
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => openHistory(g)}>
                        <History size={14} aria-hidden="true" /> Historial
                      </Button>
                      {g.status === 'completed' && (
                        <Button variant="ghost" size="sm" loading={busyId === g.id} onClick={() => reopenGoal(g)}>
                          Reabrir
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditGoal(g)}
                        aria-label={`Editar meta: ${g.name}`}
                        title="Editar"
                        className="icon-btn savings-card__icon-btn"
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeGoal(g)}
                        aria-label={`Eliminar meta: ${g.name}`}
                        title="Eliminar"
                        className="icon-btn icon-btn--danger savings-card__icon-btn"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {view === 'sim' && (
        <div className="savings-sim">
          <section className="lb-panel savings-sim__form" aria-labelledby="sim-form-title">
            <div className="savings-sim__head">
              <span className="tile tile--primary" aria-hidden="true"><Calculator size={18} /></span>
              <div>
                <h2 id="sim-form-title">Simulador de cuenta de ahorros</h2>
                <p className="app-sub">Configura el interés anual y mira cómo crece tu dinero mes a mes.</p>
              </div>
            </div>
            <div className="form-grid form-grid--2">
              <Field label="Interés anual (%)">
                <Input
                  type="number"
                  min="0"
                  max="1000"
                  step="0.01"
                  inputMode="decimal"
                  value={simForm.annual_rate}
                  onChange={(e) => setSimForm({ ...simForm, annual_rate: e.target.value })}
                  placeholder="ej. 12"
                />
              </Field>
              <Field label="Moneda">
                <Select
                  value={simForm.currency}
                  onChange={(e) => setSimForm({ ...simForm, currency: e.target.value })}
                >
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Capital inicial">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={simForm.initial_amount}
                  onChange={(e) => setSimForm({ ...simForm, initial_amount: e.target.value })}
                  placeholder="0,00"
                />
              </Field>
              <Field label="Abono mensual">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={simForm.monthly_contribution}
                  onChange={(e) => setSimForm({ ...simForm, monthly_contribution: e.target.value })}
                  placeholder="0,00"
                />
              </Field>
              <Field label="Plazo (meses)" className="app-field--full">
                <Input
                  type="number"
                  min="1"
                  max="600"
                  step="1"
                  inputMode="numeric"
                  value={simForm.term_months}
                  onChange={(e) => setSimForm({ ...simForm, term_months: e.target.value })}
                  placeholder="ej. 12"
                />
              </Field>
            </div>
            {simError && <p className="form-error" role="alert">{simError}</p>}
            <div className="savings-sim__actions">
              <Button variant="primary" loading={simSaving} disabled={simSaving} onClick={saveSimulation}>
                <Calculator size={16} aria-hidden="true" /> Guardar simulación
              </Button>
            </div>
            <p className="savings-sim__note">
              Tasa mensual equivalente: <b>{fmt(Number(simForm.annual_rate || 0) / 12, 3)}%</b>.
              Interés compuesto con capitalización mensual y abonos al cierre de cada mes.
            </p>
          </section>

          <section className="lb-panel savings-sim__results" aria-labelledby="sim-results-title">
            <div className="savings-sim__head">
              <span className="tile tile--mint" aria-hidden="true"><TrendingUp size={18} /></span>
              <div>
                <h2 id="sim-results-title">Resultado en {schedule.length} {schedule.length === 1 ? 'mes' : 'meses'}</h2>
                <p className="app-sub">Proyección con {fmt(simForm.annual_rate || 0, 2)}% anual en {simForm.currency}.</p>
              </div>
            </div>
            <div className="stat-grid stat-grid--3">
              <div className="stat-card stat-card--mint">
                <span className="stat-card__label">Saldo final</span>
                <span className="stat-card__value" data-private>{fmt(simResult.final_balance)} <small>{simForm.currency}</small></span>
                <span className="stat-card__sub">Capital + intereses</span>
              </div>
              <div className="stat-card stat-card--primary">
                <span className="stat-card__label">Total aportado</span>
                <span className="stat-card__value" data-private>{fmt(simResult.total_contributions)} <small>{simForm.currency}</small></span>
                <span className="stat-card__sub">Inicial + abonos</span>
              </div>
              <div className="stat-card stat-card--violet">
                <span className="stat-card__label">Interés ganado</span>
                <span className="stat-card__value" data-private>{fmt(simResult.interest_earned)} <small>{simForm.currency}</small></span>
                <span className="stat-card__sub">Ganancia por interés</span>
              </div>
            </div>

            <SavingsChart schedule={schedule} currency={simForm.currency} />

            <div className="savings-schedule">
              <h3>Proyección mes a mes</h3>
              <div className="savings-table-wrap">
                <table className="savings-table">
                  <caption className="sr-only">Proyección mensual de la cuenta de ahorros</caption>
                  <thead>
                    <tr>
                      <th scope="col">Mes</th>
                      <th scope="col">Aportado ({simForm.currency})</th>
                      <th scope="col">Interés ({simForm.currency})</th>
                      <th scope="col">Saldo ({simForm.currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.map((row) => (
                      <tr key={row.month}>
                        <td>{row.month}</td>
                        <td data-private>{fmt(row.contributed)}</td>
                        <td className="lb-pos" data-private>+{fmt(row.interest)}</td>
                        <td data-private><b>{fmt(row.balance)}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      )}

      <Modal open={goalModal} onClose={() => setGoalModal(false)} title={goalForm.id ? 'Editar meta' : 'Nueva meta de ahorro'}>
        <form onSubmit={(e) => { e.preventDefault(); saveGoal(); }} className="form-grid">
          <Field label="¿Para qué estás ahorrando?">
            <Input
              value={goalForm.name}
              onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })}
              placeholder="ej. PC nueva, Viaje a la playa"
              required
            />
          </Field>
          <Field label="Descripción" hint="Opcional">
            <Input
              value={goalForm.description}
              onChange={(e) => setGoalForm({ ...goalForm, description: e.target.value })}
              placeholder="ej. Laptop para trabajo y juego"
            />
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Monto de la meta">
              <Input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={goalForm.target_amount}
                onChange={(e) => setGoalForm({ ...goalForm, target_amount: e.target.value })}
                placeholder="0,00"
                required
              />
            </Field>
            <Field label="Moneda">
              <Select
                value={goalForm.currency}
                onChange={(e) => setGoalForm({ ...goalForm, currency: e.target.value })}
              >
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <div className="form-grid form-grid--2">
            <Field label="Fecha meta" hint="Opcional" className="app-field--full">
              <Input
                type="date"
                value={goalForm.target_date}
                onChange={(e) => setGoalForm({ ...goalForm, target_date: e.target.value })}
              />
            </Field>
            <Field label="Prioridad" className="app-field--full">
              <Select
                value={goalForm.priority}
                onChange={(e) => setGoalForm({ ...goalForm, priority: e.target.value })}
              >
                <option value="low">Baja</option>
                <option value="medium">Media</option>
                <option value="high">Alta</option>
              </Select>
            </Field>
          </div>
          <Field label="Icono">
            <div className="savings-emoji-picker" role="group" aria-label="Elegir icono de la meta">
              {EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className={`savings-emoji ${goalForm.emoji === emoji ? 'is-active' : ''}`}
                  aria-pressed={goalForm.emoji === emoji}
                  aria-label={`Icono ${emoji}`}
                  onClick={() => setGoalForm({ ...goalForm, emoji })}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </Field>
          {goalForm.id && (
            <Field label="Estado">
              <Select
                value={goalForm.status}
                onChange={(e) => setGoalForm({ ...goalForm, status: e.target.value })}
              >
                <option value="active">Activa</option>
                <option value="completed">Cumplida</option>
              </Select>
            </Field>
          )}
          {goalError && <p className="form-error" role="alert">{goalError}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setGoalModal(false)}>Cancelar</Button>
            <Button type="submit" loading={goalSaving}>{goalForm.id ? 'Guardar' : 'Crear meta'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!move}
        onClose={() => setMove(null)}
        title={move?.mode === 'withdraw' ? `Retirar de «${goalName}»` : `Abonar a «${goalName}»`}
      >
        {moveGoal && (
          <form onSubmit={(e) => { e.preventDefault(); saveMove(); }} className="form-grid">
            <div className="summary-box">
              <div className="summary-row">
                <span>Ahorrado actual</span>
                <b data-private>{moveGoal.currency} {fmt(moveGoal.saved_amount)}</b>
              </div>
              <div className="summary-row">
                <span>Meta</span>
                <b data-private>{moveGoal.currency} {fmt(moveGoal.target_amount)}</b>
              </div>
            </div>
            <Field label={move?.mode === 'withdraw' ? 'Monto a retirar' : 'Monto a abonar'}>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={moveForm.amount}
                onChange={(e) => setMoveForm({ ...moveForm, amount: e.target.value })}
                placeholder="0,00"
                required
              />
            </Field>
            <Field
              label={move?.mode === 'withdraw' ? 'Cuenta destino' : 'Cuenta de origen'}
              hint={move?.mode === 'withdraw'
                ? 'Opcional: si eliges una cuenta, el retiro se abona en ella.'
                : 'El monto se descuenta de la cuenta y queda bloqueado como ahorro.'}
              className="app-field--full"
            >
              <Select
                value={moveForm.account}
                onChange={(e) => setMoveForm({ ...moveForm, account: e.target.value })}
              >
                <option value="">
                  {move?.mode === 'withdraw' ? 'Sin cuenta (solo reducir la meta)' : 'Sin cuenta (solo registrar la meta)'}
                </option>
                {moveAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.currency} {fmt(a.balance)}
                  </option>
                ))}
              </Select>
            </Field>
            {selectedMoveAccount && (
              <p className="savings-move-note">
                <Lock size={14} aria-hidden="true" />
                {move?.mode === 'withdraw' ? (
                  <span>
                    Se abonarán <b>{moveGoal.currency} {fmt(moveForm.amount || 0)}</b> en <b>{selectedMoveAccount.name}</b>.
                  </span>
                ) : (
                  <span>
                    Disponible en <b>{selectedMoveAccount.name}</b>: {selectedMoveAccount.currency} {fmt(selectedMoveAccount.balance)}.
                    Este dinero dejará de estar disponible para gastos y aparecerá como ahorro bloqueado en el dashboard.
                  </span>
                )}
              </p>
            )}
            {moveAccounts.length === 0 && (
              <p className="savings-move-note">
                <Lock size={14} aria-hidden="true" />
                <span>No tienes cuentas activas en {moveGoal.currency}; puedes registrar el movimiento solo para la meta.</span>
              </p>
            )}
            <Field label="Fecha" className="app-field--full">
              <Input
                type="date"
                value={moveForm.date}
                onChange={(e) => setMoveForm({ ...moveForm, date: e.target.value })}
                required
              />
            </Field>
            <Field label="Nota" hint="Opcional">
              <Input
                value={moveForm.note}
                onChange={(e) => setMoveForm({ ...moveForm, note: e.target.value })}
                placeholder={move?.mode === 'withdraw' ? 'ej. Compré el boleto' : 'ej. Quincena, aguinaldo'}
              />
            </Field>
            {moveError && <p className="form-error" role="alert">{moveError}</p>}
            <div className="app-modal__actions">
              <Button variant="ghost" onClick={() => setMove(null)}>Cancelar</Button>
              <Button type="submit" loading={moveSaving}>
                {move?.mode === 'withdraw' ? 'Retirar' : 'Abonar'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={!!historyGoal}
        onClose={() => setHistoryGoal(null)}
        title={historyGoal ? `Historial · ${historyGoal.name}` : 'Historial'}
      >
        {historyLoading ? (
          <p className="app-sub">Cargando movimientos…</p>
        ) : historyEntries.length === 0 ? (
          <p className="app-sub">Todavía no hay abonos ni retiros en esta meta.</p>
        ) : (
          <div className="savings-history">
            {historyEntries.map((entry) => {
              const positive = Number(entry.amount) >= 0;
              return (
                <div key={entry.id} className="savings-history__row">
                  <div className="savings-history__info">
                    <b className={positive ? 'lb-pos' : 'lb-neg'}>
                      {positive ? '+' : '−'}{entry.currency} {fmt(Math.abs(Number(entry.amount)))}
                    </b>
                    <small>
                      {formatGoalDate(entry.date)}
                      {entry.account_name ? ` · ${entry.account_name}` : ''}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    onClick={() => removeEntry(entry)}
                    aria-label="Eliminar movimiento"
                    title="Eliminar movimiento"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="app-modal__actions" style={{ marginTop: 14 }}>
          <Button variant="ghost" onClick={() => setHistoryGoal(null)}>Cerrar</Button>
        </div>
      </Modal>
    </div>
  );
}
