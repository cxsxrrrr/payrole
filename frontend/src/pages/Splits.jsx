import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errorMessage, getAllCached, getCached } from '../api/axios';
import {
  Badge, Button, EmptyState, Field, Input, Modal, PageLoader, PanelLoader, Pager, Select,
} from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import {
  ArrowLeftRight, ArrowRight, Check, HandCoins, Mail, Pause, Pencil, Play, Plus, Receipt,
  Repeat, Trash2, UserPlus, X,
} from 'lucide-react';

const fmt = (v) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CURRENCIES = ['USD', 'EUR', 'VES', 'USDT'];
const METHODS = [
  ['equal', 'Partes iguales'],
  ['exact', 'Montos exactos'],
  ['percentage', 'Porcentajes'],
  ['shares', 'Partes (pesos)'],
];
const METHOD_LABEL = Object.fromEntries(METHODS);
const RECURRING_FREQ_LABEL = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
  yearly: 'Anual',
};
const RECURRING_FREQ_UNIT = {
  weekly: 'semana',
  biweekly: 'quincena',
  monthly: 'mes',
  yearly: 'año',
};
const AVATAR_TONES = ['tile--violet', 'tile--mint', 'tile--pink', 'tile--primary'];
const PAGE_SIZE = 10;

function nextRecurringDate(dateStr, frequency, timeValue = true) {
  const now = new Date();
  const chosen = dateStr ? new Date(dateStr) : now;
  const base = chosen.getTime() > now.getTime() ? chosen : now;
  const result = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (frequency === 'weekly') {
    result.setDate(result.getDate() + 7);
  } else if (frequency === 'biweekly') {
    result.setDate(result.getDate() + 14);
  } else if (frequency === 'yearly') {
    const day = result.getDate();
    result.setDate(1);
    result.setFullYear(result.getFullYear() + 1);
    const max = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(day, max));
  } else {
    const day = result.getDate();
    result.setDate(1);
    result.setMonth(result.getMonth() + 1);
    const max = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(day, max));
  }
  if (timeValue) result.setHours(12, 0, 0, 0);
  return result;
}

const formatShortDate = (value) => {
  if (!value) return '';
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' });
};

const initialOf = (name) => (name || '?').trim().charAt(0).toUpperCase();

const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

const balanceTone = (balance) => (balance > 0.004 ? 'emerald' : balance < -0.004 ? 'rose' : 'neutral');

function balanceLabel(balance, currency) {
  if (balance > 0.004) return `Te deben ${currency} ${fmt(balance)}`;
  if (balance < -0.004) return `-(${currency} ${fmt(-balance)})`;
  return 'En paz';
}

/** Reparte centavos proporcionalmente a los pesos (mayor resto), igual que el backend. */
function allocateCents(totalCents, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0) || !(totalCents > 0)) return null;
  const raw = weights.map((w) => (totalCents * w) / sum);
  const floors = raw.map((r) => Math.floor(r + 1e-9));
  let remainder = totalCents - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - floors[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  let k = 0;
  while (remainder > 0 && order.length) {
    floors[order[k % order.length].i] += 1;
    remainder -= 1;
    k += 1;
  }
  return floors;
}

function MoneyLines({ lines }) {
  if (!lines.length) return <span>—</span>;
  return lines.map((line, i) => (
    <span key={i} style={{ display: 'block' }}>
      {line}
    </span>
  ));
}

/* ───────────────────────────── Lista de grupos ───────────────────────────── */

