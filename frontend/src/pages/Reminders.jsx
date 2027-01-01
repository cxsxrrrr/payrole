import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage, getAllCached, getCached } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, Select, Textarea, PageLoader, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import {
  Bell, Plus, Check, Clock3, Pencil, Trash2, BellRing, Send, Link2, Unlink,
  ExternalLink, CheckCircle2, Smartphone, Copy, RefreshCw,
} from 'lucide-react';

function nowLocalInput() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const emptyForm = {
  title: '',
  message: '',
  due_date: nowLocalInput(),
  reminder_type: 'general',
  frequency: 'once',
  interval_days: '',
  service: '',
  status: 'pending',
  notify_telegram: true,
  notify_email: false,
  notify_native: true,
};
const PAGE_SIZE = 10;
const TYPE_LABEL = {
  general: 'General',
  payment: 'Pago',
  service: 'Servicio',
  savings: 'Ahorro',
  debt: 'Deuda / Cobro',
};
const FREQ_LABEL = {
  once: 'Una vez',
  daily: 'Diario',
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
  yearly: 'Anual',
  custom: 'Personalizado',
};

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
  const [tg, setTg] = useState({ loading: true, linked: false, username: '', bot_username: '' });
  const [tgLink, setTgLink] = useState(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgError, setTgError] = useState('');
  const [nativeInfo, setNativeInfo] = useState(null);
  const [nativeBusy, setNativeBusy] = useState(false);
  const [nativeError, setNativeError] = useState('');

  const reqRef = useRef(0);

  const loadTelegram = useCallback(async () => {
    try {
      const res = await api.get('/reminders/telegram/status/');
      setTg({ loading: false, ...res.data });
      return res.data;
    } catch {
      setTg((prev) => ({ ...prev, loading: false }));
      return null;
    }
  }, []);

  useEffect(() => {
    loadTelegram();
    api.get('/reminders/native/settings/')
      .then((res) => setNativeInfo(res.data))
      .catch(() => {});
  }, [loadTelegram]);

  const enableNative = async () => {
    setNativeBusy(true);
    setNativeError('');
    try {
      const res = await api.post('/reminders/native/enable/');
      setNativeInfo(res.data);
      notify('Notificaciones nativas activadas', 'success');
    } catch (err) {
      setNativeError(errorMessage(err));
    } finally {
      setNativeBusy(false);
    }
  };

  const disableNative = async () => {
    if (!window.confirm('¿Desactivar las notificaciones nativas? La URL del atajo dejará de funcionar.')) return;
    setNativeBusy(true);
    setNativeError('');
    try {
      const res = await api.post('/reminders/native/disable/');
      setNativeInfo(res.data);
      notify('Notificaciones nativas desactivadas', 'success');
    } catch (err) {
      setNativeError(errorMessage(err));
    } finally {
      setNativeBusy(false);
    }
  };

  const rotateNative = async () => {
    if (!window.confirm('¿Rotar el enlace nativo? El atajo de iOS anterior dejará de funcionar hasta que uses la URL nueva.')) return;
    setNativeBusy(true);
    setNativeError('');
    try {
      const res = await api.post('/reminders/native/rotate/');
      setNativeInfo(res.data);
      notify('Enlace nativo actualizado', 'success');
    } catch (err) {
      setNativeError(errorMessage(err));
    } finally {
      setNativeBusy(false);
    }
  };

  const copyNativeUrl = async () => {
    if (!nativeInfo?.url) return;
    try {
      await navigator.clipboard.writeText(nativeInfo.url);
      notify('URL nativa copiada', 'success');
    } catch {
      notify('No se pudo copiar la URL; cópiala manualmente.', 'danger');
    }
  };

  useEffect(() => {
    if (!tgLink || tg.linked) return undefined;
    const timer = window.setInterval(async () => {
      if (tgLink.expiresAt && Date.now() > tgLink.expiresAt) {
        setTgLink(null);
        setTgError('El código expiró. Genera uno nuevo para conectar Telegram.');
        return;
      }
      const data = await loadTelegram();
      if (data?.linked) {
        setTgLink(null);
        setTgError('');
        notify('Telegram conectado: ya recibirás tus recordatorios aquí.', 'success');
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [tgLink, tg.linked, loadTelegram, notify]);

  const connectTelegram = async () => {
    setTgBusy(true);
    setTgError('');
    try {
      const res = await api.post('/reminders/telegram/link/');
      setTgLink({
        ...res.data,
        expiresAt: Date.now() + (res.data.expires_in || 900) * 1000,
      });
    } catch (err) {
      setTgError(errorMessage(err));
    } finally {
      setTgBusy(false);
    }
  };

  const unlinkTelegram = async () => {
    if (!window.confirm('¿Desenlazar Telegram? Dejarás de recibir recordatorios en ese chat.')) return;
    setTgBusy(true);
    setTgError('');
    try {
      await api.post('/reminders/telegram/unlink/');
      setTgLink(null);
      setTg({ ...tg, loading: false, linked: false, username: '', linked_at: null });
      notify('Telegram desenlazado', 'success');
    } catch (err) {
      setTgError(errorMessage(err));
    } finally {
      setTgBusy(false);
    }
  };

  const sendTelegramTest = async () => {
    setTgBusy(true);
    setTgError('');
    try {
      const res = await api.post('/reminders/telegram/test/');
      notify(res.data.detail || 'Mensaje de prueba enviado.', 'success');
    } catch (err) {
      setTgError(errorMessage(err));
    } finally {
      setTgBusy(false);
    }
  };

  const copyTelegramCode = async () => {
    if (!tgLink?.code) return;
    try {
      await navigator.clipboard.writeText(`/start ${tgLink.code}`);
      notify('Código copiado', 'success');
    } catch {
      notify(`Copia manualmente: /start ${tgLink.code}`, 'danger');
    }
  };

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
    setForm({ ...emptyForm, due_date: nowLocalInput() });
    setError('');
    setModal(true);
  };

  const openEdit = (r) => {
    setForm({
      id: r.id,
      title: r.title,
      message: r.message,
      due_date: r.due_date.slice(0, 16),
      reminder_type: r.reminder_type || 'general',
      frequency: r.frequency,
      interval_days: r.interval_days ? String(r.interval_days) : '',
      service: r.service || '',
      status: r.status,
      notify_telegram: r.notify_telegram !== false,
      notify_email: Boolean(r.notify_email),
      notify_native: r.notify_native !== false,
    });
    setError('');
    setModal(true);
  };

  const save = async () => {
    setError('');
    if (!form.title.trim()) {
      setError('El título del recordatorio es obligatorio.');
      return;
    }
    if (form.frequency === 'custom' && !(Number(form.interval_days) >= 1)) {
      setError('Indica cada cuántos días se repite (mínimo 1).');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        message: form.message || '',
        due_date: form.due_date,
        reminder_type: form.reminder_type || 'general',
        frequency: form.frequency,
        interval_days: form.frequency === 'custom' ? Number(form.interval_days) : null,
        service: form.service || null,
        status: form.status,
        notify_telegram: Boolean(form.notify_telegram),
        notify_email: Boolean(form.notify_email),
        notify_native: Boolean(form.notify_native),
      };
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

  const sendTelegram = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.post(`/reminders/reminders/${r.id}/send-telegram/`);
      notify(res.data.detail || 'Enviado por Telegram.', 'success');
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
          <p className="app-sub">Los servicios activos generan recordatorios automáticos 3 días antes del pago</p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} aria-hidden="true" /> Nuevo recordatorio
          </Button>
        </div>
      </header>

      <section className="lb-panel app-telegram" aria-labelledby="telegram-title">
        <div className="app-telegram__main">
          <span className={`tile ${tg.linked ? 'tile--mint' : 'tile--primary'}`} aria-hidden="true">
            {tg.linked ? <CheckCircle2 size={18} /> : <Send size={18} />}
          </span>
          <div className="app-telegram__body">
            <h2 id="telegram-title">Recordatorios por Telegram</h2>
            {tg.loading ? (
              <p className="app-sub">Comprobando conexión…</p>
            ) : tg.linked ? (
              <p className="app-sub">
                Conectado{tg.username ? ` como @${tg.username}` : ''}. Solo tu cuenta recibe estos recordatorios.
              </p>
            ) : (
              <p className="app-sub">
                Enlaza tu Telegram para recibir aquí tus recordatorios. Cada cuenta recibe solo los suyos.
              </p>
            )}
            {tgError && <p className="form-error" role="alert">{tgError}</p>}
            {tgLink && !tg.linked && (
              <div className="app-telegram__link" role="status">
                <p>
                  1. Abre <b>@{tgLink.bot_username || tg.bot_username}</b> en Telegram y pulsa <b>Iniciar</b>.
                </p>
                <p>
                  2. Si el bot ya estaba abierto, envía el código:{' '}
                  <code className="app-telegram__code">/start {tgLink.code}</code>
                </p>
                <p className="app-telegram__hint">Esta página detectará la conexión automáticamente.</p>
              </div>
            )}
          </div>
        </div>
        <div className="app-telegram__actions">
          {tg.linked ? (
            <>
              <Button variant="ghost" size="sm" loading={tgBusy} disabled={tgBusy} onClick={sendTelegramTest}>
                <Send size={14} aria-hidden="true" /> Enviar prueba
              </Button>
              <Button variant="ghost" size="sm" disabled={tgBusy} onClick={unlinkTelegram}>
                <Unlink size={14} aria-hidden="true" /> Desenlazar
              </Button>
            </>
          ) : (
            <>
              {tgLink && (
                <>
                  <a
                    className="lb-btn lb-btn--cobalt lb-btn--sm app-btn"
                    href={tgLink.deep_link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="lb-btn__label"><ExternalLink size={14} aria-hidden="true" /> Abrir Telegram</span>
                  </a>
                  <Button variant="ghost" size="sm" onClick={copyTelegramCode}>
                    Copiar código
                  </Button>
                </>
              )}
              <Button
                variant={tgLink ? 'ghost' : 'primary'}
                size="sm"
                loading={tgBusy}
                disabled={tgBusy || tg.loading}
                onClick={connectTelegram}
              >
                <Link2 size={14} aria-hidden="true" /> {tgLink ? 'Nuevo código' : 'Conectar Telegram'}
              </Button>
            </>
          )}
        </div>
      </section>

      <section className="lb-panel app-telegram" aria-labelledby="native-title">
        <div className="app-telegram__main">
          <span className={`tile ${nativeInfo?.enabled ? 'tile--mint' : 'tile--violet'}`} aria-hidden="true">
            <Smartphone size={18} />
          </span>
          <div className="app-telegram__body">
            <h2 id="native-title" className="list-row__title list-row__title--wrap">
              <span>Notificaciones nativas (iOS Shortcut)</span>
              <Badge tone={nativeInfo?.enabled ? 'emerald' : 'neutral'}>
                {nativeInfo?.enabled ? 'Activadas' : 'Desactivadas'}
              </Badge>
            </h2>
            <p className="app-sub">
              Actívalas para generar tu URL segura y configúrala en un Atajo de iOS. Marca «Notificación
              nativa» en cada recordatorio que quieras recibir también como notificación de la app.
            </p>
            {nativeInfo?.enabled && nativeInfo?.url && (
              <div className="app-telegram__link">
                <p className="app-telegram__hint">
                  1. Atajo → «Obtener contenido de URL» (GET) con esta URL.{' '}
                  2. «Repetir con cada elemento» en <code>reminders</code>.{' '}
                  3. «Mostrar notificación» con <code>title</code> y <code>message</code>.{' '}
                  4. Ejecuta el atajo con una automatización (por ejemplo, cada 5 o 15 minutos).
                </p>
                <p><code className="app-telegram__code" style={{ wordBreak: 'break-all' }}>{nativeInfo.url}</code></p>
              </div>
            )}
            {nativeError && <p className="form-error" role="alert">{nativeError}</p>}
          </div>
        </div>
        <div className="app-telegram__actions">
          {nativeInfo?.enabled ? (
            <>
              <Button variant="ghost" size="sm" disabled={!nativeInfo?.url} onClick={copyNativeUrl}>
                <Copy size={14} aria-hidden="true" /> Copiar URL
              </Button>
              <Button variant="ghost" size="sm" loading={nativeBusy} disabled={nativeBusy} onClick={rotateNative}>
                <RefreshCw size={14} aria-hidden="true" /> Rotar enlace
              </Button>
              <Button variant="ghost" size="sm" disabled={nativeBusy} onClick={disableNative}>
                <Unlink size={14} aria-hidden="true" /> Desactivar
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              size="sm"
              loading={nativeBusy}
              disabled={nativeBusy || !nativeInfo}
              onClick={enableNative}
            >
              <Smartphone size={14} aria-hidden="true" /> Activar notificaciones nativas
            </Button>
          )}
        </div>
      </section>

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
                      <Badge tone="sky">{TYPE_LABEL[r.reminder_type] || 'General'}</Badge>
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
                        {`\u00A0· ${r.frequency === 'custom'
                          ? `Cada ${r.interval_days} día${r.interval_days === 1 ? '' : 's'}`
                          : (FREQ_LABEL[r.frequency] || r.frequency)}`}
                        {r.service_name ? `\u00A0· ${r.service_name}` : ''}
                      </span>
                    </p>
                    <p className="list-row__meta" style={{ marginTop: '0.1rem' }}>
                      <span className="list-row__meta__text">
                        Avisos:{' '}
                        {[
                          r.notify_telegram ? 'Telegram' : null,
                          r.notify_email ? 'Email' : null,
                          r.notify_native ? 'Nativa iOS' : null,
                        ].filter(Boolean).join(' · ') || 'Ninguno activado'}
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
                          onClick={() => sendTelegram(r)}
                          title="Enviar por Telegram"
                          aria-label={`Enviar por Telegram: ${r.title}`}
                        >
                          <Send size={14} aria-hidden="true" /> Enviar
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
            <Textarea rows={2} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Detalles del recordatorio (opcional)" />
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Tipo" className="app-field--full">
              <Select
                value={form.reminder_type}
                onChange={(e) => setForm({ ...form, reminder_type: e.target.value })}
              >
                {Object.entries(TYPE_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Cuándo" className="app-field--full">
              <Input type="datetime-local" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} required />
            </Field>
            <Field label="Frecuencia" className="app-field--full">
              <Select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
                {Object.entries(FREQ_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </Field>
            {form.frequency === 'custom' && (
              <Field label="Cada cuántos días" hint="Mínimo 1 día" className="app-field--full">
                <Input
                  type="number"
                  min="1"
                  max="3650"
                  step="1"
                  inputMode="numeric"
                  value={form.interval_days}
                  onChange={(e) => setForm({ ...form, interval_days: e.target.value })}
                  placeholder="ej. 10"
                  required
                />
              </Field>
            )}
          </div>
          <Field label="Servicio" hint="Opcional">
            <Select value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })}>
              <option value="">Sin servicio</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <div className="app-recurring-option">
            <p className="section-label" style={{ margin: 0 }}>Notificaciones de este recordatorio</p>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(form.notify_telegram)}
                onChange={(e) => setForm({ ...form, notify_telegram: e.target.checked })}
              />
              Telegram
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(form.notify_email)}
                onChange={(e) => setForm({ ...form, notify_email: e.target.checked })}
              />
              Email (Resend)
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(form.notify_native)}
                onChange={(e) => setForm({ ...form, notify_native: e.target.checked })}
              />
              Notificación nativa (iOS Shortcut)
            </label>
            <p className="app-field__hint">
              Si el recordatorio se repite, al enviarse avanza solo a la próxima fecha.
            </p>
          </div>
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
