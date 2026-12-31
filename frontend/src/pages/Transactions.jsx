import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errorMessage, getAllCached, getCached, isCanceled } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PanelLoader, Select, Textarea, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { ArrowRightLeft, Plus, Search, Trash2, Pencil, Coins, Copy } from 'lucide-react';

function fmtAmount(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STATUS_LABEL = { completed: 'Completado', pending: 'Pendiente', cancelled: 'Cancelado' };

function nowLocalInput() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const emptyForm = {
  transaction_type: 'expense',
  amount: '',
  description: '',
  date: nowLocalInput(),
  account: '',
  category: '',
  status: 'completed',
  recurring_frequency: '',
};

const FREQ_LABEL = {
  weekly: 'semana',
  biweekly: 'quincena',
  monthly: 'mes',
  yearly: 'año',
};

function nextRecurringPreview(dateStr, frequency) {
  const now = new Date();
  let chosen;
  if (dateStr) {
    const [year, month, day] = String(dateStr).slice(0, 10).split('-').map(Number);
    chosen = new Date(year, month - 1, day);
  } else {
    chosen = now;
  }
  const result = new Date(chosen.getFullYear(), chosen.getMonth(), chosen.getDate());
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
  return result;
}

const PAGE_SIZE = 10;
const CATEGORY_PALETTE = ['#92fcf8', '#1efc70', '#fcd800', '#fc0001', '#8b5cf6', '#ff8a3d'];

export default function Transactions() {
  const notify = useToast();
  const [list, setList] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [categories, setCategories] = useState([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [payTx, setPayTx] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', notes: '' });
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState('');
  const [catCreating, setCatCreating] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState('');

  const forceNextRef = useRef(false);
  const reload = () => setReloadKey((k) => k + 1);
  const debouncedSearch = useDebouncedValue(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    const force = forceNextRef.current;
    forceNextRef.current = false;
    getCached(
      '/transactions/transactions/',
      {
        params: { page, transaction_type: typeFilter || undefined, search: debouncedSearch || undefined },
        signal: controller.signal,
      },
      { ttl: 10000, force }
    )
      .then((r) => {
        setList(r.data.results || r.data);
        setCount(r.data.count ?? r.data.length);
      })
      .catch((err) => {
        if (!isCanceled(err)) notify(errorMessage(err), 'danger');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, typeFilter, debouncedSearch, reloadKey, notify]);

  useEffect(() => {
    let active = true;
    getAllCached('/accounts/accounts/', {}, { ttl: 60000 })
      .then((rows) => { if (active) setAccounts(rows); })
      .catch(() => {})
      .finally(() => { if (active) setAccountsLoaded(true); });
    getAllCached('/transactions/categories/', {}, { ttl: 60000 })
      .then((rows) => { if (active) setCategories(rows); })
      .catch(() => {})
      .finally(() => { if (active) setCategoriesLoaded(true); });
    return () => { active = false; };
  }, []);

  const preferredAccount = () => (
    accounts.find((a) => a.is_default && a.is_active !== false)
    || accounts.find((a) => a.is_active !== false)
    || accounts[0]
  );

  const firstCategoryFor = (type) => (
    categories.find((c) => !c.transaction_type || c.transaction_type === type)?.id || ''
  );

  // Accesos directos del dashboard/topbar: /transactions?nuevo=gasto|ingreso
  useEffect(() => {
    const nuevo = searchParams.get('nuevo');
    if (!nuevo || !accountsLoaded || !categoriesLoaded) return;
    const type = nuevo === 'ingreso' || nuevo === 'income' ? 'income' : 'expense';
    const preferred = preferredAccount();
    setForm({
      ...emptyForm,
      transaction_type: type,
      account: preferred?.id || '',
      category: firstCategoryFor(type),
      date: nowLocalInput(),
    });
    setError('');
    setCatCreating(false);
    setModal('create');
    const next = new URLSearchParams(searchParams);
    next.delete('nuevo');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, accountsLoaded, categoriesLoaded, accounts, categories, setSearchParams]);

  // Revalidación silenciosa en segundo plano
  useAutoRefresh(() => {
    forceNextRef.current = true;
    setReloadKey((k) => k + 1);
  }, 45000);

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const hasFilters = Boolean(search || typeFilter);
  const isDebouncing = search !== debouncedSearch;

  const openCreate = (type = 'expense') => {
    const preferred = preferredAccount();
    setForm({
      ...emptyForm,
      transaction_type: type,
      account: preferred?.id || '',
      category: firstCategoryFor(type),
      date: nowLocalInput(),
    });
    setError('');
    setCatCreating(false);
    setCatError('');
    setNewCategoryName('');
    setModal('create');
  };

  const openDuplicate = (t) => {
    setForm({
      transaction_type: t.transaction_type,
      amount: Number(t.amount),
      description: t.description,
      date: nowLocalInput(),
      account: t.account,
      category: t.category || '',
      status: t.status,
      recurring_frequency: '',
    });
    setError('');
    setCatCreating(false);
    setCatError('');
    setNewCategoryName('');
    setModal('create');
  };

  const openEdit = (t) => {
    setForm({
      id: t.id,
      transaction_type: t.transaction_type,
      amount: Number(t.amount),
      description: t.description,
      date: t.date.slice(0, 16),
      account: t.account,
      category: t.category || '',
      status: t.status,
      recurring_frequency: '',
    });
    setError('');
    setCatCreating(false);
    setCatError('');
    setNewCategoryName('');
    setModal('form');
  };

  const visibleCategories = categories.filter(
    (c) => !c.transaction_type || c.transaction_type === form.transaction_type
  );
  const showCategoryCreate = catCreating || visibleCategories.length === 0;

  const changeTransactionType = (transactionType) => {
    setForm((prev) => {
      const selected = categories.find((c) => String(c.id) === String(prev.category));
      const stillValid = selected && (!selected.transaction_type || selected.transaction_type === transactionType);
      const fallback = categories.find((c) => !c.transaction_type || c.transaction_type === transactionType);
      return {
        ...prev,
        transaction_type: transactionType,
        category: stillValid ? prev.category : (fallback?.id || ''),
        recurring_frequency: transactionType === 'income' ? prev.recurring_frequency : '',
      };
    });
  };

  const createCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) {
      setCatError('Escribe un nombre para la categoría.');
      return;
    }
    setCatSaving(true);
    setCatError('');
    try {
      const sameTypeCount = categories.filter((c) => c.transaction_type === form.transaction_type).length;
      const res = await api.post('/transactions/categories/', {
        name,
        transaction_type: form.transaction_type,
        color: CATEGORY_PALETTE[sameTypeCount % CATEGORY_PALETTE.length],
      });
      const created = res.data;
      setCategories((prev) => [...prev, created]);
      setForm((prev) => ({ ...prev, category: created.id }));
      setNewCategoryName('');
      setCatCreating(false);
      notify(`Categoría «${created.name}» creada`, 'success');
    } catch (err) {
      setCatError(errorMessage(err));
    } finally {
      setCatSaving(false);
    }
  };

  const save = async () => {
    setError('');
    if (!form.description.trim()) {
      setError('La descripción es obligatoria.');
      return;
    }
    if (!(Number(form.amount) > 0)) {
      setError('El monto debe ser mayor que cero.');
      return;
    }
    if (!form.category) {
      setError('La categoría es obligatoria.');
      return;
    }
    setSaving(true);
    try {
      const recurring = !form.id && form.transaction_type === 'income' && form.recurring_frequency;
      const payload = {
        transaction_type: form.transaction_type,
        amount: form.amount,
        description: form.description,
        date: form.date,
        account: form.account,
        category: form.category || null,
        status: form.status,
        ...(recurring ? { recurring_frequency: form.recurring_frequency } : {}),
      };
      if (form.id) await api.patch(`/transactions/transactions/${form.id}/`, payload);
      else await api.post('/transactions/transactions/', payload);
      setModal(null);
      notify(
        form.id
          ? 'Transacción actualizada'
          : recurring
            ? 'Ingreso registrado; se repetirá automáticamente'
            : 'Transacción creada',
        'success'
      );
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t) => {
    if (!window.confirm(`¿Eliminar la transacción «${t.description}»?`)) return;
    try {
      await api.delete(`/transactions/transactions/${t.id}/`);
      notify('Transacción eliminada', 'success');
      reload();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const openPay = (t) => {
    setPayTx(t);
    setPayForm({ amount: '', notes: '' });
    setPayError('');
  };

  const savePartial = async () => {
    setPaySaving(true);
    setPayError('');
    try {
      await api.post(`/transactions/transactions/${payTx.id}/partial-payments/`, {
        amount: payForm.amount,
        notes: payForm.notes,
      });
      setPayTx(null);
      notify('Abono registrado', 'success');
      reload();
    } catch (err) {
      setPayError(errorMessage(err));
    } finally {
      setPaySaving(false);
    }
  };

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Transacciones</h1>
          <p className="app-sub">
            {count} movimientos registrados ·{' '}
            <Link to="/recurring" className="lb-link">Gestionar ingresos recurrentes</Link>
          </p>
        </div>
        <div className="app-actions">
          <Button variant="emerald" onClick={() => openCreate('income')}>
            <ArrowRightLeft size={16} aria-hidden="true" /> Ingreso
          </Button>
          <Button variant="primary" onClick={() => openCreate('expense')}>
            <Plus size={16} aria-hidden="true" /> Egreso
          </Button>
        </div>
      </header>

      <div className="app-toolbar">
        <div className="app-search" aria-busy={isDebouncing}>
          <Search size={16} aria-hidden="true" />
          <Input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar por descripción…"
            aria-label="Buscar transacciones por descripción"
          />
          {isDebouncing && <span className="lb-spinner app-search__spinner" aria-hidden="true" />}
        </div>
        <Segmented
          ariaLabel="Filtrar por tipo de movimiento"
          value={typeFilter}
          onChange={(v) => { setLoading(true); setTypeFilter(v); setPage(1); }}
          options={[
            { value: '', label: 'Todas' },
            { value: 'income', label: 'Ingresos' },
            { value: 'expense', label: 'Egresos' },
          ]}
        />
      </div>

      <div className="panel">
        {loading ? (
          <PanelLoader text="Cargando movimientos…" />
        ) : list.length === 0 ? (
          <EmptyState
            icon={ArrowRightLeft}
            title={hasFilters ? 'Sin resultados' : 'Sin movimientos'}
            text={hasFilters ? 'Prueba con otro término de búsqueda o cambia el filtro.' : 'Registra tu primer ingreso o egreso.'}
            action={!hasFilters && (
              <Button onClick={() => openCreate('expense')}>
                <Plus size={16} aria-hidden="true" /> Nuevo egreso
              </Button>
            )}
          />
        ) : (
          <>
          <p className="table-hint">Desliza para ver más columnas →</p>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Listado de transacciones</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Categoría</th>
                  <th scope="col">Cuenta</th>
                  <th scope="col" className="th-right">Monto</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="th-right"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id}>
                    <td className="cell-muted">
                      {new Date(t.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                    </td>
                    <td className="cell-truncate" title={t.description}>{t.description}</td>
                    <td className="cell-muted">{t.category_name || '—'}</td>
                    <td className="cell-muted">{t.account_name || '—'}</td>
                    <td className="cell-num">
                      <span className={`amount-pill ${t.transaction_type === 'income' ? 'amount-pill--in' : 'amount-pill--out'}`}>
                        {t.transaction_type === 'income' ? '+' : '−'} {fmtAmount(t.amount)}
                      </span>
                    </td>
                    <td>
                      <Badge tone={t.status === 'completed' ? 'emerald' : t.status === 'pending' ? 'amber' : 'neutral'}>
                        {STATUS_LABEL[t.status] || t.status}
                        {t.status === 'pending' && t.paid_amount > 0 && ` · ${((t.paid_amount / t.amount) * 100).toFixed(0)}%`}
                      </Badge>
                    </td>
                    <td className="cell-actions">
                      <span className="row-actions">
                        {t.status === 'pending' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openPay(t)}
                            aria-label={`Abonar a ${t.description}`}
                            title="Abonar parcial"
                          >
                            <Coins size={14} aria-hidden="true" /> Abonar
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => openDuplicate(t)}
                          aria-label={`Duplicar transacción: ${t.description}`}
                          title="Duplicar"
                          className="icon-btn"
                        >
                          <Copy size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          aria-label={`Editar transacción: ${t.description}`}
                          title="Editar"
                          className="icon-btn"
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(t)}
                          aria-label={`Eliminar transacción: ${t.description}`}
                          title="Eliminar"
                          className="icon-btn icon-btn--danger"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {!loading && (
          <Pager
            page={page}
            pages={pages}
            count={count}
            onPage={(p) => { setLoading(true); setPage(p); }}
            itemLabel="movimientos"
          />
        )}
      </div>

      <Modal open={modal !== null} onClose={() => setModal(null)} title={form.id ? 'Editar transacción' : 'Nueva transacción'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="form-grid">
          <div className="form-grid form-grid--2">
            <Field label="Tipo">
              <Select
                value={form.transaction_type}
                onChange={(e) => changeTransactionType(e.target.value)}
              >
                <option value="expense">Egreso</option>
                <option value="income">Ingreso</option>
              </Select>
            </Field>
            <Field label="Estado">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="completed">Completado</option>
                <option value="pending">Pendiente</option>
                <option value="cancelled">Cancelado</option>
              </Select>
            </Field>
          </div>
          <Field label="Descripción">
            <Textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
              placeholder="ej. Nómina, supermercado…"
            />
          </Field>
          <div className="form-grid form-grid--2">
            <Field label="Monto" className="app-field--full">
              <Input
                type="number"
                step="any"
                min="0.00000001"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                required
              />
            </Field>
            <Field label="Fecha" className="app-field--full">
              <Input
                type="datetime-local"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                required
              />
            </Field>
          </div>
          <div className="form-grid form-grid--2">
            <Field label="Cuenta">
              <Select value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} required>
                <option value="">Selecciona…</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </Select>
            </Field>
            <div className="app-field">
              <label className="app-field__label" htmlFor="tx-category-select">
                <span>Categoría</span>
              </label>
              <div className="app-cat-row">
                <Select
                  id="tx-category-select"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  required
                >
                  <option value="">Selecciona una categoría…</option>
                  {visibleCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => { setCatCreating((v) => !v); setCatError(''); }}
                  aria-label={catCreating ? 'Cerrar nueva categoría' : 'Crear nueva categoría'}
                  title="Nueva categoría"
                  aria-expanded={showCategoryCreate}
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
              </div>
              {showCategoryCreate && (
                <div className="app-cat-new">
                  <Input
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder={`Nueva categoría de ${form.transaction_type === 'income' ? 'ingreso' : 'egreso'}`}
                    aria-label="Nombre de la nueva categoría"
                    maxLength={100}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        createCategory();
                      }
                    }}
                  />
                  <Button size="sm" onClick={createCategory} loading={catSaving}>Crear</Button>
                </div>
              )}
              {catError && <span className="form-error" role="alert">{catError}</span>}
              <span className="app-field__hint">Obligatoria · pulsa + para crear una categoría</span>
            </div>
          </div>
          {form.transaction_type === 'income' && !form.id && (
            <div className="app-recurring-option">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(form.recurring_frequency)}
                  onChange={(e) => setForm({
                    ...form,
                    recurring_frequency: e.target.checked ? 'monthly' : '',
                  })}
                />
                Repetir este ingreso automáticamente
              </label>
              {form.recurring_frequency && (
                <>
                  <Field label="Frecuencia">
                    <Select
                      value={form.recurring_frequency}
                      onChange={(e) => setForm({ ...form, recurring_frequency: e.target.value })}
                    >
                      <option value="weekly">Semanal</option>
                      <option value="biweekly">Quincenal</option>
                      <option value="monthly">Mensual</option>
                      <option value="yearly">Anual</option>
                    </Select>
                  </Field>
                  <p className="app-field__hint">
                    Se registrará solo en la cuenta cada {FREQ_LABEL[form.recurring_frequency]}. Próximo:{' '}
                    <b>
                      {nextRecurringPreview(form.date, form.recurring_frequency).toLocaleDateString('es-VE', {
                        day: 'numeric', month: 'short', year: 'numeric',
                      })}
                    </b>
                    . Este ingreso cuenta como el primero.
                  </p>
                </>
              )}
            </div>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setModal(null)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{form.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!payTx} onClose={() => setPayTx(null)} title={`Abonar a: ${payTx?.description || ''}`}>
        <form onSubmit={(e) => { e.preventDefault(); savePartial(); }} className="form-grid">
          <div className="summary-box">
            <div className="summary-row">
              <span>Monto total</span>
              <span>{fmtAmount(payTx?.amount)}</span>
            </div>
            <div className="summary-row">
              <span>Abonado</span>
              <span>+{fmtAmount(payTx?.paid_amount || 0)}</span>
            </div>
            <div className="summary-row">
              <span>Restante</span>
              <span>{fmtAmount(payTx?.remaining || 0)}</span>
            </div>
          </div>
          <Field label="Abono a registrar" hint={`Máximo ${fmtAmount(payTx?.remaining || 0)}`}>
            <Input
              type="number"
              step="any"
              min="0.00000001"
              max={payTx?.remaining}
              value={payForm.amount}
              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
              required
            />
          </Field>
          <Field label="Notas" hint="Opcional">
            <Input
              value={payForm.notes}
              onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
              placeholder="ej. primera mitad"
            />
          </Field>
          {payError && <p className="form-error" role="alert">{payError}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setPayTx(null)}>Cancelar</Button>
            <Button type="submit" loading={paySaving}>
              <Coins size={15} aria-hidden="true" /> Registrar abono
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