function GroupForm({ group, onSaved, onClose }) {
  const notify = useToast();
  const editing = Boolean(group);
  const [name, setName] = useState(group?.name || '');
  const [description, setDescription] = useState(group?.description || '');
  const [currency, setCurrency] = useState(group?.currency || 'USD');
  const [myName, setMyName] = useState('');
  const [members, setMembers] = useState([{ name: '', email: '' }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const updateMember = (index, field, value) => {
    setMembers((current) => current.map((m, i) => (i === index ? { ...m, [field]: value } : m)));
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('El nombre del grupo es obligatorio.');
      return;
    }
    let payload;
    if (editing) {
      payload = { name: name.trim(), description: description.trim(), currency };
    } else {
      const cleanMembers = members
        .map((m) => ({ name: m.name.trim(), email: m.email.trim() }))
        .filter((m) => m.name);
      if (!cleanMembers.length) {
        setError('Añade al menos a otra persona al grupo.');
        return;
      }
      payload = {
        name: name.trim(),
        description: description.trim(),
        currency,
        my_name: myName.trim(),
        new_members: cleanMembers,
      };
    }
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/splits/groups/${group.id}/`, payload);
        notify('Grupo actualizado', 'success');
      } else {
        const res = await api.post('/splits/groups/', payload);
        const invited = res.data?.invitations_created || [];
        const unmatched = res.data?.unmatched_emails || [];
        if (invited.length) {
          notify(`Grupo creado · invitación enviada a ${invited.map((i) => i.email).join(', ')}`, 'success');
        } else if (!unmatched.length) {
          notify('Grupo creado', 'success');
        }
        if (unmatched.length) {
          notify(
            `No hay cuenta de Payrole para: ${unmatched.join(', ')}. Quedaron añadidos como miembros sin cuenta.`,
            'danger'
          );
        }
      }
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid">
      <Field label="Nombre del grupo">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ej. Viaje a Margarita" required maxLength={120} />
      </Field>
      <Field label="Descripción" hint="Opcional">
        <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="ej. Gastos del fin de semana" maxLength={255} />
      </Field>
      <div className="form-grid form-grid--2">
        <Field label="Moneda del grupo">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        {!editing && (
          <Field label="Tu nombre en el grupo" hint="Opcional; por defecto tu nombre o «Yo»">
            <Input value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="ej. Carlos" maxLength={100} />
          </Field>
        )}
      </div>

      {!editing && (
        <fieldset className="split-fieldset">
          <legend className="app-field__label">
            <span>Personas del grupo</span>
          </legend>
          <p className="app-field__hint">
            Si escribes el correo de alguien que ya usa Payrole, le llegará una invitación al crear el grupo.
          </p>
          <div className="form-grid">
            {members.map((m, index) => (
              <div key={index} className="split-member-input-row">
                <Input
                  value={m.name}
                  onChange={(e) => updateMember(index, 'name', e.target.value)}
                  placeholder="Nombre"
                  aria-label={`Nombre de la persona ${index + 1}`}
                  maxLength={100}
                />
                <Input
                  type="email"
                  value={m.email}
                  onChange={(e) => updateMember(index, 'email', e.target.value)}
                  placeholder="Email (opcional)"
                  aria-label={`Email de la persona ${index + 1}`}
                  maxLength={254}
                />
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => setMembers((current) => current.filter((_, i) => i !== index))}
                  disabled={members.length <= 1}
                  aria-label={`Quitar persona ${index + 1}`}
                  title="Quitar"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          <Button variant="white" size="sm" onClick={() => setMembers((current) => [...current, { name: '', email: '' }])}>
            <Plus size={15} aria-hidden="true" /> Añadir otra persona
          </Button>
        </fieldset>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="app-modal__actions">
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={saving}>{editing ? 'Guardar grupo' : 'Crear grupo'}</Button>
      </div>
    </form>
  );
}

function SplitGroups() {
  const notify = useToast();
  const [groups, setGroups] = useState([]);
  const [count, setCount] = useState(0);
  const [summary, setSummary] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const reqRef = useRef(0);

  const load = useCallback(
    (p = page, force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached('/splits/groups/', { params: { page: p } }, { ttl: 15000, force }),
        getCached('/splits/groups/summary/', {}, { ttl: 15000, force }),
      ])
        .then(([groupsRes, summaryRes]) => {
          if (reqId !== reqRef.current) return;
          setGroups(groupsRes.data.results || groupsRes.data);
          setCount(groupsRes.data.count ?? groupsRes.data.length);
          setSummary(summaryRes.data);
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
  }, [load, page]);

  useAutoRefresh(() => {
    load(page, true);
  }, 45000);

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const infoById = useMemo(
    () => new Map((summary?.groups || []).map((g) => [g.id, g])),
    [summary]
  );

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (group) => {
    setEditing(group);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
  };

  const removeGroup = async (group) => {
    if (!window.confirm(`¿Eliminar el grupo «${group.name}» y todos sus gastos y pagos?`)) return;
    try {
      await api.delete(`/splits/groups/${group.id}/`);
      notify('Grupo eliminado', 'success');
      if (groups.length === 1 && page > 1) setPage(page - 1);
      else load(page);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const totals = summary?.totals_by_currency || [];
  const owedLines = totals.filter((t) => t.owed_to_me > 0.004).map((t) => `${t.currency} ${fmt(t.owed_to_me)}`);
  const oweLines = totals.filter((t) => t.i_owe > 0.004).map((t) => `${t.currency} ${fmt(t.i_owe)}`);
  const netLines = totals
    .filter((t) => Math.abs(t.net_balance) > 0.004)
    .map((t) => `${t.currency} ${t.net_balance > 0 ? '+' : '−'}${fmt(Math.abs(t.net_balance))}`);

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Gastos compartidos</h1>
          <p className="app-sub">Divide gastos con amigos o familiares y mantén claro quién debe a quién.</p>
        </div>
        <div className="app-actions">
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} aria-hidden="true" /> Nuevo grupo
          </Button>
        </div>
      </header>

      {summary && count > 0 && (
        <section className="stat-grid stat-grid--3" aria-label="Resumen global de gastos compartidos">
          <article className="stat-card stat-card--mint animate-fade-up" style={{ '--i': 0 }}>
            <div className="stat-card__top">
              <span className="stat-card__label">Te deben</span>
              <span className="stat-card__icon" aria-hidden="true"><HandCoins size={18} /></span>
            </div>
            <p className="stat-card__value">
              <MoneyLines lines={owedLines} />
            </p>
            <p className="stat-card__sub">A tu favor · por moneda</p>
          </article>
          <article className="stat-card stat-card--hot animate-fade-up" style={{ '--i': 1 }}>
            <div className="stat-card__top">
              <span className="stat-card__label">Debes</span>
              <span className="stat-card__icon" aria-hidden="true"><ArrowLeftRight size={18} /></span>
            </div>
            <p className="stat-card__value">
              <MoneyLines lines={oweLines} />
            </p>
            <p className="stat-card__sub">Pendiente de pagar · por moneda</p>
          </article>
          <article className="stat-card stat-card--primary animate-fade-up" style={{ '--i': 2 }}>
            <div className="stat-card__top">
              <span className="stat-card__label">Balance neto</span>
              <span className="stat-card__icon" aria-hidden="true"><Receipt size={18} /></span>
            </div>
            <p className="stat-card__value">
              <MoneyLines lines={netLines} />
            </p>
            <p className="stat-card__sub">{netLines.length ? 'A favor − en contra' : 'Todo en paz'}</p>
          </article>
        </section>
      )}

      {loading && groups.length === 0 ? (
        <PageLoader text="Cargando gastos compartidos…" />
      ) : groups.length === 0 ? (
        <div className="lb-panel">
          <EmptyState
            icon={HandCoins}
            title="Sin grupos todavía"
            text="Crea un grupo, añade a las personas y registra el primer gasto para repartirlo."
            action={
              <Button variant="primary" onClick={openCreate}>
                <Plus size={16} aria-hidden="true" /> Crear primer grupo
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="card-grid">
            {groups.map((g, i) => {
              const info = infoById.get(g.id) || {};
              const members = g.members || [];
              const bal = Number(g.my_balance || 0);
              const totalSpent = info.total_spent ?? 0;
              const expensesCount = info.expenses_count ?? 0;
              const memberCount = info.member_count ?? members.length;
              return (
                <article key={g.id} className="lb-panel entity-card animate-fade-up" style={{ '--i': i }}>
                  <div className="entity-card__top">
                    <span className="tile tile--violet" aria-hidden="true"><HandCoins size={18} /></span>
                    <Badge tone={balanceTone(bal)}>{balanceLabel(bal, g.currency)}</Badge>
                  </div>
                  <div>
                    <h2 className="entity-card__title" title={g.name}>{g.name}</h2>
                    <p className="entity-card__note" style={{ marginTop: '0.2rem' }} title={g.description || undefined}>
                      {g.description || 'Sin descripción'}
                    </p>
                  </div>
                  <p className="entity-card__meta">
                    <span>
                      <strong>{g.currency}</strong> · {memberCount} miembro{memberCount === 1 ? '' : 's'} · {expensesCount} gasto{expensesCount === 1 ? '' : 's'}
                    </span>
                    <span>
                      Total del grupo: <strong>{g.currency} {fmt(totalSpent)}</strong>
                    </span>
                  </p>
                  {members.length > 0 && (
                    <p className="split-members-line" title={members.map((m) => m.name).join(', ')}>
                      {members.map((m) => m.name).join(' · ')}
                    </p>
                  )}
                  <div className="entity-card__actions">
                    <Link to={`/splits/${g.id}`} className="lb-btn lb-btn--sm grow">
                      <span className="lb-btn__label">
                        Abrir grupo <ArrowRight size={14} aria-hidden="true" />
                      </span>
                    </Link>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => openEdit(g)}
                      aria-label={`Editar grupo: ${g.name}`}
                      title="Editar"
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    {g.is_owner !== false && (
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        onClick={() => removeGroup(g)}
                        aria-label={`Eliminar grupo: ${g.name}`}
                        title="Eliminar"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="grupos" />
        </>
      )}

      {modalOpen && (
        <Modal open onClose={closeModal} title={editing ? 'Editar grupo' : 'Nuevo grupo de gastos'}>
          <GroupForm group={editing} onClose={closeModal} onSaved={() => { closeModal(); load(page); }} />
        </Modal>
      )}
    </div>
  );
}

/* ───────────────────────────── Detalle del grupo ───────────────────────────── */

function MemberAddForm({ onAdd }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Escribe el nombre de la persona.');
      return;
    }
    setSaving(true);
    try {
      await onAdd({ name: name.trim(), email: email.trim() });
      setName('');
      setEmail('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="member-add-form" onSubmit={submit}>
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Nombre"
        aria-label="Nombre del nuevo miembro"
        maxLength={100}
      />
      <Input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email (opcional)"
        aria-label="Email del nuevo miembro (opcional)"
        maxLength={254}
      />
      <Button type="submit" loading={saving}>
        <UserPlus size={15} aria-hidden="true" /> Añadir
      </Button>
      {error && <p className="form-error" role="alert" style={{ gridColumn: '1 / -1' }}>{error}</p>}
    </form>
  );
}

function ExpenseForm({ group, expense, onClose, onSave }) {
  const members = group.members || [];
  const selfMember = members.find((m) => m.is_self);
  const editing = Boolean(expense);

  const [description, setDescription] = useState(expense?.description || '');
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [date, setDate] = useState(toLocalInput(expense?.date));
  const [paidBy, setPaidBy] = useState(String(expense?.paid_by ?? selfMember?.id ?? members[0]?.id ?? ''));
  const [method, setMethod] = useState(expense?.split_method || 'equal');
  const [notes, setNotes] = useState(expense?.notes || '');
  const [recurringFrequency, setRecurringFrequency] = useState('');
  const [checked, setChecked] = useState(() => {
    if (expense && expense.split_method === 'equal') {
      return Object.fromEntries(expense.shares.map((s) => [s.member, true]));
    }
    return Object.fromEntries(members.map((m) => [m.id, true]));
  });
  const [values, setValues] = useState(() => {
    const map = {};
    if (expense && expense.split_method !== 'equal') {
      for (const s of expense.shares) map[s.member] = String(Number(s.weight));
    }
    return map;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const amountNumber = Number(amount);
  const amountCents = Number.isFinite(amountNumber) ? Math.round(amountNumber * 100) : 0;
  const amountValid = Number.isFinite(amountNumber) && amountNumber > 0;

  const numericValues = members.map((m) => {
    const raw = values[m.id];
    const num = raw === '' || raw == null ? 0 : Number(raw);
    return { member: m, num: Number.isFinite(num) && num >= 0 ? num : 0, valid: raw !== '' && raw != null && Number.isFinite(Number(raw)) && Number(raw) >= 0 };
  });

  // Previsualización del reparto
  let previewMap = {};
  let statusBadge = null;
  if (method === 'equal') {
    const chosen = members.filter((m) => checked[m.id]);
    const cents = allocateCents(amountCents, chosen.map(() => 1));
    if (amountValid && chosen.length && cents) {
      chosen.forEach((m, i) => { previewMap[m.id] = cents[i] / 100; });
      statusBadge = <Badge tone="emerald">{chosen.length} {chosen.length === 1 ? 'persona' : 'personas'} · {group.currency} {fmt(amountNumber)}</Badge>;
    } else {
      statusBadge = <Badge tone="rose">Elige al menos una persona y un monto válido</Badge>;
    }
  } else {
    const active = numericValues.filter((v) => v.num > 0);
    const sumRaw = numericValues.reduce((a, v) => a + v.num, 0);
    if (method === 'exact') {
      const sumCents = numericValues.reduce((a, v) => a + Math.round(v.num * 100), 0);
      const ok = amountValid && sumCents === amountCents && active.length > 0;
      active.forEach((v) => { previewMap[v.member.id] = v.num; });
      const diff = (amountCents - sumCents) / 100;
      statusBadge = ok
        ? <Badge tone="emerald">Asignado {group.currency} {fmt(sumRaw)}</Badge>
        : <Badge tone="rose">{diff > 0 ? `Falta ${group.currency} ${fmt(diff)}` : `Sobra ${group.currency} ${fmt(-diff)}`}</Badge>;
    } else if (method === 'percentage') {
      const ok = amountValid && Math.abs(sumRaw - 100) <= 0.01 && active.length > 0;
      const cents = ok ? allocateCents(amountCents, active.map((v) => v.num)) : null;
      if (cents) active.forEach((v, i) => { previewMap[v.member.id] = cents[i] / 100; });
      statusBadge = ok
        ? <Badge tone="emerald">Total {sumRaw.toFixed(2)} %</Badge>
        : <Badge tone="rose">Total {sumRaw.toFixed(2)} % · debe ser 100 %</Badge>;
    } else {
      const ok = amountValid && active.length > 0;
      const cents = ok ? allocateCents(amountCents, active.map((v) => v.num)) : null;
      if (cents) active.forEach((v, i) => { previewMap[v.member.id] = cents[i] / 100; });
      statusBadge = ok
        ? <Badge tone="emerald">{sumRaw.toLocaleString('en-US', { maximumFractionDigits: 2 })} partes</Badge>
        : <Badge tone="rose">Indica al menos una parte mayor que cero</Badge>;
    }
  }

  const toggleMember = (id) => {
    setChecked((current) => ({ ...current, [id]: !current[id] }));
  };

  const setValue = (id, value) => {
    setValues((current) => ({ ...current, [id]: value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!description.trim()) {
      setError('La descripción es obligatoria.');
      return;
    }
    if (!amountValid) {
      setError('El monto debe ser mayor que cero.');
      return;
    }
    if (!paidBy) {
      setError('Indica quién pagó el gasto.');
      return;
    }
    let splits;
    if (method === 'equal') {
      const chosen = members.filter((m) => checked[m.id]);
      if (!chosen.length) {
        setError('Selecciona al menos una persona para repartir el gasto.');
        return;
      }
      splits = chosen.map((m) => ({ member: m.id }));
    } else {
      const active = numericValues.filter((v) => v.num > 0);
      if (!active.length) {
        setError('Indica al menos un valor mayor que cero en el reparto.');
        return;
      }
      if (method === 'exact') {
        const sumCents = numericValues.reduce((a, v) => a + Math.round(v.num * 100), 0);
        if (sumCents !== amountCents) {
          setError('La suma de los montos exactos debe ser igual al total del gasto.');
          return;
        }
      }
      if (method === 'percentage') {
        const total = numericValues.reduce((a, v) => a + v.num, 0);
        if (Math.abs(total - 100) > 0.01) {
          setError('Los porcentajes deben sumar 100 %.');
          return;
        }
      }
      splits = active.map((v) => ({ member: v.member.id, value: String(v.num) }));
    }

    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      setError('La fecha no es válida.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        group: Number(group.id),
        description: description.trim(),
        amount: amountNumber.toFixed(2),
        paid_by: Number(paidBy),
        date: parsedDate.toISOString(),
        split_method: method,
        notes: notes.trim(),
        splits,
        ...(!editing && recurringFrequency ? { recurring_frequency: recurringFrequency } : {}),
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid">
      <Field label="Descripción">
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="ej. Cena, supermercado, alquiler…"
          required
          maxLength={200}
        />
      </Field>
      <div className="form-grid form-grid--2">
        <Field label={`Monto (${group.currency})`} className="app-field--full">
          <Input
            type="number"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0,00"
            required
            inputMode="decimal"
          />
        </Field>
        <Field label="Fecha" className="app-field--full">
          <Input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
      </div>
      <div className="form-grid form-grid--2">
        <Field label="Pagó">
          <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)} required>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.name}{m.is_self ? ' (Tú)' : ''}</option>
            ))}
          </Select>
        </Field>
        <Field label="Método de reparto">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="split-fieldset">
        <legend className="app-field__label">
          <span>Reparto entre miembros</span>
        </legend>
        <div className="split-share-list">
          {members.map((m) => {
            const preview = previewMap[m.id];
            if (method === 'equal') {
              return (
                <label key={m.id} className="split-share-row split-share-row--check">
                  <input
                    type="checkbox"
                    className="split-check"
                    checked={Boolean(checked[m.id])}
                    onChange={() => toggleMember(m.id)}
                  />
                  <span className="split-share-name">
                    {m.name}
                    {m.is_self && <Badge tone="violet">Tú</Badge>}
                  </span>
                  <span className="split-share-preview numeric">
                    {preview != null ? `${group.currency} ${fmt(preview)}` : '—'}
                  </span>
                </label>
              );
            }
            const suffix = method === 'exact' ? group.currency : method === 'percentage' ? '%' : 'partes';
            return (
              <div key={m.id} className="split-share-row">
                <span className="split-share-name">
                  {m.name}
                  {m.is_self && <Badge tone="violet">Tú</Badge>}
                </span>
                <Input
                  type="number"
                  className="split-share-input"
                  step="any"
                  min="0"
                  value={values[m.id] ?? ''}
                  onChange={(e) => setValue(m.id, e.target.value)}
                  placeholder="0"
                  inputMode="decimal"
                  aria-label={`${suffix === '%' ? 'Porcentaje' : suffix === 'partes' ? 'Partes' : 'Monto'} para ${m.name}`}
                />
                <span className="split-share-suffix">{suffix}</span>
                <span className="split-share-preview numeric">
                  {preview != null ? `= ${group.currency} ${fmt(preview)}` : ''}
                </span>
              </div>
            );
          })}
        </div>
        <div className="split-preview-row">{statusBadge}</div>
      </fieldset>

      <Field label="Notas" hint="Opcional">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ej. incluye propina" maxLength={255} />
      </Field>

      {!editing && (
        <div className="app-recurring-option">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(recurringFrequency)}
              onChange={(e) => setRecurringFrequency(e.target.checked ? 'monthly' : '')}
            />
            Repetir este gasto automáticamente
          </label>
          {recurringFrequency && (
            <>
              <Field label="Frecuencia">
                <Select
                  value={recurringFrequency}
                  onChange={(e) => setRecurringFrequency(e.target.value)}
                >
                  <option value="weekly">Semanal</option>
                  <option value="biweekly">Quincenal</option>
                  <option value="monthly">Mensual</option>
                  <option value="yearly">Anual</option>
                </Select>
              </Field>
              <p className="app-field__hint">
                Se registrará solo cada {RECURRING_FREQ_UNIT[recurringFrequency]} y se irá acumulando
                en los saldos del grupo. Próximo:{' '}
                <b>
                  {nextRecurringDate(date, recurringFrequency).toLocaleDateString('es-VE', {
                    day: 'numeric', month: 'short', year: 'numeric',
                  })}
                </b>
                . Este gasto cuenta como el primero.
              </p>
            </>
          )}
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="app-modal__actions">
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={saving}>{editing ? 'Guardar gasto' : 'Añadir gasto'}</Button>
      </div>
    </form>
  );
}

function RecurringExpenseEditForm({ group, recurring, onClose, onSave }) {
  const members = group.members || [];
  const [description, setDescription] = useState(recurring?.description || '');
  const [amount, setAmount] = useState(recurring ? String(recurring.amount) : '');
  const [paidBy, setPaidBy] = useState(String(recurring?.paid_by ?? ''));
  const [frequency, setFrequency] = useState(recurring?.frequency || 'monthly');
  const [nextDate, setNextDate] = useState(recurring?.next_date || '');
  const [status, setStatus] = useState(recurring?.status || 'active');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!description.trim()) {
      setError('La descripción es obligatoria.');
      return;
    }
    if (!(Number(amount) > 0)) {
      setError('El monto debe ser mayor que cero.');
      return;
    }
    if (!nextDate) {
      setError('Indica la próxima fecha.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        description: description.trim(),
        amount: Number(amount).toFixed(2),
        paid_by: Number(paidBy),
        frequency,
        next_date: nextDate,
        status,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid">
      <Field label="Descripción">
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="ej. Alquiler, internet…"
          required
          maxLength={200}
        />
      </Field>
      <div className="form-grid form-grid--2">
        <Field label={`Monto (${group.currency})`} className="app-field--full">
          <Input
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0,00"
            required
          />
        </Field>
        <Field label="Pagó">
          <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)} required>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.name}{m.is_self ? ' (Tú)' : ''}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="form-grid form-grid--2">
        <Field label="Frecuencia" className="app-field--full">
          <Select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            <option value="weekly">Semanal</option>
            <option value="biweekly">Quincenal</option>
            <option value="monthly">Mensual</option>
            <option value="yearly">Anual</option>
          </Select>
        </Field>
        <Field label="Próxima fecha" className="app-field--full">
          <Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} required />
        </Field>
      </div>
      <Field label="Estado">
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Activo</option>
          <option value="paused">Pausado</option>
        </Select>
      </Field>
      <p className="app-field__hint">
        El reparto entre miembros se mantiene igual. Los gastos ya generados no se modifican.
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="app-modal__actions">
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={saving}>Guardar</Button>
      </div>
    </form>
  );
}

function SettlementForm({ group, prefill, accounts = [], onClose, onSave }) {
  const members = group.members || [];
  const selfMember = members.find((m) => m.is_self);
  const compatibleAccounts = accounts.filter((a) => (
    a.is_active !== false && a.currency === group.currency
  ));
  const preferredAccount = compatibleAccounts.find((a) => a.is_default) || compatibleAccounts[0];
  const [fromMember, setFromMember] = useState(String(prefill?.from_member ?? selfMember?.id ?? members[0]?.id ?? ''));
  const [toMember, setToMember] = useState(String(prefill?.to_member ?? members.find((m) => !m.is_self)?.id ?? members[1]?.id ?? ''));
  const [amount, setAmount] = useState(prefill?.amount ? String(prefill.amount) : '');
  const [date, setDate] = useState(toLocalInput());
  const [account, setAccount] = useState(String(prefill?.account ?? preferredAccount?.id ?? ''));
  const [directPayment, setDirectPayment] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fromIsSelf = Boolean(members.find((m) => String(m.id) === String(fromMember))?.is_self);
  const toIsSelf = Boolean(members.find((m) => String(m.id) === String(toMember))?.is_self);
  const receiving = toIsSelf && !fromIsSelf;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (String(fromMember) === String(toMember)) {
      setError('Quien paga y quien recibe deben ser personas distintas.');
      return;
    }
    if (!directPayment && !account) {
      setError(`Selecciona una cuenta en ${group.currency} para registrar el pago o marca «Pago directo».`);
      return;
    }
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('El monto debe ser mayor que cero.');
      return;
    }
    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      setError('La fecha no es válida.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        group: Number(group.id),
        from_member: Number(fromMember),
        to_member: Number(toMember),
        amount: num.toFixed(2),
        date: parsedDate.toISOString(),
        account: directPayment ? null : Number(account),
        direct_payment: directPayment,
        notes: notes.trim(),
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid">
      <div className="form-grid form-grid--2">
        <Field label="Paga">
          <Select value={fromMember} onChange={(e) => setFromMember(e.target.value)} required>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.name}{m.is_self ? ' (Tú)' : ''}</option>
            ))}
          </Select>
        </Field>
        <Field label="Recibe">
          <Select value={toMember} onChange={(e) => setToMember(e.target.value)} required>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.name}{m.is_self ? ' (Tú)' : ''}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="form-grid form-grid--2">
        <Field label={`Monto (${group.currency})`} className="app-field--full">
          <Input
            type="number"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0,00"
            required
            inputMode="decimal"
          />
        </Field>
        <Field label="Fecha" className="app-field--full">
          <Input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
      </div>
      <div className="app-recurring-option">
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={directPayment}
            onChange={(e) => setDirectPayment(e.target.checked)}
          />
          Pago directo a la persona
        </label>
        <p className="app-field__hint">
          Márcalo si se pagó directamente entre ustedes (efectivo u otro medio): salda la deuda del
          grupo sin sumar ni restar de tus cuentas.
        </p>
      </div>
      {!directPayment && (
        <Field
          label={receiving ? 'Cuenta donde recibes el pago' : 'Cuenta para descontar el pago'}
          hint={compatibleAccounts.length
            ? (receiving
              ? 'El monto se sumará al saldo de esta cuenta.'
              : 'El monto se restará del saldo de esta cuenta.')
            : `No tienes cuentas activas en ${group.currency}. Créala en Cuentas o marca «Pago directo».`}
        >
          <Select value={account} onChange={(e) => setAccount(e.target.value)} required>
            {compatibleAccounts.length === 0 && <option value="">Sin cuentas en {group.currency}</option>}
            {compatibleAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency} · {fmt(a.balance)}){a.is_default ? ' · predeterminada' : ''}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Notas" hint="Opcional">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ej. transferencia bancaria" maxLength={255} />
      </Field>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="app-modal__actions">
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={saving} variant="emerald">Registrar pago</Button>
      </div>
    </form>
  );
}

function SplitGroupDetail({ groupId }) {
  const notify = useToast();
  const [group, setGroup] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [recurringList, setRecurringList] = useState([]);
  const [recurringEdit, setRecurringEdit] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expCount, setExpCount] = useState(0);
  const [expPage, setExpPage] = useState(1);
  const [settlements, setSettlements] = useState([]);
  const [setCount, setSetCount] = useState(0);
  const [setPage, setSetPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [expenseModal, setExpenseModal] = useState(null);
  const [settleModal, setSettleModal] = useState(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviteSaving, setInviteSaving] = useState(false);
  const [cancelInviteId, setCancelInviteId] = useState(null);
  const reqRef = useRef(0);

  const load = useCallback(
    (force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached(`/splits/groups/${groupId}/`, {}, { ttl: 12000, force }),
        getCached('/splits/expenses/', { params: { group: groupId, page: expPage } }, { ttl: 10000, force }),
        getCached('/splits/settlements/', { params: { group: groupId, page: setPage } }, { ttl: 10000, force }),
        getAllCached('/accounts/accounts/', {}, { ttl: 60000, force }),
        getCached('/splits/recurring-expenses/', { params: { group: groupId, page_size: 100 } }, { ttl: 10000, force }),
      ])
        .then(([groupRes, expensesRes, settlementsRes, accountsList, recurringRes]) => {
          if (reqId !== reqRef.current) return;
          setGroup(groupRes.data);
          setNotFound(false);
          setExpenses(expensesRes.data.results || expensesRes.data);
          setExpCount(expensesRes.data.count ?? expensesRes.data.length);
          setSettlements(settlementsRes.data.results || settlementsRes.data);
          setSetCount(settlementsRes.data.count ?? settlementsRes.data.length);
          setAccounts(accountsList);
          const recurringData = recurringRes.data;
          setRecurringList(Array.isArray(recurringData) ? recurringData : (recurringData.results || []));
        })
        .catch((err) => {
          if (reqId !== reqRef.current) return;
          if (err?.response?.status === 404) {
            setNotFound(true);
            setGroup(null);
          } else {
            notify(errorMessage(err), 'danger');
          }
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [groupId, expPage, setPage, notify]
  );

  useEffect(() => {
    load();
  }, [load]);

  useAutoRefresh(() => {
    load(true);
  }, 45000);

  const saveExpense = async (payload, expenseId) => {
    if (expenseId) await api.patch(`/splits/expenses/${expenseId}/`, payload);
    else await api.post('/splits/expenses/', payload);
    notify(expenseId ? 'Gasto actualizado' : 'Gasto añadido', 'success');
    setExpenseModal(null);
    if (!expenseId && expPage !== 1) setExpPage(1);
    else load();
  };

  const removeExpense = async (expense) => {
    if (!window.confirm(`¿Eliminar el gasto «${expense.description}»?`)) return;
    try {
      await api.delete(`/splits/expenses/${expense.id}/`);
      notify('Gasto eliminado', 'success');
      if (expenses.length === 1 && expPage > 1) setExpPage(expPage - 1);
      else load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const toggleRecurring = async (recurring) => {
    try {
      const res = await api.post(`/splits/recurring-expenses/${recurring.id}/toggle/`);
      notify(
        res.data.status === 'active' ? 'Gasto recurrente reactivado' : 'Gasto recurrente pausado',
        'success'
      );
      load(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const removeRecurring = async (recurring) => {
    if (!window.confirm(`¿Eliminar el gasto recurrente «${recurring.description}»? Los gastos ya generados se conservan.`)) return;
    try {
      await api.delete(`/splits/recurring-expenses/${recurring.id}/`);
      notify('Gasto recurrente eliminado', 'success');
      load(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const saveRecurringEdit = async (payload) => {
    await api.patch(`/splits/recurring-expenses/${recurringEdit.id}/`, payload);
    notify('Gasto recurrente actualizado', 'success');
    setRecurringEdit(null);
    load(true);
  };

  const saveSettlement = async (payload) => {
    await api.post('/splits/settlements/', payload);
    notify('Pago registrado', 'success');
    setSettleModal(null);
    load();
  };

  const removeSettlement = async (settlement) => {
    if (!window.confirm('¿Eliminar este pago registrado? Los saldos se recalcularán.')) return;
    try {
      await api.delete(`/splits/settlements/${settlement.id}/`);
      notify('Pago eliminado', 'success');
      if (settlements.length === 1 && setPage > 1) setSetPage(setPage - 1);
      else load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const addMember = async (data) => {
    const res = await api.post(`/splits/groups/${groupId}/members/`, data);
    if (res.data?.invitation_sent) {
      notify(`Miembro añadido · invitación enviada a ${res.data.invited_email}`, 'success');
    } else if (res.data?.invitation_unmatched) {
      notify('Miembro añadido, pero no hay ninguna cuenta de Payrole con ese correo.', 'danger');
    } else {
      notify('Miembro añadido', 'success');
    }
    load();
  };

  const removeMember = async (member) => {
    if (!window.confirm(`¿Quitar a ${member.name} del grupo?`)) return;
    try {
      await api.delete(`/splits/groups/${groupId}/members/${member.id}/`);
      notify('Miembro quitado', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const openInvite = () => {
    setInviteError('');
    setInviteOpen(true);
  };

  const sendInvite = async (event) => {
    event.preventDefault();
    setInviteError('');
    setInviteSaving(true);
    try {
      await api.post(`/splits/groups/${groupId}/invite/`, { email: inviteEmail.trim() });
      notify(`Invitación enviada a ${inviteEmail.trim()}`, 'success');
      setInviteOpen(false);
      setInviteEmail('');
      load();
    } catch (err) {
      setInviteError(errorMessage(err));
    } finally {
      setInviteSaving(false);
    }
  };

  const cancelInvite = async (invitation) => {
    setCancelInviteId(invitation.id);
    try {
      await api.post(`/splits/invitations/${invitation.id}/cancel/`);
      notify('Invitación cancelada', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setCancelInviteId(null);
    }
  };

  if (loading && !group && !notFound) {
    return <PageLoader text="Cargando grupo…" />;
  }

  if (notFound || (!loading && !group)) {
    return (
      <div className="app-page animate-fade-up">
        <div className="lb-panel">
          <EmptyState
            icon={HandCoins}
            title="Grupo no encontrado"
            text="Puede que lo hayas eliminado o que el enlace no sea válido."
            action={
              <Link to="/splits" className="lb-btn">
                <span className="lb-btn__label">Volver a gastos compartidos</span>
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const summary = group.summary;
  const members = group.members || [];
  const allSettled = summary.members.length > 0
    && summary.members.every((m) => Math.abs(Number(m.balance || 0)) <= 0.004);
  const pendingInvites = group.pending_invitations || [];
  const selfId = members.find((m) => m.is_self)?.id;
  const myBalance = Number(summary.my_balance || 0);
  const balanceToneClass = myBalance > 0.004 ? 'stat-card--mint' : myBalance < -0.004 ? 'stat-card--hot' : '';
  const expPages = Math.max(1, Math.ceil(expCount / PAGE_SIZE));
  const setPages = Math.max(1, Math.ceil(setCount / PAGE_SIZE));

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <p className="app-sub split-crumb">
            <Link to="/splits">Gastos compartidos</Link> · {group.currency}
          </p>
          <h1 className="app-keep-title">{group.name}</h1>
          <p className="app-sub">
            {group.description || 'Grupo de gastos compartidos'} · {members.length} miembro{members.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="app-actions">
          <Button variant="ghost" onClick={() => setSettleModal({})}>
            <ArrowLeftRight size={15} aria-hidden="true" /> Registrar pago
          </Button>
          <Button variant="primary" onClick={() => setExpenseModal({})}>
            <Plus size={16} aria-hidden="true" /> Añadir gasto
          </Button>
        </div>
      </header>

      <section className="stat-grid" aria-label="Resumen del grupo">
        <article className="stat-card stat-card--primary animate-fade-up" style={{ '--i': 0 }}>
          <div className="stat-card__top">
            <span className="stat-card__label">Total del grupo</span>
            <span className="stat-card__icon" aria-hidden="true"><Receipt size={18} /></span>
          </div>
          <p className="stat-card__value">{fmt(summary.total_spent)}</p>
          <p className="stat-card__sub">{group.currency} · {summary.expenses_count} gasto{summary.expenses_count === 1 ? '' : 's'}</p>
        </article>
        <article className="stat-card stat-card--mint animate-fade-up" style={{ '--i': 1 }}>
          <div className="stat-card__top">
            <span className="stat-card__label">Pagaste tú</span>
            <span className="stat-card__icon" aria-hidden="true"><HandCoins size={18} /></span>
          </div>
          <p className="stat-card__value">{fmt(summary.my_paid)}</p>
          <p className="stat-card__sub">{group.currency} · de tu bolsillo</p>
        </article>
        <article className="stat-card stat-card--violet animate-fade-up" style={{ '--i': 2 }}>
          <div className="stat-card__top">
            <span className="stat-card__label">Tu parte</span>
            <span className="stat-card__icon" aria-hidden="true"><Receipt size={18} /></span>
          </div>
          <p className="stat-card__value">{fmt(summary.my_share)}</p>
          <p className="stat-card__sub">{group.currency} · lo que te corresponde</p>
        </article>
        <article className={`stat-card ${balanceToneClass} animate-fade-up`} style={{ '--i': 3 }}>
          <div className="stat-card__top">
            <span className="stat-card__label">Tu balance</span>
            <span className="stat-card__icon" aria-hidden="true"><ArrowLeftRight size={18} /></span>
          </div>
          <p className="stat-card__value">
            {myBalance > 0.004
              ? `+${fmt(myBalance)}`
              : myBalance < -0.004
                ? `-(${fmt(Math.abs(myBalance))})`
                : fmt(0)}
          </p>
          <p className="stat-card__sub">
            {group.currency} · {myBalance > 0.004 ? 'te deben' : myBalance < -0.004 ? 'debes' : 'en paz'}
          </p>
        </article>
      </section>

      <div className="split-layout">
        <div className="split-side">
          <section className="lb-panel" aria-labelledby="split-balances-title">
            <div className="card-head">
              <h2 id="split-balances-title">Saldos</h2>
              <span className="section-label">{members.length} miembros</span>
            </div>
            <div className="list">
              {summary.members.map((m, i) => (
                <div key={m.id} className="list-row split-balance-row">
                  <span className={`tile ${AVATAR_TONES[i % AVATAR_TONES.length]}`} aria-hidden="true">
                    {initialOf(m.name)}
                  </span>
                  <div className="list-row__body">
                    <p className="list-row__title split-name-line">
                      <span>{m.name}</span>
                      {m.is_self && <Badge tone="violet">Tú</Badge>}
                    </p>
                    {m.email && <p className="list-row__meta">{m.email}</p>}
                  </div>
                  <Badge tone={balanceTone(m.balance)}>
                    {m.balance > 0.004
                      ? `+ ${group.currency} ${fmt(m.balance)}`
                      : m.balance < -0.004
                        ? `-(${group.currency} ${fmt(-m.balance)})`
                        : 'En paz'}
                  </Badge>
                </div>
              ))}
            </div>

            <div className="split-section">
              <p className="section-label">Liquidación sugerida</p>
              {summary.suggestions.length === 0 ? (
                <p className="entity-card__note">Todo saldado: no hay deudas pendientes en este grupo.</p>
              ) : (
                <div className="list">
                  {summary.suggestions.map((s, i) => (
                    <div key={`${s.from_member}-${s.to_member}-${i}`} className="list-row split-suggest-row">
                      <div className="list-row__body">
                        <p className="list-row__title split-suggest-title">
                          <span>{s.from_name}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                          <span>{s.to_name}</span>
                        </p>
                        <p className="list-row__meta numeric">{group.currency} {fmt(s.amount)}</p>
                      </div>
                      <Button
                        variant="emerald"
                        size="sm"
                        onClick={() => setSettleModal({
                          from_member: s.from_member,
                          to_member: s.to_member,
                          amount: s.amount,
                        })}
                        aria-label={`Registrar pago de ${s.from_name} a ${s.to_name} por ${fmt(s.amount)} ${group.currency}`}
                      >
                        Registrar pago
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="lb-panel" aria-labelledby="split-members-title">
            <div className="card-head">
              <h2 id="split-members-title">Miembros</h2>
              <span className="section-label">{members.length}</span>
            </div>
            <div className="list">
              {members.map((m, i) => (
                <div key={m.id} className="list-row split-member-row">
                  <span className={`tile ${AVATAR_TONES[i % AVATAR_TONES.length]}`} aria-hidden="true">
                    {initialOf(m.name)}
                  </span>
                  <div className="list-row__body">
                    <p className="list-row__title split-name-line">
                      <span>{m.name}</span>
                      {m.is_self && <Badge tone="violet">Tú</Badge>}
                      {m.has_account && !m.is_self && <Badge tone="cobalt">En Payrole</Badge>}
                    </p>
                    {m.email && <p className="list-row__meta">{m.email}</p>}
                  </div>
                  {!m.is_self && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--danger"
                      onClick={() => removeMember(m)}
                      aria-label={`Quitar miembro: ${m.name}`}
                      title="Quitar del grupo"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <MemberAddForm onAdd={addMember} />

            <div className="split-invite-box">
              <p className="section-label">Invitar a alguien que ya usa Payrole</p>
              <p className="entity-card__note">
                Le llegará una notificación dentro de la app para aceptar y compartir este grupo.
              </p>
              {pendingInvites.length > 0 && (
                <div className="list split-invite-list">
                  {pendingInvites.map((inv) => (
                    <div key={inv.id} className="list-row">
                      <span className="tile tile--cobalt" aria-hidden="true"><Mail size={16} /></span>
                      <div className="list-row__body">
                        <p className="list-row__title">{inv.name}</p>
                        {inv.name !== inv.email && <p className="list-row__meta">{inv.email}</p>}
                      </div>
                      <Badge tone="amber">Pendiente</Badge>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        onClick={() => cancelInvite(inv)}
                        disabled={cancelInviteId === inv.id}
                        aria-label={`Cancelar invitación a ${inv.email}`}
                        title="Cancelar invitación"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <Button variant="emerald" size="sm" onClick={openInvite}>
                <UserPlus size={15} aria-hidden="true" /> Invitar por correo
              </Button>
            </div>
          </section>

          {setCount > 0 && (
            <section className="panel" aria-labelledby="split-payments-title">
              <div className="panel__head">
                <h2 id="split-payments-title">Historial de pagos</h2>
                <span className="row-actions">
                  <span className="section-label">{setCount} pago{setCount === 1 ? '' : 's'}</span>
                  {allSettled && (
                    <Badge tone="emerald">
                      <Check size={12} aria-hidden="true" /> Todos en paz
                    </Badge>
                  )}
                </span>
              </div>
              <div className="panel__body" style={{ paddingBottom: '0.75rem' }}>
                <div className="list">
                  {settlements.map((s, i) => (
                    <div key={s.id} className="list-row">
                      <span className={`tile ${AVATAR_TONES[(i + 1) % AVATAR_TONES.length]}`} aria-hidden="true">
                        <ArrowLeftRight size={17} />
                      </span>
                      <div className="list-row__body">
                        <p className="list-row__title split-suggest-title">
                          <span>{s.from_name}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                          <span>{s.to_name}</span>
                        </p>
                        <p className="list-row__meta">
                          <span className="list-row__meta__text">
                            {new Date(s.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' })}
                            {s.direct_payment
                              ? '\u00A0· pago directo'
                              : (s.account_name ? `\u00A0· ${s.account_name}` : '')}
                            {s.notes ? `\u00A0· ${s.notes}` : ''}
                          </span>
                        </p>
                      </div>
                      <div className="split-payment-right">
                        <Badge tone="emerald">
                          <Check size={12} aria-hidden="true" /> Pagado
                        </Badge>
                        <span className="numeric split-amount-strong">{group.currency} {fmt(s.amount)}</span>
                        <button
                          type="button"
                          className="icon-btn icon-btn--danger"
                          onClick={() => removeSettlement(s)}
                          aria-label={`Eliminar pago de ${s.from_name} a ${s.to_name}`}
                          title="Eliminar pago"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <Pager page={setPage} pages={setPages} count={setCount} onPage={setSetPage} itemLabel="pagos" />
            </section>
          )}
        </div>

        <div className="split-main">
        {recurringList.length > 0 && (
          <section className="lb-panel split-recurring" aria-labelledby="split-recurring-title">
            <div className="card-head">
              <h2 id="split-recurring-title">Gastos recurrentes</h2>
              <span className="section-label">
                {recurringList.filter((r) => r.status === 'active').length} activo
                {recurringList.filter((r) => r.status === 'active').length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="entity-card__note">
              Se registran solos en la fecha y se van acumulando en los saldos del grupo.
            </p>
            <div className="list">
              {recurringList.map((r) => (
                <div key={r.id} className="list-row split-recurring-row">
                  <span className={`tile ${r.status === 'active' ? 'tile--mint' : 'tile--lemon'}`} aria-hidden="true">
                    <Repeat size={16} />
                  </span>
                  <div className="list-row__body">
                    <p className="list-row__title split-name-line">
                      <span>{r.description}</span>
                      <Badge tone={r.status === 'active' ? 'emerald' : 'amber'}>
                        {r.status === 'active' ? 'Activo' : 'Pausado'}
                      </Badge>
                      <Badge tone="sky">{RECURRING_FREQ_LABEL[r.frequency] || r.frequency}</Badge>
                    </p>
                    <p className="list-row__meta">
                      <span className="list-row__meta__text">
                        Pagó {r.paid_by_name} · Próximo {formatShortDate(r.next_date)}
                      </span>
                    </p>
                  </div>
                  <span className="numeric split-amount-strong">{group.currency} {fmt(r.amount)}</span>
                  <span className="row-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => toggleRecurring(r)}
                      aria-label={r.status === 'active' ? `Pausar gasto recurrente: ${r.description}` : `Activar gasto recurrente: ${r.description}`}
                      title={r.status === 'active' ? 'Pausar' : 'Activar'}
                    >
                      {r.status === 'active' ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setRecurringEdit(r)}
                      aria-label={`Editar gasto recurrente: ${r.description}`}
                      title="Editar"
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--danger"
                      onClick={() => removeRecurring(r)}
                      aria-label={`Eliminar gasto recurrente: ${r.description}`}
                      title="Eliminar"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="panel" aria-labelledby="split-expenses-title">
          <div className="panel__head">
            <h2 id="split-expenses-title">Gastos del grupo</h2>
            <Badge tone="neutral">{expCount} gasto{expCount === 1 ? '' : 's'}</Badge>
          </div>
          {loading ? (
            <PanelLoader text="Cargando gastos…" />
          ) : expenses.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="Sin gastos todavía"
              text="Añade el primer gasto compartido para empezar a repartir."
              action={
                <Button variant="primary" onClick={() => setExpenseModal({})}>
                  <Plus size={16} aria-hidden="true" /> Añadir gasto
                </Button>
              }
            />
          ) : (
            <>
              <p className="table-hint">Desliza para ver más columnas →</p>
              <div className="table-wrap">
                <table className="table" style={{ minWidth: 620 }}>
                  <caption className="sr-only">Gastos del grupo {group.name}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Descripción</th>
                      <th scope="col">Pagó</th>
                      <th scope="col" className="th-right">Monto</th>
                      <th scope="col" className="th-right"><span className="sr-only">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => {
                      const sharesTitle = (e.shares || [])
                        .map((s) => `${s.member_name}: ${group.currency} ${fmt(s.amount)}`)
                        .join(' · ');
                      return (
                        <tr key={e.id}>
                          <td className="cell-muted">
                            {new Date(e.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                          </td>
                          <td>
                            <span
                              className="cell-truncate"
                              style={{ display: 'block', fontWeight: 700 }}
                              title={`${e.description}${sharesTitle ? ` — Reparto: ${sharesTitle}` : ''}`}
                            >
                              {e.description}
                            </span>
                            <span className="list-row__meta" style={{ marginTop: '0.2rem' }}>
                              <Badge tone="neutral">{METHOD_LABEL[e.split_method] || e.split_method}</Badge>
                              {e.notes && <span title={e.notes}>{e.notes}</span>}
                            </span>
                          </td>
                          <td className="cell-muted">
                            {e.paid_by_name}{e.paid_by === selfId ? ' (Tú)' : ''}
                          </td>
                          <td className="cell-num">
                            <span className="split-amount-strong numeric">{e.currency} {fmt(e.amount)}</span>
                          </td>
                          <td className="cell-actions">
                            <span className="row-actions">
                              <button
                                type="button"
                                className="icon-btn"
                                onClick={() => setExpenseModal({ expense: e })}
                                aria-label={`Editar gasto: ${e.description}`}
                                title="Editar"
                              >
                                <Pencil size={15} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="icon-btn icon-btn--danger"
                                onClick={() => removeExpense(e)}
                                aria-label={`Eliminar gasto: ${e.description}`}
                                title="Eliminar"
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!loading && (
            <Pager page={expPage} pages={expPages} count={expCount} onPage={setExpPage} itemLabel="gastos" />
          )}
        </section>
        </div>
      </div>

      {expenseModal && (
        <Modal
          open
          wide
          onClose={() => setExpenseModal(null)}
          title={expenseModal.expense ? 'Editar gasto' : 'Nuevo gasto compartido'}
        >
          <ExpenseForm
            group={group}
            expense={expenseModal.expense}
            onClose={() => setExpenseModal(null)}
            onSave={(payload) => saveExpense(payload, expenseModal.expense?.id)}
          />
        </Modal>
      )}

      {settleModal && (
        <Modal open onClose={() => setSettleModal(null)} title="Registrar pago entre miembros">
          <SettlementForm
            group={group}
            accounts={accounts}
            prefill={settleModal}
            onClose={() => setSettleModal(null)}
            onSave={saveSettlement}
          />
        </Modal>
      )}

      {recurringEdit && (
        <Modal open onClose={() => setRecurringEdit(null)} title="Editar gasto recurrente">
          <RecurringExpenseEditForm
            group={group}
            recurring={recurringEdit}
            onClose={() => setRecurringEdit(null)}
            onSave={saveRecurringEdit}
          />
        </Modal>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invitar a gastos compartidos">
        <form onSubmit={sendInvite} className="form-grid">
          <p className="app-sub" style={{ marginTop: 0 }}>
            Ingresa el correo de una persona que ya tenga cuenta en Payrole. Le llegará una
            notificación dentro de la app para aceptar la invitación.
          </p>
          <Field label="Correo electrónico" hint="El correo de su cuenta en Payrole">
            <Input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="nombre@correo.com"
              required
              data-autofocus
              aria-label="Correo de la persona a invitar"
            />
          </Field>
          {inviteError && <p className="form-error" role="alert">{inviteError}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setInviteOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={inviteSaving}>
              <UserPlus size={15} aria-hidden="true" /> Enviar invitación
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function Splits() {
  const { groupId } = useParams();
  if (groupId) return <SplitGroupDetail key={groupId} groupId={groupId} />;
  return <SplitGroups />;
}
