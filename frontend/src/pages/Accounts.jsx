import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PageLoader, Select, Pager } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import { Landmark, Plus, Pencil, Trash2 } from 'lucide-react';

const emptyForm = { name: '', account_type: 'bank', currency: 'USD', balance: '' };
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
      id: a.id, name: a.name, account_type: a.account_type, currency: a.currency, balance: Number(a.balance),
    } : emptyForm);
    setError('');
    setModal(true);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      if (form.id) await api.patch(`/accounts/accounts/${form.id}/`, form);
      else await api.post('/accounts/accounts/', form);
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
          <p className="app-sub">Bolsillos, bancos y cripto — cada uno en su moneda</p>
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
                  <Badge tone={typeTone[a.account_type] || 'neutral'}>
                    {typeLabel[a.account_type] || a.account_type}
                  </Badge>
                </div>
                <div>
                  <h2 className="entity-card__title" title={a.name}>{a.name}</h2>
                  <p className="numeric account-balance" style={{ marginTop: '0.2rem' }}>
                    {fmt(a.balance)}{' '}
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--lb-muted)' }}>{a.currency}</span>
                  </p>
                </div>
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
                  text="Crea tu primera cuenta: banco, efectivo, cripto o PayPal."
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
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ej. Banco principal" required />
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
          <Field label="Balance">
            <Input type="number" step="any" value={form.balance} onChange={(e) => setForm({ ...form, balance: e.target.value })} required />
          </Field>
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
