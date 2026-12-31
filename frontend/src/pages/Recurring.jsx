import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errorMessage, getAllCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PageLoader, Select } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import {
  CalendarClock, CalendarDays, Plus, Pencil, Trash2, Play, Pause, Banknote,
} from 'lucide-react';

const FREQ_LABEL = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
  yearly: 'Anual',
};
const FREQ_FACTOR = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  monthly: 1,
  yearly: 1 / 12,
};
const STATUS_LABEL = { active: 'Activo', paused: 'Pausado' };

function fmt(v) {
  return Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return '';
  return new Date(`${value}T00:00:00`).toLocaleDateString('es-VE', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

function daysUntil(value) {
  if (!value) return 0;
  const target = new Date(`${value}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function relativeNext(value) {
  const days = daysUntil(value);
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  if (days > 1) return `en ${days} días`;
  if (days === -1) return 'ayer';
  return `hace ${Math.abs(days)} días`;
}

export default function Recurring() {
  const notify = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [list, setList] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({
    name: '',
    account: '',
    amount: '',
    currency: 'USD',
    frequency: 'monthly',
    next_date: todayIso(),
    status: 'active',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const reqRef = useRef(0);

  const load = useCallback(
    (force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getAllCached('/transactions/recurring/', {}, { ttl: 10000, force }),
        getAllCached('/accounts/accounts/', {}, { ttl: 60000, force }),
      ])
        .then(([recurringList, accountsList]) => {
          if (reqId !== reqRef.current) return;
          setList(recurringList);
          setAccounts(accountsList);
        })
        .catch((err) => {
          if (reqId === reqRef.current) notify(errorMessage(err), 'danger');
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [notify]
  );

  useEffect(() => {
    load();
  }, [load]);

  useAutoRefresh(() => {
    load(true);
  }, 45000);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.is_active !== false),
    [accounts]
  );

  const activeList = useMemo(
    () => list.filter((r) => r.status === 'active'),
    [list]
  );

  const monthlyEstimate = useMemo(() => {
    const map = {};
    activeList.forEach((r) => {
      const value = Number(r.amount) * (FREQ_FACTOR[r.frequency] || 1);
      map[r.currency] = (map[r.currency] || 0) + value;
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [activeList]);

  const nextIncome = useMemo(() => {
    if (!activeList.length) return null;
    return [...activeList].sort((a, b) => String(a.next_date).localeCompare(String(b.next_date)))[0];
  }, [activeList]);

  const defaultAccount = () => activeAccounts.find((a) => a.is_default) || activeAccounts[0] || null;

  const openCreate = () => {
    const account = defaultAccount();
    setForm({
      name: '',
      account: account ? String(account.id) : '',
      amount: '',
      currency: account?.currency || 'USD',
      frequency: 'monthly',
      next_date: todayIso(),
      status: 'active',
    });
    setError('');
    setModal(true);
  };

  // Acceso directo desde Transacciones/Dashboard: /recurring?nuevo=1
  useEffect(() => {
    if (searchParams.get('nuevo') !== '1' || loading) return;
    openCreate();
    const next = new URLSearchParams(searchParams);
    next.delete('nuevo');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, loading, activeAccounts, setSearchParams]);

  const openEdit = (r) => {
    setForm({
      id: r.id,
      name: r.name,
      account: r.account ? String(r.account) : '',
      amount: Number(r.amount),
      currency: r.currency,
      frequency: r.frequency,
      next_date: r.next_date,
      status: r.status,
    });
    setError('');
    setModal(true);
  };

  const changeAccount = (value) => {
    const account = activeAccounts.find((a) => String(a.id) === String(value));
    setForm((prev) => ({
      ...prev,
      account: value,
      currency: account?.currency || prev.currency,
    }));
  };

  const save = async () => {
    setError('');
    if (!form.name.trim()) {
      setError('Escribe un nombre para el ingreso (ej. Nómina).');
      return;
    }
    if (!form.account) {
      setError('Selecciona la cuenta donde caerá el ingreso.');
      return;
    }
    if (!(Number(form.amount) > 0)) {
      setError('El monto debe ser mayor que cero.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        account: Number(form.account),
        amount: Number(form.amount).toFixed(2),
        currency: form.currency,
        frequency: form.frequency,
        next_date: form.next_date || todayIso(),
        status: form.status,
      };
      if (form.id) await api.patch(`/transactions/recurring/${form.id}/`, payload);
      else await api.post('/transactions/recurring/', payload);
      setModal(false);
      notify(
        form.id ? 'Ingreso recurrente actualizado' : 'Ingreso recurrente creado: se registrará automáticamente',
        'success'
      );
      load(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (r) => {
    if (!window.confirm(`¿Eliminar «${r.name}»? Los ingresos ya registrados no se borran.`)) return;
    try {
      await api.delete(`/transactions/recurring/${r.id}/`);
      notify('Ingreso recurrente eliminado', 'success');
      load(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const toggle = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.post(`/transactions/recurring/${r.id}/toggle/`);
      notify(res.data.status === 'active' ? 'Ingreso reactivado' : 'Ingreso pausado', 'success');
      load(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.post(`/transactions/recurring/${r.id}/run/`);
      notify(res.data.detail || 'Ingreso registrado', 'success');
      load(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const selectedAccount = activeAccounts.find((a) => String(a.id) === String(form.account));

  return (
    <div className="app-page animate-fade-up recurring-page">
      <header className="app-page-head">
        <div>
          <h1>Recurrentes</h1>
          <p className="app-sub">
            Nómina y otros ingresos que siempre caen: se registran solos en tu cuenta y suman a tu saldo.
          </p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} aria-hidden="true" /> Nuevo ingreso recurrente
          </Button>
        </div>
      </header>

      <div className="stat-grid stat-grid--3">
        <div className="stat-card stat-card--mint">
          <div className="stat-card__top">
            <span className="stat-card__label">Ingresos activos</span>
            <span className="stat-card__icon" aria-hidden="true"><CalendarClock size={18} /></span>
          </div>
          <span className="stat-card__value">{activeList.length}</span>
          <span className="stat-card__sub">
            {list.length > activeList.length ? `${list.length - activeList.length} pausado(s)` : 'Se procesan automáticamente'}
          </span>
        </div>
        <div className="stat-card stat-card--primary">
          <div className="stat-card__top">
            <span className="stat-card__label">Estimado mensual</span>
            <span className="stat-card__icon" aria-hidden="true"><Banknote size={18} /></span>
          </div>
          {monthlyEstimate.length === 0 ? (
            <span className="stat-card__value">—</span>
          ) : (
            <div className="savings-totals">
              {monthlyEstimate.map(([currency, amount]) => (
                <span key={currency} className="stat-card__value" data-private>
                  {fmt(amount)} <small>{currency}</small>
                </span>
              ))}
            </div>
          )}
          <span className="stat-card__sub">Según la frecuencia de cada ingreso</span>
        </div>
        <div className="stat-card stat-card--violet">
          <div className="stat-card__top">
            <span className="stat-card__label">Próximo ingreso</span>
            <span className="stat-card__icon" aria-hidden="true"><CalendarDays size={18} /></span>
          </div>
          {nextIncome ? (
            <>
              <span className="stat-card__value" data-private>
                {fmt(nextIncome.amount)} <small>{nextIncome.currency}</small>
              </span>
              <span className="stat-card__sub">
                {nextIncome.name} · {formatDate(nextIncome.next_date)}
              </span>
            </>
          ) : (
            <>
              <span className="stat-card__value">—</span>
              <span className="stat-card__sub">Crea tu primer ingreso recurrente</span>
            </>
          )}
        </div>
      </div>

      {loading && list.length === 0 ? (
        <PageLoader text="Cargando ingresos recurrentes…" />
      ) : list.length === 0 ? (
        <div className="lb-panel">
          <EmptyState
            icon={CalendarClock}
            title="Sin ingresos recurrentes"
            text="Configura tu nómina, alquiler o cualquier ingreso fijo. Se sumará a la cuenta en cada fecha automáticamente."
            action={(
              <Button variant="primary" onClick={openCreate}>
                <Plus size={16} aria-hidden="true" /> Nuevo ingreso recurrente
              </Button>
            )}
          />
        </div>
      ) : (
        <div className="card-grid recurring-grid">
          {list.map((r, i) => {
            const days = daysUntil(r.next_date);
            const overdue = r.status === 'active' && days < 0;
            const busy = busyId === r.id;
            return (
              <article
                key={r.id}
                className="lb-panel entity-card recurring-card animate-fade-up"
                style={{ '--i': i }}
              >
                <div className="entity-card__top">
                  <span
                    className={`tile ${r.status === 'active' ? 'tile--mint' : 'tile--lemon'} recurring-card__tile`}
                    aria-hidden="true"
                  >
                    <CalendarClock size={18} />
                  </span>
                  <span className="row-actions">
                    <Badge tone={r.status === 'active' ? 'emerald' : 'amber'}>
                      {STATUS_LABEL[r.status] || r.status}
                    </Badge>
                    <Badge tone="sky">{FREQ_LABEL[r.frequency] || r.frequency}</Badge>
                  </span>
                </div>

                <div>
                  <h2 className="entity-card__title" title={r.name}>{r.name}</h2>
                  <p className="entity-card__note">{r.account_name || 'Cuenta'}</p>
                </div>

                <div className="recurring-card__amount">
                  <span className="entity-card__price lb-pos" data-private>
                    + {fmt(r.amount)} <span>{r.currency}</span>
                  </span>
                  <small className="lb-label">{FREQ_LABEL[r.frequency]?.toLowerCase()}</small>
                </div>

                <p className={`recurring-card__next ${overdue ? 'lb-neg' : ''}`}>
                  <CalendarDays size={14} aria-hidden="true" />
                  {r.status === 'active' ? (
                    <span>
                      Próximo: <b>{formatDate(r.next_date)}</b> · {relativeNext(r.next_date)}
                    </span>
                  ) : (
                    <span>Pausado · próxima fecha {formatDate(r.next_date)}</span>
                  )}
                </p>

                <div className="entity-card__actions recurring-card__actions">
                  {r.status === 'active' && (
                    <Button
                      variant="emerald"
                      size="sm"
                      loading={busy}
                      disabled={busy}
                      onClick={() => runNow(r)}
                      title="Registrar el próximo ingreso ahora"
                    >
                      <Banknote size={14} aria-hidden="true" /> Registrar ahora
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => toggle(r)}
                  >
                    {r.status === 'active'
                      ? <><Pause size={14} aria-hidden="true" /> Pausar</>
                      : <><Play size={14} aria-hidden="true" /> Activar</>}
                  </Button>
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    aria-label={`Editar ingreso recurrente: ${r.name}`}
                    title="Editar"
                    className="icon-btn"
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(r)}
                    aria-label={`Eliminar ingreso recurrente: ${r.name}`}
                    title="Eliminar"
                    className="icon-btn icon-btn--danger"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title={form.id ? 'Editar ingreso recurrente' : 'Nuevo ingreso recurrente'}
      >
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="form-grid">
          <Field label="Nombre">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="ej. Nómina, Alquiler, Bono"
              required
            />
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Monto">
              <Input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="350.00"
                required
              />
            </Field>
            <Field label="Frecuencia">
              <Select
                value={form.frequency}
                onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              >
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quincenal</option>
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
              </Select>
            </Field>
          </div>
          <Field
            label="Cuenta donde cae"
            hint={activeAccounts.length === 0
              ? 'No tienes cuentas activas. Crea una en Cuentas primero.'
              : 'El monto se sumará automáticamente al saldo de esta cuenta.'}
            className="app-field--full"
          >
            <Select
              value={form.account}
              onChange={(e) => changeAccount(e.target.value)}
              required
            >
              <option value="">Selecciona una cuenta</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency} {fmt(a.balance)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={form.id ? 'Próxima fecha' : 'Primera fecha'}
            hint={FREQ_LABEL[form.frequency] === 'Mensual'
              ? 'Se repite el mismo día de cada mes (ajustado al último día si el mes es más corto).'
              : 'Si la fecha ya pasó, se registrarán automáticamente las veces pendientes.'}
            className="app-field--full"
          >
            <Input
              type="date"
              value={form.next_date}
              onChange={(e) => setForm({ ...form, next_date: e.target.value })}
              required
            />
          </Field>
          {form.id && (
            <Field label="Estado">
              <Select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="active">Activo</option>
                <option value="paused">Pausado</option>
              </Select>
            </Field>
          )}
          {selectedAccount && (
            <p className="savings-move-note">
              <Banknote size={14} aria-hidden="true" />
              <span>
                {Number(form.amount) > 0 ? (
                  <>
                    Al llegar la fecha se creará un ingreso de <b>{form.currency} {fmt(form.amount)}</b> en{' '}
                    <b>{selectedAccount.name}</b> con la categoría «Ingresos recurrentes».
                  </>
                ) : (
                  <>
                    Al llegar la fecha se creará un ingreso automático en <b>{selectedAccount.name}</b> con la
                    categoría «Ingresos recurrentes».
                  </>
                )}
              </span>
            </p>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{form.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
