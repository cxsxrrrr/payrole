import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getAllCached, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PanelLoader, Select, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import { CreditCard, Plus, Trash2, Pencil, Zap, CheckCircle2, XCircle } from 'lucide-react';

function fmt(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const emptyMethod = { method_type: 'card', name: '', provider: '', last_four: '', expiry_date: '', is_default: false };
const emptyPayment = { payment_method: '', service: '', amount: '', currency: 'USD', description: '' };
const PAGE_SIZE = 10;

const methodLabel = {
  card: 'Tarjeta', paypal: 'PayPal', bank: 'Banco', crypto: 'Crypto', cash: 'Efectivo', other: 'Otro',
};
const methodTone = {
  card: 'tile--violet', paypal: 'tile--pink', bank: 'tile--mint', crypto: 'tile--primary', cash: 'tile--mint', other: 'tile--violet',
};
const STATUS_LABEL = { pending: 'Pendiente', processing: 'Procesando', completed: 'Completado', failed: 'Fallido' };

export default function Payments() {
  const notify = useToast();
  const [methods, setMethods] = useState([]);
  const [allMethods, setAllMethods] = useState([]);
  const [methodsPage, setMethodsPage] = useState(1);
  const [methodsCount, setMethodsCount] = useState(0);
  const [payments, setPayments] = useState([]);
  const [services, setServices] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [methodModal, setMethodModal] = useState(false);
  const [payModal, setPayModal] = useState(false);
  const [methodForm, setMethodForm] = useState(emptyMethod);
  const [payForm, setPayForm] = useState(emptyPayment);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flashId, setFlashId] = useState(null);

  const reqRef = useRef(0);

  const load = useCallback(
    (p = page, mp = methodsPage, force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached('/payments/payment-methods/', { params: { page: mp } }, { ttl: 10000, force }),
        getCached('/payments/payments/', { params: { page: p, status: statusFilter || undefined } }, { ttl: 10000, force }),
        getAllCached('/payments/payment-methods/', {}, { ttl: 60000, force }),
        getAllCached('/services/services/', {}, { ttl: 60000, force }),
      ])
        .then(([methodsRes, paymentsRes, methodsAll, servicesList]) => {
          if (reqId !== reqRef.current) return;
          const methodData = methodsRes.data;
          setMethods(methodData.results || methodData);
          setMethodsCount(methodData.count ?? (methodData.results || methodData).length);
          setAllMethods(methodsAll);
          setPayments(paymentsRes.data.results || paymentsRes.data);
          setCount(paymentsRes.data.count ?? paymentsRes.data.length);
          setServices(servicesList);
        })
        .catch((err) => {
          if (reqId === reqRef.current) notify(errorMessage(err), 'danger');
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [page, methodsPage, statusFilter, notify]
  );

  useEffect(() => {
    load(page);
  }, [load, page]);

  useAutoRefresh(() => {
    load(page, methodsPage, true);
  }, 45000);

  const openMethod = (m) => {
    setMethodForm(m ? {
      id: m.id, method_type: m.method_type, name: m.name, provider: m.provider,
      last_four: m.last_four, expiry_date: m.expiry_date, is_default: m.is_default,
    } : emptyMethod);
    setError('');
    setMethodModal(true);
  };

  const saveMethod = async () => {
    setSaving(true);
    setError('');
    try {
      if (methodForm.id) await api.patch(`/payments/payment-methods/${methodForm.id}/`, methodForm);
      else await api.post('/payments/payment-methods/', methodForm);
      setMethodModal(false);
      notify(methodForm.id ? 'Método actualizado' : 'Método añadido', 'success');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const removeMethod = async (m) => {
    if (!window.confirm(`¿Eliminar el método de pago «${m.name}»?`)) return;
    try {
      await api.delete(`/payments/payment-methods/${m.id}/`);
      notify('Método eliminado', 'success');
      if (methods.length === 1 && methodsPage > 1) {
        setMethodsPage(methodsPage - 1);
      } else {
        load();
      }
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const openPay = () => {
    const source = allMethods.length ? allMethods : methods;
    setPayForm({ ...emptyPayment, payment_method: source.find((m) => m.is_default)?.id || source[0]?.id || '' });
    setError('');
    setPayModal(true);
  };

  const savePayment = async () => {
    setSaving(true);
    setError('');
    try {
      await api.post('/payments/payments/', { ...payForm, service: payForm.service || null });
      setPayModal(false);
      notify('Pago creado', 'success');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const process = async (p) => {
    setBusyId(p.id);
    try {
      const res = await api.post(`/payments/payments/${p.id}/process/`);
      setFlashId(p.id);
      setTimeout(() => setFlashId((cur) => (cur === p.id ? null : cur)), 1400);
      const failed = res.data?.status === 'failed';
      notify(failed ? 'El pago no se pudo procesar' : 'Pago procesado', failed ? 'danger' : 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const filtered = statusFilter ? payments.filter((p) => p.status === statusFilter) : payments;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const methodsPages = Math.max(1, Math.ceil(methodsCount / PAGE_SIZE));
  const methodsLoading = loading && methods.length === 0 && methodsCount === 0;

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Pagos</h1>
          <p className="app-sub">Tarjetas, PayPal y pagos centralizados a servicios</p>
        </div>
        <div className="app-actions">
          <Button variant="ghost" onClick={() => openMethod()}>
            <Plus size={16} aria-hidden="true" /> Método
          </Button>
          <Button variant="primary" onClick={openPay}>
            <Zap size={16} aria-hidden="true" /> Nuevo pago
          </Button>
        </div>
      </header>

      <section aria-label="Métodos de pago">
        {methodsLoading ? (
          <div className="lb-panel"><PanelLoader text="Cargando métodos de pago…" /></div>
        ) : (
          <div className="card-grid">
            {methods.map((m, i) => (
              <article key={m.id} className="lb-panel method-card animate-fade-up" style={{ '--i': i }}>
                <span className={`tile ${methodTone[m.method_type] || 'tile--violet'}`} aria-hidden="true">
                  <CreditCard size={19} />
                </span>
                <div className="list-row__body">
                  <p className="method-card__name">
                    <span>{m.name}</span>
                    {m.is_default && <Badge tone="amber">Por defecto</Badge>}
                  </p>
                  <p className="list-row__meta">
                    {methodLabel[m.method_type] || m.method_type} · {m.last_four ? `•••• ${m.last_four}` : m.provider || '—'}
                  </p>
                </div>
                <span className="row-actions">
                  <button
                    type="button"
                    onClick={() => openMethod(m)}
                    aria-label={`Editar método: ${m.name}`}
                    title="Editar"
                    className="icon-btn"
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeMethod(m)}
                    aria-label={`Eliminar método: ${m.name}`}
                    title="Eliminar"
                    className="icon-btn icon-btn--danger"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </span>
              </article>
            ))}
            {methods.length === 0 && (
              <div className="lb-panel" style={{ gridColumn: '1 / -1' }}>
                <EmptyState
                  icon={CreditCard}
                  title="Sin métodos de pago"
                  text="Registra tu tarjeta o PayPal para pagar servicios desde aquí."
                  action={
                    <Button variant="primary" onClick={() => openMethod()}>
                      <Plus size={16} aria-hidden="true" /> Añadir método
                    </Button>
                  }
                />
              </div>
            )}
          </div>
        )}
        <Pager
          className="app-pager--standalone"
          page={methodsPage}
          pages={methodsPages}
          count={methodsCount}
          onPage={setMethodsPage}
          itemLabel="métodos"
        />
      </section>

      <Segmented
        ariaLabel="Filtrar pagos por estado"
        value={statusFilter}
        onChange={(v) => { setStatusFilter(v); setPage(1); }}
        options={[
          { value: '', label: 'Todos' },
          { value: 'pending', label: 'Pendientes' },
          { value: 'completed', label: 'Completados' },
          { value: 'failed', label: 'Fallidos' },
        ]}
      />

      <div className="panel">
        {loading && payments.length === 0 ? (
          <PanelLoader text="Cargando pagos…" />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Zap} title="Sin pagos" text="Los pagos de servicios y manuales aparecerán aquí." />
        ) : (
          <>
          <p className="table-hint">Desliza horizontalmente para ver todas las columnas →</p>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 700 }}>
              <caption className="sr-only">Listado de pagos</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Método</th>
                  <th scope="col" className="th-right">Monto</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="th-right"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const busy = busyId === p.id;
                  const flash = flashId === p.id;
                  const tone = p.status === 'completed' ? 'emerald' : p.status === 'failed' ? 'rose' : p.status === 'processing' ? 'sky' : 'amber';
                  return (
                    <tr key={p.id} className={flash ? 'pay-flash' : undefined}>
                      <td className="cell-muted">
                        {new Date(p.created_at).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                      </td>
                      <td className="cell-truncate" title={p.description || p.service_name}>{p.description || p.service_name || '—'}</td>
                      <td className="cell-muted">{p.payment_method_name}</td>
                      <td className="cell-num" style={{ fontWeight: 800 }}>
                        {fmt(p.amount)} <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--lb-muted)' }}>{p.currency}</span>
                      </td>
                      <td>
                        <Badge tone={tone}>
                          {p.status === 'completed' && <CheckCircle2 size={12} aria-hidden="true" />}
                          {p.status === 'failed' && <XCircle size={12} aria-hidden="true" />}
                          {STATUS_LABEL[p.status] || p.status}
                        </Badge>
                      </td>
                      <td className="cell-actions">
                        {p.status === 'pending' && (
                          <Button
                            variant="emerald"
                            size="sm"
                            loading={busy}
                            disabled={busy}
                            onClick={() => process(p)}
                            aria-label={`Procesar pago: ${p.description || p.service_name || 'pago'}`}
                          >
                            Procesar
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {!(loading && payments.length === 0) && (
          <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="pagos" />
        )}
      </div>

      <Modal open={methodModal} onClose={() => setMethodModal(false)} title={methodForm.id ? 'Editar método' : 'Nuevo método de pago'}>
        <form onSubmit={(e) => { e.preventDefault(); saveMethod(); }} className="form-grid">
          <div className="form-grid form-grid--2">
            <Field label="Tipo">
              <Select value={methodForm.method_type} onChange={(e) => setMethodForm({ ...methodForm, method_type: e.target.value })}>
                {Object.entries(methodLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Nombre">
              <Input value={methodForm.name} onChange={(e) => setMethodForm({ ...methodForm, name: e.target.value })} placeholder="ej. Visa 4242" required />
            </Field>
          </div>
          <div className="form-grid form-grid--3">
            <Field label="Proveedor" hint="Opcional">
              <Input value={methodForm.provider} onChange={(e) => setMethodForm({ ...methodForm, provider: e.target.value })} placeholder="Visa" />
            </Field>
            <Field label="Últimos 4" hint="Opcional">
              <Input value={methodForm.last_four} onChange={(e) => setMethodForm({ ...methodForm, last_four: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="4242" inputMode="numeric" />
            </Field>
            <Field label="Vencimiento" hint="MM/AA">
              <Input value={methodForm.expiry_date} onChange={(e) => setMethodForm({ ...methodForm, expiry_date: e.target.value })} placeholder="11/27" />
            </Field>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={methodForm.is_default} onChange={(e) => setMethodForm({ ...methodForm, is_default: e.target.checked })} />
            Usar como método por defecto
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setMethodModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{methodForm.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Nuevo pago">
        <form onSubmit={(e) => { e.preventDefault(); savePayment(); }} className="form-grid">
          <Field label="Método">
            <Select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })} required>
              <option value="">Selecciona…</option>
              {(allMethods.length ? allMethods : methods).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="Servicio" hint="Opcional">
            <Select value={payForm.service} onChange={(e) => setPayForm({ ...payForm, service: e.target.value })}>
              <option value="">Pago manual</option>
              {services.filter((s) => s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Monto">
              <Input type="number" step="any" min="0" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
            </Field>
            <Field label="Moneda">
              <Select value={payForm.currency} onChange={(e) => setPayForm({ ...payForm, currency: e.target.value })}>
                {['USD', 'USDT', 'VES', 'BTC', 'EUR'].map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Descripción" hint="Opcional">
            <Input value={payForm.description} onChange={(e) => setPayForm({ ...payForm, description: e.target.value })} placeholder="ej. Pago manual" />
          </Field>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setPayModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>Crear pago</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
