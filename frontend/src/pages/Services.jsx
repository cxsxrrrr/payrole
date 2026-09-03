import { useEffect, useMemo, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, Select, Textarea, Pager } from '../components/ui';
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
  payment_method: '',
  status: 'active',
};
const PAGE_SIZE = 10;

const cycleLabel = {
  daily: 'Diario', weekly: 'Semanal', monthly: 'Mensual', yearly: 'Anual', one_time: 'Una vez',
};

export default function Services() {
  const [list, setList] = useState([]);
  const [methods, setMethods] = useState([]);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flashId, setFlashId] = useState(null);

  const load = (p = page) =>
    Promise.all([
      api.get('/services/services/', { params: { page: p, status: filter || undefined } }).then((r) => {
        setList(r.data.results || r.data);
        setCount(r.data.count ?? r.data.length);
      }),
      api.get('/payments/payment-methods/').then((r) => setMethods(r.data.results || r.data)),
    ]);

  useEffect(() => {
    load(page);
  }, [page, filter]);

  const openCreate = () => {
    setForm({ ...emptyForm, next_payment_date: new Date().toISOString().slice(0, 10) });
    setError('');
    setModal('form');
  };

  const openEdit = (s) => {
    setForm({
      id: s.id, name: s.name, description: s.description, amount: Number(s.amount),
      currency: s.currency, billing_cycle: s.billing_cycle,
      next_payment_date: s.next_payment_date, payment_method: s.payment_method || '',
      status: s.status,
    });
    setError('');
    setModal('form');
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, payment_method: form.payment_method || null };
      if (form.id) await api.patch(`/services/services/${form.id}/`, payload);
      else await api.post('/services/services/', payload);
      setModal(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('¿Eliminar este servicio?')) return;
    await api.delete(`/services/services/${id}/`);
    load();
  };

  const pay = async (s) => {
    setBusyId(s.id);
    try {
      const res = await api.post(`/services/services/${s.id}/pay/`);
      setFlashId(s.id);
      setTimeout(() => setFlashId(null), 1400);
      load();
      if (res.data.status === 'failed') alert('El proveedor simuló un error. Reintenta.');
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const toggleStatus = async (s) => {
    const next = s.status === 'active' ? 'paused' : 'active';
    await api.patch(`/services/services/${s.id}/`, { status: next });
    load();
  };

  const filtered = useMemo(() => list, [list]);
  const total = list.filter((s) => s.status === 'active').reduce((a, s) => a + Number(s.amount), 0);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Servicios</h1>
          <p className="text-sm text-mote mt-1">{list.filter((s) => s.status === 'active').length} activos · gasto mensual aprox. <span className="numeric text-violet-300 font-semibold">${fmt(total)}</span></p>
        </div>
        <Button variant="primary" onClick={openCreate}><Plus size={16} /> Añadir servicio</Button>
      </header>

      <div className="flex rounded-xl border border-line overflow-hidden w-fit">
        {[['', 'Todos'], ['active', 'Activos'], ['paused', 'Pausados'], ['cancelled', 'Cancelados']].map(([v, label]) => (
          <button key={v} onClick={() => { setFilter(v); setPage(1); }} aria-pressed={filter === v} className={`h-10 px-4 text-sm font-medium transition ${filter === v ? 'bg-violet-600/20 text-violet-200' : 'text-mote hover:text-ink bg-white/5'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((s, i) => {
          const busy = busyId === s.id;
          const flash = flashId === s.id;
          const tone = s.status === 'active' ? 'emerald' : s.status === 'paused' ? 'amber' : 'neutral';
          return (
            <div key={s.id} className={`glass p-5 shadow-lift flex flex-col gap-4 animate-fade-up ${flash ? 'pay-flash' : ''}`} style={{ animationDelay: `${i * 50}ms` }}>
              <div className="flex items-start justify-between gap-3">
                <div className="h-10 w-10 grid place-items-center rounded-xl border border-violet-400/25 bg-violet-500/10 text-violet-300 shrink-0">
                  <Wallet size={18} />
                </div>
                <Badge tone={tone}>{s.status}</Badge>
              </div>
              <div className="min-h-0">
                <h3 className="font-display font-semibold text-lg text-ink leading-tight">{s.name}</h3>
                <p className="text-xs text-faint mt-1 truncate">{s.description || 'Sin descripción'}</p>
              </div>
              <div>
                <p className="numeric text-2xl font-semibold text-ink">${fmt(s.amount)} <span className="text-xs text-mote font-normal">{s.currency}</span></p>
                <p className="text-xs text-mote mt-1.5 space-y-0.5">
                  <span className="block">{cycleLabel[s.billing_cycle]} · {s.payment_method_name || 'sin método'}</span>
                  <span className="block text-faint">Próximo: {new Date(s.next_payment_date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                {s.status === 'active' && (
                  <Button variant="emerald" size="sm" className="flex-1" loading={busy} disabled={busy || flash} onClick={() => pay(s)}>
                    {flash ? <><Check size={14} /> Pagado</> : <><Banknote size={14} /> Pagar ahora</>}
                  </Button>
                )}
                <button onClick={() => toggleStatus(s)} aria-label={s.status === 'active' ? 'Pausar' : 'Reanudar'} title={s.status === 'active' ? 'Pausar' : 'Reanudar'} className="h-8 w-8 grid place-items-center rounded-lg border border-line text-mote hover:text-amber-300 hover:bg-amber-400/10 transition">
                  {s.status === 'active' ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button onClick={() => openEdit(s)} aria-label="Editar" className="h-8 w-8 grid place-items-center rounded-lg border border-line text-mote hover:text-ink hover:bg-white/10 transition"><Pencil size={14} /></button>
                <button onClick={() => remove(s.id)} aria-label="Eliminar" className="h-8 w-8 grid place-items-center rounded-lg border border-line text-mote hover:text-rose-400 hover:bg-rose-500/10 transition"><Trash2 size={14} /></button>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="col-span-full glass">
            <EmptyState icon={Wallet} title="Sin servicios" text="Añade tus suscripciones para controlarlas y pagarlas desde aquí." action={<Button variant="primary" onClick={openCreate}><Plus size={16} /> Añadir servicio</Button>} />
          </div>
        )}
      </div>
      <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="servicios" />

      <Modal open={modal} onClose={() => setModal(null)} title={form.id ? 'Editar servicio' : 'Añadir servicio'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
          <Field label="Nombre">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ej. Netflix" required />
          </Field>
          <Field label="Descripción" hint="Opcional">
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Monto">
              <Input type="number" step="any" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
            </Field>
            <Field label="Moneda">
              <Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {['USD', 'USDT', 'VES', 'BTC', 'EUR'].map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ciclo">
              <Select value={form.billing_cycle} onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}>
                {Object.entries(cycleLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Próximo pago">
              <Input type="date" value={form.next_payment_date} onChange={(e) => setForm({ ...form, next_payment_date: e.target.value })} required />
            </Field>
          </div>
          <Field label="Método de pago" hint="Opcional">
            <Select value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
              <option value="">Sin asignar</option>
              {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModal(null)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{form.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
