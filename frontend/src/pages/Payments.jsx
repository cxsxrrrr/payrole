import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getAllCached, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PanelLoader, Select, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import { Plus, Zap, CheckCircle2, XCircle } from 'lucide-react';

function fmt(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const emptyPayment = { account: '', service: '', amount: '', currency: 'USD', description: '' };
const PAGE_SIZE = 10;

const STATUS_LABEL = { pending: 'Pendiente', processing: 'Procesando', completed: 'Completado', failed: 'Fallido' };

export default function Payments() {
  const notify = useToast();
  const [accounts, setAccounts] = useState([]);
  const [payments, setPayments] = useState([]);
  const [services, setServices] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [payModal, setPayModal] = useState(false);
  const [payForm, setPayForm] = useState(emptyPayment);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flashId, setFlashId] = useState(null);

  const activeAccounts = accounts.filter((a) => a.is_active !== false);
  const reqRef = useRef(0);

  const load = useCallback(
    (p = page, force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached('/payments/payments/', { params: { page: p, status: statusFilter || undefined } }, { ttl: 10000, force }),
        getAllCached('/accounts/accounts/', {}, { ttl: 60000, force }),
        getAllCached('/services/services/', {}, { ttl: 60000, force }),
      ])
        .then(([paymentsRes, accountsList, servicesList]) => {
          if (reqId !== reqRef.current) return;
          setAccounts(accountsList);
          setServices(servicesList);
          setPayments(paymentsRes.data.results || paymentsRes.data);
          setCount(paymentsRes.data.count ?? paymentsRes.data.length);
        })
        .catch((err) => {
          if (reqId === reqRef.current) notify(errorMessage(err), 'danger');
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [page, statusFilter, notify]
  );

  useEffect(() => {
    load(page);
  }, [load, page]);

  useAutoRefresh(() => {
    load(page, true);
  }, 45000);

  const openPay = () => {
    const preferred = activeAccounts.find((a) => a.is_default)
      || activeAccounts.find((a) => a.currency === 'USD')
      || activeAccounts[0];
    setPayForm({
      ...emptyPayment,
      account: preferred ? preferred.id : '',
      currency: preferred?.currency || 'USD',
    });
    setError('');
    setPayModal(true);
  };

  const changeAccount = (value) => {
    const account = accounts.find((a) => String(a.id) === String(value));
    setPayForm((prev) => ({
      ...prev,
      account: value,
      currency: account?.currency || prev.currency,
    }));
  };

  const savePayment = async () => {
    setError('');
    if (!payForm.account) {
      setError('Selecciona una cuenta para el pago.');
      return;
    }
    if (!(Number(payForm.amount) > 0)) {
      setError('El monto del pago debe ser mayor que cero.');
      return;
    }
    setSaving(true);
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

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Pagos</h1>
          <p className="app-sub">Pagos a servicios y pagos manuales desde tus cuentas</p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openPay}>
            <Plus size={16} aria-hidden="true" /> Nuevo pago
          </Button>
        </div>
      </header>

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
          <p className="table-hint">Desliza para ver más columnas →</p>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 700 }}>
              <caption className="sr-only">Listado de pagos</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Cuenta</th>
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
                      <td className="cell-muted">{p.account_name || '—'}</td>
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

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Nuevo pago">
        <form onSubmit={(e) => { e.preventDefault(); savePayment(); }} className="form-grid">
          <Field
            label="Cuenta"
            hint={activeAccounts.length ? 'Se usa la moneda de la cuenta seleccionada.' : 'No tienes cuentas activas. Crea una en la sección Cuentas.'}
          >
            <Select value={payForm.account} onChange={(e) => changeAccount(e.target.value)} required>
              {activeAccounts.length === 0 && <option value="">Sin cuentas disponibles</option>}
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency}){a.is_default ? ' · predeterminada' : ''}
                </option>
              ))}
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
              <Input type="number" step="0.01" min="0.01" inputMode="decimal" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} placeholder="0,00" required />
            </Field>
            <Field label="Moneda">
              <Input value={payForm.currency} readOnly disabled aria-label="Moneda de la cuenta seleccionada" placeholder="Moneda" />
            </Field>
          </div>
          <Field label="Descripción" hint="Opcional">
            <Input value={payForm.description} onChange={(e) => setPayForm({ ...payForm, description: e.target.value })} placeholder="ej. Pago manual" />
          </Field>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setPayModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving} disabled={!activeAccounts.length}>Crear pago</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
