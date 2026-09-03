import { useEffect, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Button, EmptyState, Field, Input, Modal, Select, Pager } from '../components/ui';
import { Landmark, Plus, Pencil, Trash2 } from 'lucide-react';

const emptyForm = { name: '', account_type: 'bank', currency: 'USD', balance: '' };
const PAGE_SIZE = 10;
const typeLabel = {
  cash: 'Efectivo', bank: 'Banco', crypto: 'Crypto', paypal: 'PayPal', card: 'Tarjeta', other: 'Otro',
};
const typeTone = {
  cash: 'emerald', bank: 'sky', crypto: 'violet', paypal: 'sky', card: 'violet', other: 'neutral',
};

function fmt(v) { return Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); }

export default function Accounts() {
  const [list, setList] = useState([]);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = (p = page) =>
    api.get('/accounts/accounts/', { params: { page: p } }).then((r) => {
      setList(r.data.results || r.data);
      setCount(r.data.count ?? r.data.length);
    });
  useEffect(() => { load(); }, [page]);

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  const openForm = (a) => {
    setForm(a ? {
      id: a.id, name: a.name, account_type: a.account_type, currency: a.currency, balance: Number(a.balance),
    } : emptyForm);
    setError('');
    setModal(true);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      if (form.id) await api.patch(`/accounts/accounts/${form.id}/`, form);
      else await api.post('/accounts/accounts/', form);
      setModal(false);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('¿Eliminar esta cuenta? Sus transacciones asociadas quedarán sin cuenta.')) return;
    await api.delete(`/accounts/accounts/${id}/`);
    load();
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Cuentas</h1>
          <p className="text-sm text-mote mt-1">Bolsillos, bancos, cripto — cada uno en su moneda</p>
        </div>
        <Button variant="primary" onClick={() => openForm()}><Plus size={16} /> Nueva cuenta</Button>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {list.map((a, i) => (
          <div key={a.id} className="glass p-5 shadow-lift animate-fade-up" style={{ animationDelay: `${i * 50}ms` }}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="h-10 w-10 grid place-items-center rounded-xl border border-violet-400/25 bg-violet-500/10 text-violet-300 shrink-0">
                <Landmark size={18} />
              </div>
              <span className={`text-xs px-2.5 py-0.5 rounded-full border font-medium ${
                typeTone[a.account_type] === 'emerald' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/25'
                : typeTone[a.account_type] === 'sky' ? 'bg-sky-500/20 text-sky-300 border-sky-400/25'
                : 'bg-violet-500/20 text-violet-300 border-violet-400/25'
              }`}>
                {typeLabel[a.account_type]}
              </span>
            </div>
            <h3 className="font-display font-semibold text-ink truncate">{a.name}</h3>
            <p className="numeric text-xl font-semibold text-ink mt-1">
              {fmt(a.balance)} <span className="text-xs font-normal text-mote">{a.currency}</span>
            </p>
            {(a.pending_in > 0 || a.pending_out > 0) && (
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs font-medium">
                {a.pending_in > 0 && <span className="text-amber-300">(+{fmt(a.pending_in)} pendiente)</span>}
                {a.pending_out > 0 && <span className="text-rose-300">(−{fmt(a.pending_out)} pendiente)</span>}
              </div>
            )}
            <p className="text-[11px] text-faint mt-1">El saldo cambia con cada movimiento al instante.</p>
            <div className="flex gap-1 mt-4">
              <button onClick={() => openForm(a)} aria-label="Editar" className="h-8 w-8 grid place-items-center rounded-lg border border-line text-mote hover:text-ink hover:bg-white/10 transition"><Pencil size={14} /></button>
              <button onClick={() => remove(a.id)} aria-label="Eliminar" className="h-8 w-8 grid place-items-center rounded-lg border border-line text-mote hover:text-rose-400 hover:bg-rose-500/10 transition"><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
        {list.length === 0 && (
          <div className="col-span-full glass">
            <EmptyState icon={Landmark} title="Sin cuentas" text="Crea tu primera cuenta: banco, efectivo, cripto o PayPal." action={<Button variant="primary" onClick={() => openForm()}><Plus size={16} /> Nueva cuenta</Button>} />
          </div>
        )}
      </div>
      <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="cuentas" />

      <Modal open={modal} onClose={() => setModal(false)} title={form.id ? 'Editar cuenta' : 'Nueva cuenta'}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
          <Field label="Nombre">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ej. Banco principal" required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select value={form.account_type} onChange={(e) => setForm({ ...form, account_type: e.target.value })}>
                {Object.entries(typeLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Moneda">
              <Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {['USD', 'USDT', 'VES', 'BTC', 'EUR'].map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Balance">
            <Input type="number" step="any" value={form.balance} onChange={(e) => setForm({ ...form, balance: e.target.value })} required />
          </Field>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModal(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{form.id ? 'Guardar' : 'Crear'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
