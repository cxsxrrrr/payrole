import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api, { errorMessage, getCached, isCanceled } from '../api/axios';
import { RateLinesChart } from '../components/charts';
import { Button, Field, Input, Modal, EmptyState, PanelLoader, Pager } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import useReducedMotion from '../hooks/useReducedMotion';
import { CalendarDays, Save, Landmark, RefreshCw, Pencil, Trash2, TrendingUp, TrendingDown, Minus } from 'lucide-react';

const PAGE_SIZE = 10;

function fmt(v) {
  if (v == null || v === '') return '—';
  return Number(v).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function Delta({ value }) {
  if (value == null) {
    return <span className="delta delta--flat" aria-label="Sin variación">—</span>;
  }
  if (value === 0) {
    return <span className="delta delta--flat"><Minus size={12} aria-hidden="true" /> 0</span>;
  }
  const up = value > 0;
  return (
    <span className={`delta ${up ? 'delta--up' : 'delta--down'}`} title={up ? 'Subió' : 'Bajó'}>
      {up ? <TrendingUp size={12} aria-hidden="true" /> : <TrendingDown size={12} aria-hidden="true" />}
      {Math.abs(value).toFixed(2)}
    </span>
  );
}

const emptyForm = { usd_bs: '', eur_bs: '', usdt_bs: '', notes: '' };

export default function Exchanges() {
  const notify = useToast();
  const reducedMotion = useReducedMotion();
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [series, setSeries] = useState([]);
  const [suggest, setSuggest] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(true);
  const [savedFlash, setSavedFlash] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editRow, setEditRow] = useState(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editSaving, setEditSaving] = useState(false);
  const [editFormOpen, setEditFormOpen] = useState(false);
  const [error, setError] = useState('');

  const reqRef = useRef(0);

  const load = useCallback(
    (force = false) => {
      const reqId = ++reqRef.current;
      return Promise.all([
        getCached('/exchanges/daily-rates/', { params: { page } }, { ttl: 10000, force }),
        getCached('/exchanges/daily-rates/series/', { params: { days: 30 } }, { ttl: 30000, force }),
      ])
        .then(([listRes, seriesRes]) => {
          if (reqId !== reqRef.current) return;
          setRows(listRes.data.results || listRes.data);
          setCount(listRes.data.count ?? listRes.data.length);
          setSeries(seriesRes.data);
        })
        .catch((err) => {
          if (!isCanceled(err)) notify(errorMessage(err), 'danger');
        })
        .finally(() => {
          if (reqId === reqRef.current) setLoading(false);
        });
    },
    [page, notify]
  );

  const loadSuggest = useCallback(
    (force = false) =>
      getCached('/exchanges/daily-rates/suggest/', {}, { ttl: 300000, force })
        .then((res) => {
          setSuggest(res.data);
          setForm((prev) => ({
            ...prev,
            usd_bs: res.data.usd_bs ?? prev.usd_bs ?? '',
            eur_bs: res.data.eur_bs ?? prev.eur_bs ?? '',
            usdt_bs: res.data.usdt_bs ?? prev.usdt_bs ?? '',
          }));
        })
        .catch(() => {
          /* sin red: el formulario queda manual */
        })
        .finally(() => setSuggesting(false)),
    []
  );

  useEffect(() => {
    load();
    loadSuggest();
  }, [load, loadSuggest]);

  useAutoRefresh(() => {
    load(true);
  }, 45000);

  const existingToday = useMemo(
    () => rows.find((r) => r.date === new Date().toISOString().slice(0, 10)),
    [rows]
  );

  const validateRates = (values) => {
    const provided = ['usd_bs', 'eur_bs', 'usdt_bs']
      .map((key) => ({ key, raw: values[key] }))
      .filter(({ raw }) => raw !== '' && raw !== null && raw !== undefined);
    if (provided.length === 0) return 'Indica al menos una tasa (BCV dólar, BCV euro o Binance).';
    const invalid = provided.find(({ raw }) => !(Number(raw) > 0));
    if (invalid) {
      const labels = { usd_bs: 'BCV dólar', eur_bs: 'BCV euro', usdt_bs: 'Binance' };
      return `La tasa ${labels[invalid.key]} debe ser un número mayor que cero.`;
    }
    return '';
  };

  const saveToday = async (e) => {
    e.preventDefault();
    setError('');
    const ratesError = validateRates(form);
    if (ratesError) {
      setError(ratesError);
      return;
    }
    setSaving(true);
    try {
      await api.post('/exchanges/daily-rates/upsert/', {
        ...form,
        sources: suggest?.sources || 'manual',
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
      notify('Registro de hoy guardado', 'success');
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

  const saveEdit = async () => {
    setError('');
    const ratesError = validateRates(editForm);
    if (ratesError) {
      setError(ratesError);
      return;
    }
    setEditSaving(true);
    try {
      await api.patch(`/exchanges/daily-rates/${editRow.id}/`, editForm);
      setEditFormOpen(false);
      setEditRow(null);
      notify('Registro actualizado', 'success');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEditSaving(false);
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`¿Eliminar el registro del ${row.date}?`)) return;
    try {
      await api.delete(`/exchanges/daily-rates/${row.id}/`);
      notify('Registro eliminado', 'success');
      load();
    } catch (err) {
      notify(errorMessage(err), 'danger');
    }
  };

  const chartData = useMemo(
    () =>
      [...series]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((r) => ({ ...r, label: r.date.slice(5) })),
    [series]
  );

  const rowsAsc = useMemo(() => [...rows], [rows]);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <div className="app-page animate-fade-up">
      <header className="app-page-head">
        <div>
          <h1>Cambios de moneda</h1>
          <p className="app-sub">
            Tasas generales para toda la app · <span className="highlight">BCV dólar</span>{' '}
            <span className="highlight highlight--pink">BCV euro</span> y{' '}
            <span className="highlight highlight--mint">Binance P2P USDT→Bs (venta)</span>
          </p>
        </div>
        <div className="app-actions">
          <Button variant="ghost" onClick={() => { setSuggesting(true); loadSuggest(true); }} loading={suggesting}>
            <RefreshCw size={15} aria-hidden="true" />
            Sugerir del día
          </Button>
        </div>
      </header>

      <section
        className={`lb-panel ${savedFlash ? 'pay-flash' : ''}`}
        aria-labelledby="today-title"
      >
        <div className="card-head">
          <div>
            <h2 id="today-title" className="inline-title">
              <CalendarDays size={19} aria-hidden="true" /> Registro de hoy
            </h2>
            {existingToday ? (
              <p className="today-note">Ya existe un registro para hoy — guardar lo actualiza.</p>
            ) : (
              <p className="today-note">
                Captura de {new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
            )}
          </div>
          <span className="sources-note">
            {existingToday
              ? `fuentes: ${existingToday.sources.replace('dolarapi', 've.dolarapi.com')}`
              : suggest?.sources
                ? `sugerido: ${suggest.sources.replace('dolarapi', 've.dolarapi.com')}`
                : 'manual'}
          </span>
        </div>

        <form onSubmit={saveToday}>
          <div className="form-grid form-grid--3">
            <Field label="BCV — Dólar (Bs)" hint="Tasa oficial de ve.dolarapi.com">
              <Input
                type="number"
                step="0.0001"
                min="0"
                value={form.usd_bs}
                onChange={(e) => setForm({ ...form, usd_bs: e.target.value })}
                placeholder="804,81"
                required
              />
            </Field>
            <Field label="BCV — Euro (Bs)" hint="Tasa oficial de ve.dolarapi.com">
              <Input
                type="number"
                step="0.0001"
                min="0"
                value={form.eur_bs}
                onChange={(e) => setForm({ ...form, eur_bs: e.target.value })}
                placeholder="932,81"
              />
            </Field>
            <Field label="Binance P2P — USDT→Bs (venta)" hint="Promedio de los últimos 10 anuncios de venta">
              <Input
                type="number"
                step="0.0001"
                min="0"
                value={form.usdt_bs}
                onChange={(e) => setForm({ ...form, usdt_bs: e.target.value })}
                placeholder="973,00"
                required
              />
            </Field>
          </div>
          <div className="form-note-row">
            <Field label="Notas" hint="Opcional">
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="ej. cambio subió por el préstamo…"
              />
            </Field>
            <Button type="submit" variant="dark" className="w-full" loading={saving}>
              <Save size={15} aria-hidden="true" /> Guardar registro
            </Button>
          </div>
          {error && <p className="form-error" role="alert" style={{ marginTop: '0.9rem' }}>{error}</p>}
        </form>
      </section>

      <section className="lb-panel" aria-labelledby="evo-title">
        <div className="card-head">
          <h2 id="evo-title">Evolución (últimos 30 días)</h2>
          <span className="section-label">Bs por unidad</span>
        </div>
        {series.length >= 2 ? (
          <RateLinesChart
            data={chartData}
            height={280}
            reducedMotion={reducedMotion}
            ariaLabel="Gráfico de líneas con la evolución de las tasas: BCV dólar, BCV euro y P2P USDT en bolívares por unidad durante los últimos 30 días."
          />
        ) : loading ? (
          <PanelLoader text="Cargando serie de tasas…" />
        ) : (
          <EmptyState icon={Landmark} title="Sin suficiente historial" text="El gráfico aparecerá al registrar de 2 días en adelante." />
        )}
      </section>

      <section className="panel" aria-labelledby="hist-title">
        <div className="panel__head">
          <h2 id="hist-title">Histórico diario</h2>
          <span className="section-label">{count} registros</span>
        </div>
        {loading ? (
          <PanelLoader text="Cargando histórico…" />
        ) : rowsAsc.length === 0 ? (
          <EmptyState icon={Landmark} title="Sin registros" text="Guarda el primer registro del día para empezar el control." />
        ) : (
          <>
          <p className="table-hint">Desliza para ver más columnas →</p>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 720 }}>
              <caption className="sr-only">Histórico diario de tasas de cambio</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col" className="th-right">BCV Dólar</th>
                  <th scope="col" className="th-right">BCV Euro</th>
                  <th scope="col" className="th-right">P2P USDT</th>
                  <th scope="col">Δ vs ayer</th>
                  <th scope="col" className="th-right"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {rowsAsc.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span style={{ fontWeight: 700 }}>
                        {new Date(r.date + 'T00:00:00').toLocaleDateString('es-VE', {
                          weekday: 'short', day: 'numeric', month: 'short', year: '2-digit',
                        })}
                      </span>
                      {r.notes && <span className="entity-card__note" style={{ display: 'block', marginTop: '0.15rem' }}>{r.notes}</span>}
                    </td>
                    <td className="cell-num">{fmt(r.usd_bs)}</td>
                    <td className="cell-num">{fmt(r.eur_bs)}</td>
                    <td className="cell-num" style={{ fontWeight: 800 }}>{fmt(r.usdt_bs)}</td>
                    <td>
                      <span className="delta-group">
                        <Delta value={r.delta_usd} />
                        <span className="delta-label">USDT: <Delta value={r.delta_usdt} /></span>
                      </span>
                    </td>
                    <td className="cell-actions">
                      <span className="row-actions">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          aria-label={`Editar registro del ${r.date}`}
                          title="Editar"
                          className="icon-btn"
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(r)}
                          aria-label={`Eliminar registro del ${r.date}`}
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
        {!loading && <Pager page={page} pages={pages} count={count} onPage={setPage} itemLabel="registros" />}
      </section>

      <Modal open={editFormOpen} onClose={() => setEditFormOpen(false)} title={`Editar registro ${editRow ? editRow.date : ''}`}>
        <form onSubmit={(e) => { e.preventDefault(); saveEdit(); }} className="form-grid">
          <div className="form-grid form-grid--2">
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
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="app-modal__actions">
            <Button variant="ghost" onClick={() => setEditFormOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={editSaving}>Guardar</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
