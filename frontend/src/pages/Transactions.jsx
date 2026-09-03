import { useEffect, useMemo, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Badge, Button, EmptyState, Field, Input, Modal, Select, Textarea, Pager } from '../components/ui';
import { ArrowRightLeft, Plus, Search, Trash2, Pencil, Coins } from 'lucide-react';

function fmtAmount(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const emptyForm = {
  transaction_type: 'expense',
  amount: '',
  description: '',
  date: new Date().toISOString().slice(0, 16),
  account: '',
  category: '',
  status: 'completed',
};

const PAGE_SIZE = 10;

export default function Transactions() {
  const [list, setList] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [payTx, setPayTx] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', notes: '' });
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState('');

  const load = () =>
    Promise.all([
      api.get('/transactions/transactions/', { params: { page } }).then((r) => {
        setList(r.data.results || r.data);
        setCount(r.data.count ?? r.data.length);
      }),
      api.get('/accounts/accounts/').then((r) => setAccounts(r.data.results || r.data)),
      api.get('/transactions/categories/').then((r) => setCategories(r.data.results || r.data)),
    ]).finally(() => setLoading(false));

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get('/transactions/transactions/', { params: { page, transaction_type: typeFilter || undefined, search: search || undefined } })
      .then((r) => {
        if (cancelled) return;
        setList(r.data.results || r.data);
        setCount(r.data.count ?? r.data.length);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [page, typeFilter, search]);

  useEffect(() => {
    api.get('/accounts/accounts/').then((r) => setAccounts(r.data.results || r.data));
    api.get('/transactions/categories/').then((r) => setCategories(r.data.results || r.data));
  }, []);

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  const openCreate = (type = 'expense') => {
    setForm({ ...emptyForm, transaction_type: type, account: accounts[0]?.id || '', date: new Date().toISOString().slice(0, 16) });
    setError('');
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
    });
    setError('');
    setModal('form');
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, category: form.category || null };
      if (form.id) await api.patch(`/transactions/transactions/${form.id}/`, payload);
      else await api.post('/transactions/transactions/', payload);
      setModal(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('¿Eliminar esta transacción?')) return;
    await api.delete(`/transactions/transactions/${id}/`);
    load();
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
      load();
    } catch (err) {
      setPayError(errorMessage(err));
    } finally {
      setPaySaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Transacciones</h1>
          <p className="text-sm text-mote mt-1">{count} movimientos</p>
        </div>
        <div className="flex gap-2">
          <Button variant="emerald" onClick={() => openCreate('income')}><ArrowRightLeft size={16} /> Ingreso</Button>
          <Button variant="primary" onClick={() => openCreate('expense')}><Plus size={16} /> Gasto</Button>
        </div>
      </header>

      <div className="flex gap-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar por descripción..."
            className="pl-9"
          />
        </div>
        <div className="flex rounded-xl border border-line overflow-hidden">
          {[['', 'Todas'], ['income', 'Ingresos'], ['expense', 'Gastos']].map(([v, label]) => (
            <button
              key={v}
              onClick={() => { setTypeFilter(v); setPage(1); }}
              aria-pressed={typeFilter === v}
              className={`h-10 px-4 text-sm font-medium transition ${
                typeFilter === v ? 'bg-violet-600/20 text-violet-200' : 'text-mote hover:text-ink bg-white/5'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="glass overflow-hidden shadow-lift">
        {loading ? (
          <div className="p-10 text-center text-mote text-sm">Cargando...</div>
        ) : list.length === 0 ? (
          <EmptyState icon={ArrowRightLeft} title="Sin movimientos" text="Registra tu primer ingreso o gasto." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-faint">
                  <th className="px-5 py-4 font-semibold">Fecha</th>
                  <th className="px-5 py-4 font-semibold">Descripción</th>
                  <th className="px-5 py-4 font-semibold">Categoría</th>
                  <th className="px-5 py-4 font-semibold">Cuenta</th>
                  <th className="px-5 py-4 font-semibold text-right">Monto</th>
                  <th className="px-5 py-4 font-semibold">Estado</th>
                  <th className="px-5 py-4 font-semibold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((t) => (
                  <tr key={t.id} className="group hover:bg-white/5 transition">
                    <td className="px-5 py-3.5 text-mote whitespace-nowrap">
                      {new Date(t.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
                    </td>
                    <td className="px-5 py-3.5 font-medium text-ink max-w-[280px] truncate">{t.description}</td>
                    <td className="px-5 py-3.5 text-mote">{t.category_name || '—'}</td>
                    <td className="px-5 py-3.5 text-mote">{t.account_name || '—'}</td>
                    <td className={`px-5 py-3.5 numeric text-right font-semibold whitespace-nowrap ${t.transaction_type === 'income' ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {t.transaction_type === 'income' ? '+' : '−'} {fmtAmount(t.amount)}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={t.status === 'completed' ? 'emerald' : t.status === 'pending' ? 'amber' : 'neutral'}>
                        {t.status}
                        {t.status === 'pending' && t.paid_amount > 0 && ` · ${((t.paid_amount / t.amount) * 100).toFixed(0)}%`}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition">
                        {t.status === 'pending' && (
                          <button onClick={() => openPay(t)} aria-label="Abonar" title="Abonar parcial" className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg text-faint hover:text-amber-300 hover:bg-amber-400/10 transition text-xs font-medium">
                            <Coins size={14} /> Abonar
                          </button>
                        )}
                        <button onClick={() => openEdit(t)} aria-label="Editar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-ink hover:bg-white/10"><Pencil size={14} /></button>
                        <button onClick={() => remove(t.id)} aria-label="Eliminar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-rose-400 hover:bg-rose-500/10"><Trash2 size={14} /></button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="movimientos" />}
      </div>

      <Modal open={modal} onClose={() => setModal(null)} title={form.id ? 'Editar transacción' : 'Nueva transacción'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" error={error}>
              <Select
                value={form.transaction_type}
                onChange={(e) => setForm({ ...form, transaction_type: e.target.value })}
              >
                <option value="expense">Gasto</option>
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
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required placeholder="ej. Nómina, supermercado..." />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Monto">
              <Input type="number" step="any" min="0.00000001" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
            </Field>
            <Field label="Fecha">
              <Input type="datetime-local" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cuenta">
              <Select value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} required>
                <option value="">Selecciona...</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </Select>
            </Field>
            <Field label="Categoría" hint="Opcional">
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">Sin categoría</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModal(null)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{form.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!payTx} onClose={() => setPayTx(null)} title={`Abonar a: ${payTx?.description || ''}`}>
        <form onSubmit={(e) => { e.preventDefault(); savePartial(); }} className="space-y-4">
          <div className="rounded-xl border border-line bg-white/5 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-mote">Monto total</span>
              <span className="numeric font-semibold text-ink">{fmtAmount(payTx?.amount)}</span>
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-mote">Abonado</span>
              <span className="numeric text-emerald-300 font-semibold">+{fmtAmount(payTx?.paid_amount || 0)}</span>
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-mote">Restante</span>
              <span className={`numeric font-semibold ${(payTx?.remaining || 0) > 0 ? 'text-amber-300' : 'text-ink'}`}>
                {fmtAmount(payTx?.remaining || 0)}
              </span>
            </div>
          </div>
          <Field label="Abono a registrar" hint={`Máximo ${fmtAmount(payTx?.remaining || 0)}`}>
            <Input type="number" step="any" min="0.00000001" max={payTx?.remaining} value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required autoFocus />
          </Field>
          <Field label="Notas" hint="Opcional">
            <Input value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} placeholder="ej. primera mitad" />
          </Field>
          {payError && <p className="text-sm text-rose-400">{payError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setPayTx(null)}>Cancelar</Button>
            <Button type="submit" loading={paySaving}><Coins size={15} /> Registrar abono</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
