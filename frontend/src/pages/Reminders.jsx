import { useEffect, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, Select, Textarea, Pager } from '../components/ui';
import { Bell, Plus, Check, Clock3, Pencil, Trash2, BellRing, Mail } from 'lucide-react';

const emptyForm = {
  title: '',
  message: '',
  due_date: new Date().toISOString().slice(0, 16),
  frequency: 'once',
  service: '',
  status: 'pending',
};
const PAGE_SIZE = 10;

export default function Reminders() {
  const [list, setList] = useState([]);
  const [services, setServices] = useState([]);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = (p = page) =>
    Promise.all([
      api.get('/reminders/reminders/', { params: { page: p, status: filter || undefined } }).then((r) => {
        setList(r.data.results || r.data);
        setCount(r.data.count ?? r.data.length);
      }),
      api.get('/services/services/').then((r) => setServices(r.data.results || r.data)),
    ]);

  useEffect(() => {
    load(page);
  }, [page, filter]);

  const openCreate = () => {
    setForm({ ...emptyForm, due_date: new Date().toISOString().slice(0, 16) });
    setError('');
    setModal(true);
  };

  const openEdit = (r) => {
    setForm({
      id: r.id, title: r.title, message: r.message, due_date: r.due_date.slice(0, 16),
      frequency: r.frequency, service: r.service || '', status: r.status,
    });
    setError('');
    setModal(true);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, service: form.service || null };
      if (form.id) await api.patch(`/reminders/reminders/${form.id}/`, payload);
      else await api.post('/reminders/reminders/', payload);
      setModal(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('¿Eliminar este recordatorio?')) return;
    await api.delete(`/reminders/reminders/${id}/`);
    load();
  };

  const act = async (id, action) => {
    setBusyId(id);
    try {
      await api.post(`/reminders/reminders/${id}/${action}/`);
      load();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const sendEmail = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.post(`/reminders/reminders/${r.id}/send-email/`);
      alert(res.data.detail || 'Enviado.');
      load();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const filtered = filter ? list.filter((r) => r.status === filter) : list;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Recordatorios</h1>
          <p className="text-sm text-mote mt-1">Los servicios activos generan recordatorios automáticos</p>
        </div>
        <Button variant="primary" onClick={openCreate}><Plus size={16} /> Nuevo recordatorio</Button>
      </header>

      <div className="flex rounded-xl border border-line overflow-hidden w-fit">
        {[['', 'Todos'], ['pending', 'Pendientes'], ['sent', 'Enviados'], ['dismissed', 'Descartados']].map(([v, label]) => (
          <button key={v} onClick={() => { setFilter(v); setPage(1); }} aria-pressed={filter === v} className={`h-10 px-4 text-sm font-medium transition ${filter === v ? 'bg-violet-600/20 text-violet-200' : 'text-mote hover:text-ink bg-white/5'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((r, i) => {
          const overdue = r.status === 'pending' && new Date(r.due_date) < new Date();
          const busy = busyId === r.id;
          return (
            <div key={r.id} className="glass p-4 shadow-lift flex items-center gap-4 animate-fade-up" style={{ animationDelay: `${i * 40}ms` }}>
              <span className={`h-10 w-10 shrink-0 grid place-items-center rounded-xl border ${
                overdue
                  ? 'border-rose-400/25 bg-rose-500/10 text-rose-300'
                  : r.status === 'sent'
                    ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-400/25 bg-amber-400/10 text-amber-300'
              }`}>
                {overdue ? <BellRing size={17} /> : <Bell size={17} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-semibold text-ink">{r.title}</h3>
                  {overdue && <Badge tone="rose">vencido</Badge>}
                </div>
                <p className="text-xs text-faint mt-0.5 truncate">{r.message || 'Sin mensaje'}</p>
                <p className="text-xs text-mote mt-1 inline-flex items-center gap-1.5">
                  <Clock3 size={12} /> {new Date(r.due_date).toLocaleString('es-VE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {r.service_name && <> · {r.service_name}</>}
                </p>
              </div>
              {r.status === 'pending' && (
                <span className="flex gap-1.5">
                  <Button variant="emerald" size="sm" loading={busy} onClick={() => act(r.id, 'dismiss')}><Check size={14} /> Hecho</Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => sendEmail(r)} title="Enviar por email (Resend)">
                    <Mail size={14} /> Enviar
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(r.id, 'snooze')}>Snooze</Button>
                </span>
              )}
              <span className="flex gap-1">
                <button onClick={() => openEdit(r)} aria-label="Editar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-ink hover:bg-white/10 transition"><Pencil size={14} /></button>
                <button onClick={() => remove(r.id)} aria-label="Eliminar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-rose-400 hover:bg-rose-500/10 transition"><Trash2 size={14} /></button>
              </span>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="glass">
            <EmptyState icon={Bell} title="Sin recordatorios" text="Crea uno manualmente o añade servicios para que se generen solos." action={<Button variant="primary" onClick={openCreate}><Plus size={16} /> Nuevo recordatorio</Button>} />
          </div>
        )}
        <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="recordatorios" />
      </div>

      <Modal open={modal} onClose={() => setModal(null)} title={form.id ? 'Editar recordatorio' : 'Nuevo recordatorio'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
          <Field label="Título">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="ej. Pago de Netflix" required />
          </Field>
          <Field label="Mensaje" hint="Opcional">
            <Textarea rows={2} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cuándo">
              <Input type="datetime-local" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} required />
            </Field>
            <Field label="Frecuencia">
              <Select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
                <option value="once">Una vez</option>
                <option value="daily">Diario</option>
                <option value="weekly">Semanal</option>
                <option value="monthly">Mensual</option>
              </Select>
            </Field>
          </div>
          <Field label="Servicio" hint="Opcional">
            <Select value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })}>
              <option value="">Sin servicio</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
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
