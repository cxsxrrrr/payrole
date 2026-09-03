import { useEffect, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, Select, Pager } from '../components/ui';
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

export default function Payments() {
  const [methods, setMethods] = useState([]);
  const [payments, setPayments] = useState([]);
  const [services, setServices] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [methodModal, setMethodModal] = useState(null);
  const [payModal, setPayModal] = useState(false);
  const [methodForm, setMethodForm] = useState(emptyMethod);
  const [payForm, setPayForm] = useState(emptyPayment);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flashId, setFlashId] = useState(null);

  const load = (p = page) =>
    Promise.all([
      api.get('/payments/payment-methods/').then((r) => setMethods(r.data.results || r.data)),
      api.get('/payments/payments/', { params: { page: p, status: statusFilter || undefined } }).then((r) => {
        setPayments(r.data.results || r.data);
        setCount(r.data.count ?? r.data.length);
      }),
      api.get('/services/services/').then((r) => setServices(r.data.results || r.data)),
    ]);

  useEffect(() => {
    load(page);
  }, [page, statusFilter]);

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
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const removeMethod = async (id) => {
    if (!confirm('¿Eliminar este método de pago?')) return;
    await api.delete(`/payments/payment-methods/${id}/`);
    load();
  };

  const openPay = () => {
    setPayForm({ ...emptyPayment, payment_method: methods.find((m) => m.is_default)?.id || methods[0]?.id || '' });
    setError('');
    setPayModal(true);
  };

  const savePayment = async () => {
    setSaving(true);
    setError('');
    try {
      await api.post('/payments/payments/', { ...payForm, service: payForm.service || null });
      setPayModal(false);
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
      await api.post(`/payments/payments/${p.id}/process/`);
      setFlashId(p.id);
      setTimeout(() => setFlashId(null), 1400);
      load();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const filtered = statusFilter ? payments.filter((p) => p.status === statusFilter) : payments;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Pagos</h1>
          <p className="text-sm text-mote mt-1">Tarjetas, PayPal y pagos centralizados a servicios</p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => openMethod()}><Plus size={16} /> Método</Button>
          <Button variant="primary" onClick={openPay}><Zap size={16} /> Nuevo pago</Button>
        </div>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {methods.map((m, i) => (
          <div key={m.id} className="glass p-5 shadow-lift animate-fade-up flex items-center gap-4" style={{ animationDelay: `${i * 50}ms` }}>
            <div className={`h-11 w-11 grid place-items-center rounded-xl border shrink-0 ${m.method_type === 'paypal' ? 'border-sky-400/25 bg-sky-500/10 text-sky-300' : 'border-violet-400/25 bg-violet-500/10 text-violet-300'}`}>
              <CreditCard size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink truncate flex items-center gap-2">
                {m.name}
                {m.is_default && <Badge tone="violet">default</Badge>}
              </p>
              <p className="text-xs text-faint mt-0.5">
                {methodLabel[m.method_type]} · {m.last_four ? `**** ${m.last_four}` : m.provider || '—'}
              </p>
            </div>
            <span className="flex gap-1">
              <button onClick={() => openMethod(m)} aria-label="Editar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-ink hover:bg-white/10 transition"><Pencil size={14} /></button>
              <button onClick={() => removeMethod(m.id)} aria-label="Eliminar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-rose-400 hover:bg-rose-500/10 transition"><Trash2 size={14} /></button>
            </span>
          </div>
        ))}
        {methods.length === 0 && (
          <div className="col-span-full glass">
            <EmptyState icon={CreditCard} title="Sin métodos de pago" text="Registra tu tarjeta o PayPal para pagar servicios desde aquí." action={<Button variant="primary" onClick={() => openMethod()}><Plus size={16} /> Añadir método</Button>} />
          </div>
        )}
      </section>

      <div className="flex rounded-xl border border-line overflow-hidden w-fit">
        {[['', 'Todos'], ['pending', 'Pendientes'], ['completed', 'Completados'], ['failed', 'Fallidos']].map(([v, label]) => (
          <button key={v} onClick={() => { setStatusFilter(v); setPage(1); }} aria-pressed={statusFilter === v} className={`h-10 px-4 text-sm font-medium transition ${statusFilter === v ? 'bg-violet-600/20 text-violet-200' : 'text-mote hover:text-ink bg-white/5'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="glass overflow-hidden shadow-lift">
        {filtered.length === 0 ? (
          <EmptyState icon={Zap} title="Sin pagos" text="Los pagos de servicios y manuales aparecerán aquí." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-faint border-b border-line">
                  <th className="px-6 py-4 font-semibold">Fecha</th>
                  <th className="px-6 py-4 font-semibold">Descripción</th>
                  <th className="px-6 py-4 font-semibold">Método</th>
                  <th className="px-6 py-4 font-semibold text-right">Monto</th>
                  <th className="px-6 py-4 font-semibold">Estado</th>
                  <th className="px-6 py-4 font-semibold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((p) => {
                  const busy = busyId === p.id;
                  const flash = flashId === p.id;
                  const tone = p.status === 'completed' ? 'emerald' : p.status === 'failed' ? 'rose' : p.status === 'processing' ? 'sky' : 'amber';
                  return (
                    <tr key={p.id} className={`hover:bg-white/5 transition ${flash ? 'pay-flash' : ''}`}>
                      <td className="px-6 py-4 text-mote whitespace-nowrap">{new Date(p.created_at).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}</td>
                      <td className="px-6 py-4 font-medium text-ink max-w-[320px] truncate">{p.description || p.service_name || '—'}</td>
                      <td className="px-6 py-4 text-mote">{p.payment_method_name}</td>
                      <td className="px-6 py-4 numeric text-right font-semibold text-ink whitespace-nowrap">{fmt(p.amount)} <span className="text-xs font-normal text-faint">{p.currency}</span></td>
                      <td className="px-6 py-4">
                        <Badge tone={tone}>
                          {p.status === 'completed' && <CheckCircle2 size={12} />}
                          {p.status === 'failed' && <XCircle size={12} />}
                          {p.status}
                        </Badge>
                      </td>
                      <td className="px-6 py-4">
                        {p.status === 'pending' && (
                          <Button variant="ghost" size="sm" loading={busy} disabled={busy} onClick={() => process(p)}>Procesar</Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="pagos" />
      </div>

      <Modal open={methodModal} onClose={() => setMethodModal(false)} title={methodForm.id ? 'Editar método' : 'Nuevo método de pago'}>
        <form onSubmit={(e) => { e.preventDefault(); saveMethod(); }} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select value={methodForm.method_type} onChange={(e) => setMethodForm({ ...methodForm, method_type: e.target.value })}>
                {Object.entries(methodLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Nombre">
              <Input value={methodForm.name} onChange={(e) => setMethodForm({ ...methodForm, name: e.target.value })} placeholder='ej. Visa 4242' required />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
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
          <label className="flex items-center gap-2.5 text-sm text-mote cursor-pointer select-none">
            <input type="checkbox" checked={methodForm.is_default} onChange={(e) => setMethodForm({ ...methodForm, is_default: e.target.checked })} className="h-4 w-4 accent-violet-500" />
            Usar como método por defecto
          </label>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setMethodModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{methodForm.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Nuevo pago">
        <form onSubmit={(e) => { e.preventDefault(); savePayment(); }} className="space-y-4">
          <Field label="Método">
            <Select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })} required>
              <option value="">Selecciona...</option>
              {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="Servicio" hint="Opcional">
            <Select value={payForm.service} onChange={(e) => setPayForm({ ...payForm, service: e.target.value })}>
              <option value="">Pago manual</option>
              {services.filter((s) => s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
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
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setPayModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>Crear pago</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
