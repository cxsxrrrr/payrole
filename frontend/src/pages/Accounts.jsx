import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PageLoader, Select, Pager } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import { Landmark, Plus, Pencil, Trash2 } from 'lucide-react';

const emptyForm = {
  name: '',
  account_type: 'bank',
  currency: 'USD',
  balance: '',
  provider: '',
  last_four: '',
  expiry_date: '',
  is_default: false,
};
const PAGE_SIZE = 10;
const typeLabel = {
  cash: 'Efectivo', bank: 'Banco', crypto: 'Crypto', paypal: 'PayPal', card: 'Tarjeta', other: 'Otro',
};
const typeTone = {
  cash: 'emerald', bank: 'sky', crypto: 'violet', paypal: 'sky', card: 'violet', other: 'neutral',
};

function fmt(v) { return Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); }

export default function Accounts() {
  const notify = useToast();
  const [list, setList] = useState([]);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const reqRef = useRef(0);

  const load = useCallback(
    (p = page, force = false) => {
      const reqId = ++reqRef.current;
      return getCached('/accounts/accounts/', { params: { page: p } }, { ttl: 10000, force })
        .then((r) => {
          if (reqId !== reqRef.current) return;
          setList(r.data.results || r.data);
          setCount(r.data.count ?? r.data.length);
        })
        .catch((err) => {
          if (reqId === reqRef.current) notify(errorMessage(err), 'danger');
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [page, notify]
  );

  useEffect(() => {
    load(page);
  }, [page, load]);

  useAutoRefresh(() => {
    load(page, true);
  }, 45000);

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  const openForm = (a) => {
    setForm(a ? {
      id: a.id,
      name: a.name,
      account_type: a.account_type,
      currency: a.currency,
      balance: Number(a.balance),
      provider: a.provider || '',
      last_four: a.last_four || '',
      expiry_date: a.expiry_date || '',
      is_default: Boolean(a.is_default),
    } : emptyForm);
    setError('');
    setModal(true);
  };

  const save = async () => {
    setError('');
    const lastFour = (form.last_four || '').trim();
    const expiry = (form.expiry_date || '').trim();
    if (lastFour && !/^\d{4}$/.test(lastFour)) {
      setError('Los últimos 4 dígitos deben ser exactamente 4 números.');
      return;
    }
    if (expiry && !/^\d{2}\/\d{2}$/.test(expiry)) {
      setError('Usa el formato MM/AA para el vencimiento.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        account_type: form.account_type,
        currency: form.currency,
        balance: form.balance,
        provider: (form.provider || '').trim(),
        last_four: lastFour,
        expiry_date: expiry,
        is_default: Boolean(form.is_default),
      };
      if (form.id) await api.patch(`/accounts/accounts/${form.id}/`, payload);
      else await api.post('/accounts/accounts/', payload);
      setModal(false);
      notify(form.id ? 'Cuenta actualizada' : 'Cuenta creada', 'success');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (a) => {
    if (!window.confirm(`¿Eliminar la cuenta «${a.name}»? Sus transacciones asociadas quedarán sin cuenta.`)) return;
    try {
      await api.delete(`/accounts/accounts/${a.id}/`);
      notify('Cuenta eliminada', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Cuentas</h1>
          <p className="app-sub">Bolsillos, bancos, tarjetas y cripto — cada uno en su moneda y listos para pagar</p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={() => openForm()}>
            <Plus size={16} aria-hidden="true" /> Nueva cuenta
          </Button>
        </div>
      </header>

      {loading && list.length === 0 ? (
        <PageLoader text="Cargando cuentas…" />
      ) : (
        <>
          <div className="card-grid">
            {list.map((a, i) => (
              <article key={a.id} className="lb-panel entity-card animate-fade-up" style={{ '--i': i }}>
                <div className="entity-card__top">
                  <span className="tile tile--violet" aria-hidden="true">
                    <Landmark size={18} />
                  </span>
                  <span className="row-actions">
                    {a.is_default && <Badge tone="amber">Predeterminada</Badge>}
                    <Badge tone={typeTone[a.account_type] || 'neutral'}>
                      {typeLabel[a.account_type] || a.account_type}
                    </Badge>
                  </span>
                </div>
                <div>
                  <h2 className="entity-card__title" title={a.name}>{a.name}</h2>
                  <p className="numeric account-balance" style={{ marginTop: '0.2rem' }}>
                    {fmt(a.balance)}{' '}
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--lb-muted)' }}>{a.currency}</span>
                  </p>
                </div>
                {(a.provider || a.last_four || a.expiry_date) && (
                  <p className="entity-card__meta">
                    <span>
                      {[a.provider, a.last_four ? `•••• ${a.last_four}` : null].filter(Boolean).join(' · ')}
                      {a.expiry_date ? `${a.provider || a.last_four ? ' · ' : ''}Vence ${a.expiry_date}` : ''}
                    </span>
                  </p>
                )}
                {(a.pending_in > 0 || a.pending_out > 0) && (
                  <div className="pending-row">
                    {a.pending_in > 0 && <Badge tone="amber">+{fmt(a.pending_in)} pendiente</Badge>}
                    {a.pending_out > 0 && <Badge tone="rose">−{fmt(a.pending_out)} pendiente</Badge>}
                  </div>
                )}
                <p className="entity-card__note">El saldo cambia con cada movimiento al instante.</p>
                <div className="entity-card__actions">
                  <button
                    type="button"
                    onClick={() => openForm(a)}
                    aria-label={`Editar cuenta: ${a.name}`}
                    title="Editar"
                    className="icon-btn"
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(a)}
                    aria-label={`Eliminar cuenta: ${a.name}`}
                    title="Eliminar"
                    className="icon-btn icon-btn--danger"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
            {list.length === 0 && (
              <div className="lb-panel" style={{ gridColumn: '1 / -1' }}>
                <EmptyState
                  icon={Landmark}
                  title="Sin cuentas"
                  text="Crea tu primera cuenta: banco, efectivo, tarjeta, cripto o PayPal. También sirve para pagar servicios y pagos manuales."
                  action={
                    <Button variant="primary" onClick={() => openForm()}>
                      <Plus size={16} aria-hidden="true" /> Nueva cuenta
                    </Button>
                  }
                />
              </div>
            )}
          </div>
          <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="cuentas" />
        </>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title={form.id ? 'Editar cuenta' : 'Nueva cuenta'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="form-grid">
          <Field label="Nombre">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ej. Banco principal, Visa 4242…" required maxLength={100} />
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Tipo">
              <Select value={form.account_type} onChange={(e) => setForm({ ...form, account_type: e.target.value })}>
                {Object.entries(typeLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Moneda">
              <Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {['USD', 'USDT', 'VES', 'BTC', 'EUR'].map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <div className="form-grid form-grid--2">
            <Field label="Balance">
              <Input type="number" step="any" value={form.balance} onChange={(e) => setForm({ ...form, balance: e.target.value })} placeholder="0,00" required />
            </Field>
            <Field label="Proveedor" hint="Opcional (Visa, PayPal, Facebank, Zinli, Binance…)">
              <Input value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} placeholder="ej. Visa, Facebank, Binance" maxLength={100} />
            </Field>
          </div>
          <div className="form-grid form-grid--2">
            <Field label="Últimos 4" hint="Opcional (tarjetas)">
              <Input
                value={form.last_four}
                onChange={(e) => setForm({ ...form, last_four: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                placeholder="4242"
                inputMode="numeric"
              />
            </Field>
            <Field label="Vencimiento" hint="Opcional (MM/AA)">
              <Input value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} placeholder="11/27" maxLength={5} />
            </Field>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={Boolean(form.is_default)} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} />
            Usar como cuenta predeterminada para pagos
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
