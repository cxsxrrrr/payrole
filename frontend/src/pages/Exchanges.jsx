import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { errorMessage } from '../api/axios';
import { Button, Field, Input, Modal, EmptyState, Pager } from '../components/ui';
import { CalendarDays, Save, Landmark, RefreshCw, Pencil, Trash2, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

const PAGE_SIZE = 10;

function fmt(v) {
  if (v == null || v === '') return '—';
  return Number(v).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function Delta({ value }) {
  if (value == null) return <span className="text-faint inline-flex items-center gap-1"><Minus size={12} /> —</span>;
  const up = value > 0;
  const flat = value === 0;
  if (flat) return <span className="text-mote inline-flex items-center gap-1"><Minus size={12} /> 0</span>;
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${up ? 'text-rose-300' : 'text-emerald-300'}`}>
      {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
      {Math.abs(value).toFixed(2)}
    </span>
  );
}

const emptyForm = { usd_bs: '', eur_bs: '', usdt_bs: '', notes: '' };

export default function Exchanges() {
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [series, setSeries] = useState([]);
  const [suggest, setSuggest] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editRow, setEditRow] = useState(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editSaving, setEditSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [listRes, seriesRes] = await Promise.all([
        api.get('/exchanges/daily-rates/', { params: { page } }),
        api.get('/exchanges/daily-rates/series/?days=30'),
      ]);
      setRows(listRes.data.results || listRes.data);
      setCount(listRes.data.count ?? listRes.data.length);
      setSeries(seriesRes.data);
    } catch (err) {
      console.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page]);

  const loadSuggest = useCallback(async () => {
    setSuggesting(true);
    try {
      const res = await api.get('/exchanges/daily-rates/suggest/');
      setSuggest(res.data);
      setForm((prev) => ({
        ...prev,
        usd_bs: res.data.usd_bs ?? prev.usd_bs ?? '',
        eur_bs: res.data.eur_bs ?? prev.eur_bs ?? '',
        usdt_bs: res.data.usdt_bs ?? prev.usdt_bs ?? '',
      }));
    } catch {
      /* sin red: formulario queda manual */
    } finally {
      setSuggesting(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadSuggest();
  }, [load, loadSuggest]);

  const existingToday = useMemo(() => rows.find((r) => r.date === new Date().toISOString().slice(0, 10)), [rows]);

  const saveToday = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/exchanges/daily-rates/upsert/', {
        ...form,
        sources: suggest?.sources || 'manual',
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (row) => {
    setEditRow(row);
    setEditForm({
      usd_bs: row.usd_bs ?? '',
      eur_bs: row.eur_bs ?? '',
      usdt_bs: row.usdt_bs ?? '',
      notes: row.notes || '',
    });
    setError('');
    setEditFormOpen(true);
  };
  const [editFormOpen, setEditFormOpen] = useState(false);

  const saveEdit = async () => {
    setEditSaving(true);
    setError('');
    try {
      await api.patch(`/exchanges/daily-rates/${editRow.id}/`, editForm);
      setEditFormOpen(false);
      setEditRow(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEditSaving(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('¿Eliminar este registro?')) return;
    await api.delete(`/exchanges/daily-rates/${id}/`);
    load();
  };

  const chartData = useMemo(() => {
    const arr = [...series].reverse();
    return arr.map((r) => ({ ...r, label: r.date.slice(5) }));
  }, [series]);

  const rowsAsc = useMemo(() => [...rows], [rows]);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Cambios de moneda</h1>
          <p className="text-sm text-mote mt-1">
            Control diario · <span className="text-violet-300 font-medium">BCV dólar</span>,{' '}
            <span className="text-violet-300 font-medium">BCV euro</span> y{' '}
            <span className="text-emerald-300 font-medium">Binance P2P USDT→Bs (venta)</span>
          </p>
        </div>
        <Button variant="ghost" onClick={loadSuggest} loading={suggesting}>
          <RefreshCw size={15} className={suggesting ? 'animate-spin' : ''} />
          Sugerir del día
        </Button>
      </header>

      <section className={`glass p-6 shadow-lift ${savedFlash ? 'pay-flash' : ''}`}>
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight inline-flex items-center gap-2">
              <CalendarDays size={18} className="text-violet-300" />
              Registro de hoy
            </h2>
            {existingToday && (
              <p className="text-xs text-emerald-300 mt-1">Ya existe un registro para hoy — guardar lo actualiza.</p>
            )}
            {!existingToday && <p className="text-xs text-mote mt-1">Captura de {new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
          </div>
          <span className="text-[11px] text-faint">
            {existingToday
              ? `fuentes: ${existingToday.sources.replace('dolarapi', 've.dolarapi.com')}`
              : suggest?.sources
                ? `sugerido: ${suggest.sources.replace('dolarapi', 've.dolarapi.com')}`
                : 'manual'}
          </span>
        </div>

        <form onSubmit={saveToday} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="BCV — Dólar (Bs)" hint="Tasa oficial de ve.dolarapi.com">
            <Input type="number" step="0.0001" min="0" value={form.usd_bs} onChange={(e) => setForm({ ...form, usd_bs: e.target.value })} placeholder="804,81" required />
          </Field>
          <Field label="BCV — Euro (Bs)" hint="Tasa oficial de ve.dolarapi.com">
            <Input type="number" step="0.0001" min="0" value={form.eur_bs} onChange={(e) => setForm({ ...form, eur_bs: e.target.value })} placeholder="932,81" />
          </Field>
          <Field label="Binance P2P — USDT→Bs (venta)" hint="Promedio de los últimos 10 anuncios de venta">
            <Input type="number" step="0.0001" min="0" value={form.usdt_bs} onChange={(e) => setForm({ ...form, usdt_bs: e.target.value })} placeholder="973,00" required />
          </Field>
          <Field label="Notas" hint="Opcional" className="sm:col-span-2">
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="ej. cambio subió por el préstamo..." />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" variant="emerald" className="w-full" loading={saving}>
              <Save size={15} /> Guardar registro
            </Button>
          </div>
          {error && <p className="text-sm text-rose-400 sm:col-span-3">{error}</p>}
        </form>
      </section>

      <section className="glass p-6 shadow-lift">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-display text-lg font-semibold tracking-tight">Evolución (últimos 30 días)</h2>
          <span className="text-xs text-faint">Bs por unidad</span>
        </div>
        {series.length >= 2 ? (
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 4, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#808ba4', fontSize: 11 }} axisLine={false} tickLine={false} dy={6} />
                <YAxis tick={{ fill: '#808ba4', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${v.toFixed(0)}`} domain={['auto', 'auto']} />
                <Tooltip
                  contentStyle={{ background: '#121827', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12, color: '#e8ecf4' }}
                  labelStyle={{ color: '#96a2b8', fontWeight: 600 }}
                  formatter={(value, name) => [Number(value).toFixed(4) + ' Bs', name]}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" name="BCV Dólar" dataKey="usd_bs" stroke="#8b5cf6" strokeWidth={2.2} dot={false} connectNulls />
                <Line type="monotone" name="BCV Euro" dataKey="eur_bs" stroke="#38bdf8" strokeWidth={1.8} dot={false} connectNulls />
                <Line type="monotone" name="P2P USDT" dataKey="usdt_bs" stroke="#34d399" strokeWidth={2.4} dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState icon={Landmark} title="Sin suficiente historial" text="El gráfico aparecerá al registrar de 2 días en adelante." />
        )}
      </section>

      <section className="glass overflow-hidden shadow-lift">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold tracking-tight">Histórico diario</h2>
          <span className="text-xs text-faint">{count} registros</span>
        </div>
        {rowsAsc.length === 0 ? (
          <EmptyState icon={Landmark} title="Sin registros" text="Guarda el primer registro del día para empezar el control." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-faint border-b border-line">
                  <th className="px-6 py-3.5 font-semibold">Fecha</th>
                  <th className="px-6 py-3.5 font-semibold text-right">BCV Dólar</th>
                  <th className="px-6 py-3.5 font-semibold text-right">BCV Euro</th>
                  <th className="px-6 py-3.5 font-semibold text-right">P2P USDT</th>
                  <th className="px-6 py-3.5 font-semibold">Δ vs ayer</th>
                  <th className="px-6 py-3.5 font-semibold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rowsAsc.map((r) => (
                  <tr key={r.id} className="hover:bg-white/5 transition">
                    <td className="px-6 py-3.5">
                      <span className="font-medium text-ink">
                        {new Date(r.date + 'T00:00:00').toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })}
                      </span>
                      {r.notes && <span className="block text-xs text-faint mt-0.5">{r.notes}</span>}
                    </td>
                    <td className="px-6 py-3.5 numeric text-right text-ink">{fmt(r.usd_bs)}</td>
                    <td className="px-6 py-3.5 numeric text-right text-ink">{fmt(r.eur_bs)}</td>
                    <td className="px-6 py-3.5 numeric text-right font-semibold text-emerald-300">{fmt(r.usdt_bs)}</td>
                    <td className="px-6 py-3.5">
                      <span className="flex items-center gap-3">
                        <Delta value={r.delta_usd} />
                        <span className="text-[11px] text-faint">USDT: <Delta value={r.delta_usdt} /></span>
                      </span>
                    </td>
                    <td className="px-6 py-3.5">
                      <span className="flex justify-end gap-1">
                        <button onClick={() => openEdit(r)} aria-label="Editar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-ink hover:bg-white/10 transition"><Pencil size={14} /></button>
                        <button onClick={() => remove(r.id)} aria-label="Eliminar" className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-rose-400 hover:bg-rose-500/10 transition"><Trash2 size={14} /></button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="registros" />
      </section>

      <Modal open={editFormOpen} onClose={() => setEditFormOpen(false)} title={`Editar registro ${editRow ? editRow.date : ''}`}>
        <form onSubmit={(e) => { e.preventDefault(); saveEdit(); }} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="BCV Dólar (Bs)">
              <Input type="number" step="0.0001" min="0" value={editForm.usd_bs} onChange={(e) => setEditForm({ ...editForm, usd_bs: e.target.value })} />
            </Field>
            <Field label="BCV Euro (Bs)">
              <Input type="number" step="0.0001" min="0" value={editForm.eur_bs} onChange={(e) => setEditForm({ ...editForm, eur_bs: e.target.value })} />
            </Field>
          </div>
          <Field label="P2P USDT (Bs)">
            <Input type="number" step="0.0001" min="0" value={editForm.usdt_bs} onChange={(e) => setEditForm({ ...editForm, usdt_bs: e.target.value })} />
          </Field>
          <Field label="Notas">
            <Input value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} />
          </Field>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditFormOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={editSaving}>Guardar</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
