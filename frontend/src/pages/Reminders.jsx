import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getAllCached, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, Select, Textarea, PageLoader, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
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
  const notify = useToast();
  const [list, setList] = useState([]);
  const [services, setServices] = useState([]);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const reqRef = useRef(0);

  const load = useCallback(
    (p = page, force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached('/reminders/reminders/', { params: { page: p, status: filter || undefined } }, { ttl: 10000, force }),
        getAllCached('/services/services/', {}, { ttl: 60000, force }),
      ])
        .then(([listRes, servicesList]) => {
          if (reqId !== reqRef.current) return;
          setList(listRes.data.results || listRes.data);
          setCount(listRes.data.count ?? listRes.data.length);
          setServices(servicesList);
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
      setModal(false);
      notify(form.id ? 'Recordatorio actualizado' : 'Recordatorio creado', 'success');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (r) => {
    if (!window.confirm(`¿Eliminar el recordatorio «${r.title}»?`)) return;
    try {
      await api.delete(`/reminders/reminders/${r.id}/`);
      notify('Recordatorio eliminado', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const act = async (id, action) => {
    setBusyId(id);
    try {
      await api.post(`/reminders/reminders/${id}/${action}/`);
      notify(action === 'dismiss' ? 'Recordatorio marcado como hecho' : 'Recordatorio pospuesto', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const sendEmail = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.post(`/reminders/reminders/${r.id}/send-email/`);
      notify(res.data.detail || 'Enviado.', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Recordatorios</h1>
          <p className="app-sub">Los servicios activos generan recordatorios automáticos</p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} aria-hidden="true" /> Nuevo recordatorio
          </Button>
        </div>
      </header>

      <Segmented
        ariaLabel="Filtrar recordatorios por estado"
        value={filter}
        onChange={(v) => { setFilter(v); setPage(1); }}
        options={[
          { value: '', label: 'Todos' },
          { value: 'pending', label: 'Pendientes' },
          { value: 'sent', label: 'Enviados' },
          { value: 'dismissed', label: 'Descartados' },
        ]}
      />

      {loading && list.length === 0 ? (
        <PageLoader text="Cargando recordatorios…" />
      ) : (
        <>
          <div className="lb-panel list">
            {list.map((r, i) => {
              const overdue = r.status === 'pending' && new Date(r.due_date) < new Date();
              const busy = busyId === r.id;
              const tone = overdue
                ? 'tile--hot'
                : r.status === 'sent'
                  ? 'tile--mint'
                  : r.status === 'dismissed'
                    ? 'tile--violet'
                    : 'tile--primary';
              return (
                <article key={r.id} className="list-row reminder-row animate-fade-up" style={{ '--i': i }}>
                  <span className={`tile ${tone}`} aria-hidden="true">
                    {overdue ? <BellRing size={18} /> : <Bell size={18} />}
                  </span>
                  <div className="list-row__body">
                    <h2 className="list-row__title list-row__title--wrap">
                      <span>{r.title}</span>
                      {overdue && <Badge tone="rose">Vencido</Badge>}
                      {r.status === 'sent' && <Badge tone="emerald">Enviado</Badge>}
                      {r.status === 'dismissed' && <Badge tone="neutral">Descartado</Badge>}
                    </h2>
                    <p className="list-row__meta" style={{ marginTop: '0.15rem' }}>{r.message || 'Sin mensaje'}</p>
                    <p className="list-row__meta" style={{ marginTop: '0.15rem' }}>
                      <Clock3 size={12} aria-hidden="true" />
                      <span className="list-row__meta__text">
                        <time dateTime={r.due_date}>
                          {new Date(r.due_date).toLocaleString('es-VE', {
                            day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                          })}
                        </time>
                        {r.service_name ? `\u00A0· ${r.service_name}` : ''}
                      </span>
                    </p>
                  </div>
                  <div className="list-row__actions">
                    {r.status === 'pending' && (
                      <>
                        <Button
                          variant="emerald"
                          size="sm"
                          loading={busy}
                          disabled={busy}
                          onClick={() => act(r.id, 'dismiss')}
                          aria-label={`Marcar como hecho: ${r.title}`}
                        >
                          <Check size={14} aria-hidden="true" /> Hecho
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => sendEmail(r)}
                          title="Enviar por email (Resend)"
                          aria-label={`Enviar por email: ${r.title}`}
                        >
                          <Mail size={14} aria-hidden="true" /> Enviar
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => act(r.id, 'snooze')}
                          aria-label={`Posponer: ${r.title}`}
                        >
                          Posponer
                        </Button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(r)}
                      aria-label={`Editar recordatorio: ${r.title}`}
                      title="Editar"
                      className="icon-btn"
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(r)}
                      aria-label={`Eliminar recordatorio: ${r.title}`}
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
              <EmptyState
                icon={Bell}
                title={filter ? 'Sin resultados' : 'Sin recordatorios'}
                text={filter ? 'No hay recordatorios con este estado.' : 'Crea uno manualmente o añade servicios para que se generen solos.'}
                action={!filter && (
                  <Button variant="primary" onClick={openCreate}>
                    <Plus size={16} aria-hidden="true" /> Nuevo recordatorio
                  </Button>
                )}
              />
            )}
          </div>
          <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="recordatorios" />
        </>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title={form.id ? 'Editar recordatorio' : 'Nuevo recordatorio'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="form-grid">
          <Field label="Título">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="ej. Pago de Netflix" required />
          </Field>
          <Field label="Mensaje" hint="Opcional">
            <Textarea rows={2} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
          </Field>
          <div className="form-grid form-grid--2">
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
