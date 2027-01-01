import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errorMessage, getAllCached, getCached, isCanceled } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, PanelLoader, Select, Textarea, Pager, Segmented } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { ArrowRightLeft, Plus, Search, Trash2, Pencil, Coins, Copy, Palette, Check, X } from 'lucide-react';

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
const CATEGORY_PALETTE = ['#92fcf8', '#1efc70', '#fcd800', '#fc0001', '#8b5cf6', '#ff8a3d', '#3b82f6', '#ec4899'];

function safeColor(color, fallback = CATEGORY_PALETTE[0]) {
  return /^#[0-9a-fA-F]{6}$/.test(color || '') ? color.toLowerCase() : fallback;
}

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
  const [newCategoryColor, setNewCategoryColor] = useState(CATEGORY_PALETTE[0]);
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState('');
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [catTab, setCatTab] = useState('expense');
  const [catNew, setCatNew] = useState({ name: '', color: CATEGORY_PALETTE[0] });
  const [catNewSaving, setCatNewSaving] = useState(false);
  const [catNewError, setCatNewError] = useState('');
  const [catBusyId, setCatBusyId] = useState(null);
  const [catEditingId, setCatEditingId] = useState(null);
  const [catEditName, setCatEditName] = useState('');
  const [catEditError, setCatEditError] = useState('');

  const pendingColorRef = useRef(new Map());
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

  const nextCategoryColor = (type) => {
    const count = categories.filter((c) => c.transaction_type === type).length;
    return CATEGORY_PALETTE[count % CATEGORY_PALETTE.length];
  };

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

  useEffect(() => {
    if (searchParams.get('categorias') !== '1') return;
    setCatManagerOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('categorias');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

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
    setNewCategoryColor(nextCategoryColor(type));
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
    setNewCategoryColor(nextCategoryColor(t.transaction_type));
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
    setNewCategoryColor(nextCategoryColor(t.transaction_type));
    setModal('form');
  };

  const visibleCategories = categories.filter(
    (c) => !c.transaction_type || c.transaction_type === form.transaction_type
  );
  const managerCategories = categories.filter((c) => c.transaction_type === catTab);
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

  const sortCategories = (rows) => [...rows].sort((a, b) => a.name.localeCompare(b.name));

  const createCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) {
      setCatError('Escribe un nombre para la categoría.');
      return;
    }
    setCatSaving(true);
    setCatError('');
    try {
      const res = await api.post('/transactions/categories/', {
        name,
        transaction_type: form.transaction_type,
        color: safeColor(newCategoryColor, nextCategoryColor(form.transaction_type)),
      });
      const created = res.data;
      setCategories((prev) => sortCategories([...prev, created]));
      setForm((prev) => ({ ...prev, category: created.id }));
      setNewCategoryName('');
      setNewCategoryColor(nextCategoryColor(form.transaction_type));
      setCatCreating(false);
      notify(`Categoría «${created.name}» creada`, 'success');
    } catch (err) {
      setCatError(errorMessage(err));
    } finally {
      setCatSaving(false);
    }
  };

  const openCategoryManager = (type = 'expense') => {
    setCatTab(type);
    setCatNew({ name: '', color: nextCategoryColor(type) });
    setCatNewError('');
    setCatEditError('');
    setCatEditingId(null);
    setCatManagerOpen(true);
  };

  const createManagedCategory = async () => {
    const name = catNew.name.trim();
    if (!name) {
      setCatNewError('Escribe un nombre para la categoría.');
      return;
    }
    setCatNewSaving(true);
    setCatNewError('');
    try {
      const res = await api.post('/transactions/categories/', {
        name,
        transaction_type: catTab,
        color: safeColor(catNew.color, nextCategoryColor(catTab)),
      });
      setCategories((prev) => sortCategories([...prev, res.data]));
      setCatNew({ name: '', color: nextCategoryColor(catTab) });
      notify(`Categoría «${res.data.name}» creada`, 'success');
    } catch (err) {
      setCatNewError(errorMessage(err));
    } finally {
      setCatNewSaving(false);
    }
  };

  const startEditCategory = (cat) => {
    setCatEditingId(cat.id);
    setCatEditName(cat.name);
    setCatEditError('');
  };

  const cancelEditCategory = () => {
    setCatEditingId(null);
    setCatEditName('');
    setCatEditError('');
  };

  const saveCategoryEdit = async (cat) => {
    const name = catEditName.trim();
    if (!name) {
      setCatEditError('El nombre de la categoría es obligatorio.');
      return;
    }
    setCatBusyId(cat.id);
    setCatEditError('');
    try {
      const res = await api.patch(`/transactions/categories/${cat.id}/`, { name });
      setCategories((prev) => sortCategories(prev.map((c) => (c.id === cat.id ? res.data : c))));
      setCatEditingId(null);
      setCatEditName('');
      notify('Categoría actualizada', 'success');
      reload();
    } catch (err) {
      setCatEditError(errorMessage(err));
    } finally {
      setCatBusyId(null);
    }
  };

  const handleCategoryColorChange = (cat, color) => {
    if (!pendingColorRef.current.has(cat.id)) {
      pendingColorRef.current.set(cat.id, safeColor(cat.color));
    }
    setCategories((prev) => prev.map((c) => (c.id === cat.id ? { ...c, color } : c)));
  };

  const commitCategoryColor = async (catId, color) => {
    const original = pendingColorRef.current.get(catId);
    if (original === undefined) return;
    pendingColorRef.current.delete(catId);
    const next = safeColor(color, original);
    if (next === original) return;
    setCatBusyId(catId);
    try {
      const res = await api.patch(`/transactions/categories/${catId}/`, { color: next });
      setCategories((prev) => prev.map((c) => (c.id === catId ? res.data : c)));
      notify('Color de categoría actualizado', 'success');
      reload();
    } catch (err) {
      setCategories((prev) => prev.map((c) => (c.id === catId ? { ...c, color: original } : c)));
      notify(errorMessage(err), 'danger');
    } finally {
      setCatBusyId(null);
    }
  };

  const deleteCategory = async (cat) => {
    if (!window.confirm(`¿Eliminar la categoría «${cat.name}»? Las transacciones que la usan quedarán sin categoría.`)) return;
    setCatBusyId(cat.id);
    try {
      await api.delete(`/transactions/categories/${cat.id}/`);
      const remaining = categories.filter((c) => c.id !== cat.id);
      setCategories(remaining);
      setForm((prev) => {
        if (String(prev.category) !== String(cat.id)) return prev;
        const fallback = remaining.find((c) => !c.transaction_type || c.transaction_type === prev.transaction_type);
        return { ...prev, category: fallback?.id || '' };
      });
      if (catEditingId === cat.id) cancelEditCategory();
      notify('Categoría eliminada', 'success');
      reload();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setCatBusyId(null);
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
          <Button variant="ghost" onClick={() => openCategoryManager('expense')}>
            <Palette size={16} aria-hidden="true" /> Categorías
          </Button>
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
                    <td className="cell-muted">
                      {t.category_name ? (
                        <span className="app-cat-label">
                          <i
                            className="app-cat-dot"
                            style={{ background: safeColor(t.category_color, '#3b82f6') }}
                            aria-hidden="true"
                          />
                          {t.category_name}
                        </span>
                      ) : '-'}
                    </td>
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
                placeholder="0,00"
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
                  <input
                    type="color"
                    className="app-color-input"
                    value={safeColor(newCategoryColor)}
                    onChange={(e) => setNewCategoryColor(e.target.value)}
                    aria-label="Color de la nueva categoría"
                    title="Color de la categoría"
                  />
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
              <span className="app-field__hint">Obligatoria · pulsa + para crear una categoría o el botón Categorías para editarlas</span>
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
              placeholder="0,00"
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

      <Modal
        open={catManagerOpen}
        onClose={() => {
          setCatManagerOpen(false);
          cancelEditCategory();
          setCatNewError('');
          pendingColorRef.current.clear();
        }}
        title="Categorías"
        wide
      >
        <div className="app-cat-manager">
          <p className="app-sub">
            Edita nombres, elige el color de cada categoría para la gráfica del dashboard
            o elimina las que ya no uses. Las transacciones existentes se conservan.
          </p>
          <Segmented
            ariaLabel="Tipo de categorías a gestionar"
            value={catTab}
            onChange={(value) => {
              setCatTab(value);
              setCatNew({ name: '', color: nextCategoryColor(value) });
              setCatNewError('');
              cancelEditCategory();
            }}
            options={[
              { value: 'expense', label: 'Egresos' },
              { value: 'income', label: 'Ingresos' },
            ]}
          />
          <div className="app-cat-manager__add">
            <input
              type="color"
              className="app-color-input"
              value={safeColor(catNew.color)}
              onChange={(e) => setCatNew((prev) => ({ ...prev, color: e.target.value }))}
              aria-label="Color de la nueva categoría"
              title="Color de la nueva categoría"
            />
            <Input
              value={catNew.name}
              onChange={(e) => setCatNew((prev) => ({ ...prev, name: e.target.value }))}
              placeholder={`Nueva categoría de ${catTab === 'income' ? 'ingreso' : 'egreso'}`}
              aria-label="Nombre de la nueva categoría"
              maxLength={100}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  createManagedCategory();
                }
              }}
            />
            <Button onClick={createManagedCategory} loading={catNewSaving}>Crear</Button>
          </div>
          <div className="app-cat-manager__palette" role="group" aria-label="Colores rápidos">
            {CATEGORY_PALETTE.map((color) => (
              <button
                key={color}
                type="button"
                className={`app-color-swatch ${safeColor(catNew.color) === color ? 'is-active' : ''}`}
                style={{ background: color }}
                aria-label={`Usar color ${color}`}
                title={color}
                onClick={() => setCatNew((prev) => ({ ...prev, color }))}
              />
            ))}
          </div>
          {catNewError && <p className="form-error" role="alert">{catNewError}</p>}
          <ul className="app-cat-manager__list">
            {managerCategories.map((cat) => {
              const editing = catEditingId === cat.id;
              const busy = catBusyId === cat.id;
              return (
                <li key={cat.id} className="app-cat-manager__row">
                  <input
                    type="color"
                    className="app-color-input"
                    value={safeColor(cat.color)}
                    onChange={(e) => handleCategoryColorChange(cat, e.target.value)}
                    onBlur={(e) => commitCategoryColor(cat.id, e.target.value)}
                    disabled={busy}
                    aria-label={`Color de ${cat.name}`}
                    title="Elegir color de la categoría"
                  />
                  {editing ? (
                    <div className="app-cat-manager__edit">
                      <Input
                        value={catEditName}
                        onChange={(e) => setCatEditName(e.target.value)}
                        placeholder="Nombre de la categoría"
                        aria-label={`Nuevo nombre para ${cat.name}`}
                        maxLength={100}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveCategoryEdit(cat);
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEditCategory();
                          }
                        }}
                      />
                      {catEditError && <span className="form-error" role="alert">{catEditError}</span>}
                    </div>
                  ) : (
                    <span className="app-cat-manager__name">
                      <i className="app-cat-dot" style={{ background: safeColor(cat.color) }} aria-hidden="true" />
                      {cat.name}
                    </span>
                  )}
                  <div className="app-cat-manager__actions">
                    {editing ? (
                      <>
                        <Button
                          size="sm"
                          variant="emerald"
                          loading={busy}
                          disabled={busy}
                          onClick={() => saveCategoryEdit(cat)}
                        >
                          <Check size={14} aria-hidden="true" /> Guardar
                        </Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={cancelEditCategory}>
                          <X size={14} aria-hidden="true" /> Cancelar
                        </Button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={busy}
                          onClick={() => startEditCategory(cat)}
                          aria-label={`Editar nombre de la categoría: ${cat.name}`}
                          title="Editar nombre"
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn--danger"
                          disabled={busy}
                          onClick={() => deleteCategory(cat)}
                          aria-label={`Eliminar categoría: ${cat.name}`}
                          title="Eliminar"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
            {managerCategories.length === 0 && (
              <li className="app-sub">Aún no hay categorías de este tipo.</li>
            )}
          </ul>
        </div>
      </Modal>
    </div>
  );
}
