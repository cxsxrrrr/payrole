import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getAllCached, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PageLoader, Select, Textarea, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import { Plus, Wallet, Pencil, Trash2, Banknote, Pause, Play, Check } from 'lucide-react';

function fmt(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const emptyForm = {
  name: '',
  description: '',
  amount: '',
  currency: 'USD',
  billing_cycle: 'monthly',
  next_payment_date: new Date().toISOString().slice(0, 10),
  account: '',
  status: 'active',
  pay_in_bolivares: false,
  rate_source: 'bcv_usd',
  auto_pay: true,
};

const VES_PAYABLE = ['USD', 'USDT', 'EUR'];
const BOLIVARES_FUNDING = ['VES', 'USD', 'USDT'];
const CYCLE_FACTOR = { daily: 30, weekly: 52 / 12, monthly: 1, yearly: 1 / 12, one_time: 0 };
const RATE_LABEL = { bcv_usd: 'BCV Dólar', bcv_eur: 'BCV Euro', binance: 'Binance' };
const PAGE_SIZE = 10;

const cycleLabel = {
  daily: 'Diario', weekly: 'Semanal', monthly: 'Mensual', yearly: 'Anual', one_time: 'Una vez',
};
const STATUS_LABEL = { active: 'Activo', paused: 'Pausado', cancelled: 'Cancelado' };
const STATUS_TONE = { active: 'emerald', paused: 'amber', cancelled: 'neutral' };

export default function Services() {
  const notify = useToast();
  const [list, setList] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flashId, setFlashId] = useState(null);

  const reqRef = useRef(0);

  const load = useCallback(
    (p = page, force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached('/services/services/', { params: { page: p, status: filter || undefined } }, { ttl: 10000, force }),
        getAllCached('/accounts/accounts/', {}, { ttl: 60000, force }),
      ])
        .then(([listRes, accountsList]) => {
          if (reqId !== reqRef.current) return;
          setList(listRes.data.results || listRes.data);
          setCount(listRes.data.count ?? listRes.data.length);
          setAccounts(accountsList);
        })
        .catch((err) => {
          if (reqId === reqRef.current) notify(errorMessage(err), 'danger');
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [page, filter, notify]
  );

  useEffect(() => {
    load(page);
  }, [page, filter, load]);

  useAutoRefresh(() => {
    load(page, true);
  }, 45000);

  const compatibleAccounts = (currency, payInBolivares = false) => {
    let rows;
    if (currency === 'VES') {
      rows = accounts.filter((a) => a.is_active !== false && a.currency === 'VES');
    } else if (payInBolivares) {
      rows = accounts.filter((a) => a.is_active !== false && BOLIVARES_FUNDING.includes(a.currency));
    } else {
      rows = accounts.filter((a) => a.is_active !== false && a.currency === currency);
    }
    return [...rows].sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));
  };

  const preferredCompatibleAccount = (currency, payInBolivares = false) => {
    const candidates = compatibleAccounts(currency, payInBolivares);
    return candidates.find((a) => a.is_default) || candidates[0] || null;
  };

  const openCreate = () => {
    const activeAccounts = accounts.filter((a) => a.is_active !== false);
    const defaultAccount = activeAccounts.find((a) => a.is_default) || activeAccounts[0] || null;
    const currency = defaultAccount?.currency || 'USD';
    const account = preferredCompatibleAccount(currency, false) || defaultAccount;
    setForm({
      ...emptyForm,
      currency,
      pay_in_bolivares: false,
      account: account ? String(account.id) : '',
      next_payment_date: new Date().toISOString().slice(0, 10),
    });
    setError('');
    setModal(true);
  };

  const openEdit = (s) => {
    setForm({
      id: s.id, name: s.name, description: s.description, amount: Number(s.amount),
      currency: s.currency, billing_cycle: s.billing_cycle,
      next_payment_date: s.next_payment_date, account: s.account || '',
      status: s.status,
      pay_in_bolivares: Boolean(s.pay_in_bolivares),
      rate_source: s.rate_source || 'bcv_usd',
      auto_pay: s.auto_pay !== false,
    });
    setError('');
    setModal(true);
  };

  const save = async () => {
    setError('');
    if (!form.name.trim()) {
      setError('El nombre del servicio es obligatorio.');
      return;
    }
    if (!(Number(form.amount) > 0)) {
      setError('El monto del servicio debe ser mayor que cero.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        account: form.account || null,
        pay_in_bolivares: VES_PAYABLE.includes(form.currency) && Boolean(form.pay_in_bolivares),
        auto_pay: Boolean(form.auto_pay),
      };
      if (form.id) await api.patch(`/services/services/${form.id}/`, payload);
      else await api.post('/services/services/', payload);
      setModal(false);
      notify(form.id ? 'Servicio actualizado' : 'Servicio creado', 'success');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (s) => {
    if (!window.confirm(`¿Eliminar el servicio «${s.name}»?`)) return;
    try {
      await api.delete(`/services/services/${s.id}/`);
      notify('Servicio eliminado', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const pay = async (s) => {
    setBusyId(s.id);
    try {
      const res = await api.post(`/services/services/${s.id}/pay/`);
      setFlashId(s.id);
      setTimeout(() => setFlashId((cur) => (cur === s.id ? null : cur)), 1400);
      load();
      if (res.data.status === 'failed') notify('El proveedor simuló un error. Reintenta.', 'danger');
      else notify(`${s.name} pagado`, 'success');
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const toggleStatus = async (s) => {
    const next = s.status === 'active' ? 'paused' : 'active';
    try {
      await api.patch(`/services/services/${s.id}/`, { status: next });
      notify(next === 'active' ? `${s.name} reanudado` : `${s.name} pausado`, 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const activeServices = list.filter((s) => s.status === 'active');
  const activeCount = activeServices.length;
  const monthlyByCurrency = activeServices.reduce((map, s) => {
    const value = Number(s.amount) * (CYCLE_FACTOR[s.billing_cycle] || 0);
    map[s.currency] = (map[s.currency] || 0) + value;
    return map;
  }, {});
  const monthlyLabel = Object.entries(monthlyByCurrency)
    .filter(([, value]) => value > 0)
    .map(([currency, value]) => `${currency} ${fmt(value)}`)
    .join(' · ');
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const accountsForCurrency = compatibleAccounts(form.currency, form.pay_in_bolivares);
  const changeCurrency = (currency) => {
    setForm((prev) => {
      const payInBolivares = VES_PAYABLE.includes(currency) ? prev.pay_in_bolivares : false;
      const stillValid = compatibleAccounts(currency, payInBolivares).some(
        (a) => String(a.id) === String(prev.account)
      );
      if (stillValid) return { ...prev, currency, pay_in_bolivares: payInBolivares };
      const fallback = preferredCompatibleAccount(currency, payInBolivares);
      return {
        ...prev,
        currency,
        pay_in_bolivares: payInBolivares,
        account: fallback ? String(fallback.id) : '',
      };
    });
  };
  const togglePayInBolivares = (checked) => {
    setForm((prev) => {
      const stillValid = compatibleAccounts(prev.currency, checked).some(
        (a) => String(a.id) === String(prev.account)
      );
      const fallback = preferredCompatibleAccount(prev.currency, checked);
      return {
        ...prev,
        pay_in_bolivares: checked,
        account: stillValid ? prev.account : (fallback ? String(fallback.id) : ''),
      };
    });
  };

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Servicios</h1>
          <p className="app-sub">
            {activeCount} activos{monthlyLabel ? ` · egreso mensual aprox. ${monthlyLabel}` : ' · sin servicios activos'}
          </p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} aria-hidden="true" /> Añadir servicio
          </Button>
        </div>
      </header>

      <Segmented
        ariaLabel="Filtrar servicios por estado"
        value={filter}
        onChange={(v) => { setFilter(v); setPage(1); }}
        options={[
          { value: '', label: 'Todos' },
          { value: 'active', label: 'Activos' },
          { value: 'paused', label: 'Pausados' },
          { value: 'cancelled', label: 'Cancelados' },
        ]}
      />

      {loading && list.length === 0 ? (
        <PageLoader text="Cargando servicios…" />
      ) : (
        <>
          <div className="card-grid">
            {list.map((s, i) => {
              const busy = busyId === s.id;
              const flash = flashId === s.id;
              return (
                <article
                  key={s.id}
                  className={`lb-panel entity-card animate-fade-up ${flash ? 'pay-flash' : ''}`}
                  style={{ '--i': i }}
                >
                  <div className="entity-card__top">
                    <span className="tile tile--violet" aria-hidden="true">
                      <Wallet size={18} />
                    </span>
                    <span className="row-actions">
                      {s.status === 'active' && s.auto_pay && <Badge tone="emerald">Auto</Badge>}
                      <Badge tone={STATUS_TONE[s.status] || 'neutral'}>{STATUS_LABEL[s.status] || s.status}</Badge>
                    </span>
                  </div>
                  <div>
                    <h2 className="entity-card__title">{s.name}</h2>
                    <p className="entity-card__note" style={{ marginTop: '0.2rem' }} title={s.description}>
                      {s.description || 'Sin descripción'}
                    </p>
                  </div>
                  <div>
                    <p className="numeric entity-card__price">
                      {fmt(s.amount)} <span>{s.currency}</span>
                    </p>
                    <p className="entity-card__meta" style={{ marginTop: '0.35rem' }}>
                      <span>
                        <strong>{cycleLabel[s.billing_cycle]}</strong> · {s.account_name || 'sin cuenta asignada'}
                      </span>
                      {s.pay_in_bolivares && s.currency !== 'VES' && (
                        <span>
                          Pago en Bs · tasa {s.rate_source_display || RATE_LABEL[s.rate_source] || 'BCV Dólar'}
                          {s.account_currency && s.account_currency !== 'VES'
                            ? ` · se cobra en ${s.account_currency}`
                            : ''}
                        </span>
                      )}
                      <span>
                        {s.auto_pay
                          ? 'Se cobra automáticamente el día de pago'
                          : 'Cobro manual (auto desactivado)'}
                      </span>
                      <span>
                        Próximo pago:{' '}
                        {new Date(s.next_payment_date + 'T00:00:00').toLocaleDateString('es-VE', {
                          day: 'numeric', month: 'short', year: 'numeric',
                        })}
                      </span>
                    </p>
                  </div>
                  <div className="entity-card__actions entity-card__actions--pay">
                    {s.status === 'active' && (
                      <Button
                        variant="emerald"
                        size="sm"
                        className="grow"
                        loading={busy}
                        disabled={busy || flash}
                        onClick={() => pay(s)}
                        aria-label={`Pagar ahora: ${s.name}`}
                      >
                        {flash ? <><Check size={14} aria-hidden="true" /> Pagado</> : <><Banknote size={14} aria-hidden="true" /> Pagar ahora</>}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleStatus(s)}
                      aria-label={s.status === 'active' ? `Pausar ${s.name}` : `Reanudar ${s.name}`}
                      title={s.status === 'active' ? 'Pausar' : 'Reanudar'}
                      className="icon-btn"
                    >
                      {s.status === 'active' ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      aria-label={`Editar ${s.name}`}
                      title="Editar"
                      className="icon-btn"
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(s)}
                      aria-label={`Eliminar ${s.name}`}
                      title="Eliminar"
                      className="icon-btn icon-btn--danger"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
            {list.length === 0 && (
              <div className="lb-panel" style={{ gridColumn: '1 / -1' }}>
                <EmptyState
                  icon={Wallet}
                  title={filter ? 'Sin resultados' : 'Sin servicios'}
                  text={filter ? 'No hay servicios con este estado.' : 'Añade tus suscripciones para controlarlas y pagarlas desde aquí.'}
                  action={!filter && (
                    <Button variant="primary" onClick={openCreate}>
                      <Plus size={16} aria-hidden="true" /> Añadir servicio
                    </Button>
                  )}
                />
              </div>
            )}
          </div>
          <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="servicios" />
        </>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title={form.id ? 'Editar servicio' : 'Añadir servicio'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="form-grid">
          <Field label="Nombre">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ej. Netflix" required />
          </Field>
          <Field label="Descripción" hint="Opcional">
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="ej. Suscripción mensual" />
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Monto">
              <Input type="number" step="0.01" min="0.01" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0,00" required />
            </Field>
            <Field label="Moneda">
              <Select value={form.currency} onChange={(e) => changeCurrency(e.target.value)}>
                {['USD', 'USDT', 'VES', 'BTC', 'EUR'].map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <div className="form-grid form-grid--2">
            <Field label="Ciclo" className="app-field--full">
              <Select value={form.billing_cycle} onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}>
                {Object.entries(cycleLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Próximo pago" className="app-field--full">
              <Input type="date" value={form.next_payment_date} onChange={(e) => setForm({ ...form, next_payment_date: e.target.value })} required />
            </Field>
          </div>
          {VES_PAYABLE.includes(form.currency) && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(form.pay_in_bolivares)}
                onChange={(e) => togglePayInBolivares(e.target.checked)}
              />
              Pagar en bolívares (convertir con tasa; cuenta VES o USD/USDT)
            </label>
          )}
          <Field
            label="Cuenta para pagar"
            hint={accountsForCurrency.length
              ? (form.currency === 'VES'
                ? 'Se usará una cuenta en VES (bolívares).'
                : form.pay_in_bolivares
                  ? 'Puedes usar una cuenta VES (resta bolívares) o USD/USDT (convierte tus dólares a bolívares con la tasa).'
                  : `Se usará una cuenta en ${form.currency} para pagar directamente, sin convertir.`)
              : `No tienes cuentas compatibles en ${
                form.currency === 'VES'
                  ? 'VES'
                  : form.pay_in_bolivares
                    ? 'VES, USD o USDT'
                    : form.currency
              }; créala en Cuentas.`}
          >
            <Select value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })}>
              <option value="">Sin asignar (usar predeterminada)</option>
              {accountsForCurrency.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency} {fmt(a.balance)}){a.is_default ? ' · predeterminada' : ''}
                </option>
              ))}
            </Select>
          </Field>
          {VES_PAYABLE.includes(form.currency) && form.pay_in_bolivares && (
            <Field
              label="Tasa para pagar en bolívares"
              hint={`Se usará la tasa ${RATE_LABEL[form.rate_source]} para convertir ${form.currency} a bolívares al cobrar.`}
              className="app-field--full"
            >
              <Select
                value={form.rate_source}
                onChange={(e) => setForm({ ...form, rate_source: e.target.value })}
              >
                <option value="bcv_usd">BCV Dólar (Bs/USD)</option>
                <option value="bcv_eur">BCV Euro (Bs/EUR)</option>
                <option value="binance">Binance P2P (Bs/USDT)</option>
              </Select>
            </Field>
          )}
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(form.auto_pay)}
              onChange={(e) => setForm({ ...form, auto_pay: e.target.checked })}
            />
            Cobrar automáticamente el día de pago (resta del saldo)
          </label>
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
