import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api, { errorMessage, getAllCached, getCached, isCanceled } from '../api/axios';
import { RateLinesChart } from '../components/charts';
import { Button, Field, Input, Modal, EmptyState, PanelLoader, Pager, Select } from '../components/ui';
import { useToast } from '../components/toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';
import useReducedMotion from '../hooks/useReducedMotion';
import {
  CalendarDays, Save, Landmark, RefreshCw, Pencil, Trash2, TrendingUp, TrendingDown,
  Minus, ArrowRightLeft,
} from 'lucide-react';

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
const emptyConversion = { from_account: '', to_account: '', from_amount: '', rate: '1', to_amount: '', notes: '' };

function suggestedRate(fromCurrency, toCurrency, rates) {
  if (!fromCurrency || !toCurrency) return '1';
  if (fromCurrency === toCurrency) return '1';
  const usdLike = new Set(['USD', 'USDT']);
  if (usdLike.has(fromCurrency) && usdLike.has(toCurrency)) return '1';
  const toVes = {
    VES: 1,
    USD: Number(rates?.usd_bs) || 0,
    USDT: Number(rates?.usdt_bs) || 0,
    EUR: Number(rates?.eur_bs) || 0,
  };
  const fromValue = toVes[fromCurrency];
  const toValue = toVes[toCurrency];
  if (!fromValue || !toValue) return '1';
  return String(Number((fromValue / toValue).toFixed(6)));
}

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
  const [accounts, setAccounts] = useState([]);
  const [conversions, setConversions] = useState([]);
  const [convCount, setConvCount] = useState(0);
  const [convPage, setConvPage] = useState(1);
  const [convForm, setConvForm] = useState(emptyConversion);
  const [convSaving, setConvSaving] = useState(false);
  const [convError, setConvError] = useState('');
  const [convBusyId, setConvBusyId] = useState(null);

  const reqRef = useRef(0);
  const convReqRef = useRef(0);

  const loadAccounts = useCallback(
    (force = false) => getAllCached('/accounts/accounts/', {}, { ttl: 60000, force })
      .then((rows) => setAccounts(rows))
      .catch(() => {}),
    []
  );

  const loadConversions = useCallback(
    (p = convPage, force = false) => {
      const reqId = ++convReqRef.current;
      return getCached('/exchanges/conversions/', { params: { page: p } }, { ttl: 10000, force })
        .then((res) => {
          if (reqId !== convReqRef.current) return;
          setConversions(res.data.results || res.data);
          setConvCount(res.data.count ?? res.data.length);
        })
        .catch((err) => {
          if (reqId === convReqRef.current && !isCanceled(err)) {
            notify(errorMessage(err), 'danger');
          }
        });
    },
    [convPage, notify]
  );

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
    loadAccounts();
  }, [load, loadSuggest, loadAccounts]);

  useEffect(() => {
    loadConversions();
  }, [loadConversions]);

  useAutoRefresh(() => {
    load(true);
    loadConversions(convPage, true);
    loadAccounts(true);
  }, 45000);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.is_active !== false),
    [accounts]
  );
  const latestRates = useMemo(() => {
    const row = rows[0] || suggest || {};
    return {
      usd_bs: Number(row.usd_bs) || 0,
      eur_bs: Number(row.eur_bs) || 0,
      usdt_bs: Number(row.usdt_bs) || 0,
    };
  }, [rows, suggest]);

  useEffect(() => {
    if (activeAccounts.length < 2) return;
    setConvForm((prev) => {
      if (prev.from_account && prev.to_account) return prev;
      const from = activeAccounts.find((a) => /facebank/i.test(a.name))
        || activeAccounts.find((a) => a.is_default)
        || activeAccounts[0];
      const to = activeAccounts.find((a) => a.id !== from.id && /zinli|binance/i.test(a.name))
        || activeAccounts.find((a) => a.id !== from.id);
      if (!from || !to) return prev;
      const rate = suggestedRate(from.currency, to.currency, latestRates);
      return { ...prev, from_account: String(from.id), to_account: String(to.id), rate };
    });
  }, [activeAccounts, latestRates]);

  useEffect(() => {
    const from = activeAccounts.find((a) => String(a.id) === String(convForm.from_account));
    const to = activeAccounts.find((a) => String(a.id) === String(convForm.to_account));
    if (!from || !to) return;
    setConvForm((prev) => {
      const rate = suggestedRate(from.currency, to.currency, latestRates);
      const fromAmount = Number(prev.from_amount) || 0;
      return {
        ...prev,
        rate,
        to_amount: fromAmount > 0 ? String(Number((fromAmount * Number(rate)).toFixed(8))) : '',
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convForm.from_account, convForm.to_account, latestRates]);

  const changeConvFrom = (value) => {
    setConvForm((prev) => {
      const from = activeAccounts.find((a) => String(a.id) === String(value));
      let toId = prev.to_account;
      if (String(toId) === String(value)) {
        const alt = activeAccounts.find((a) => String(a.id) !== String(value));
        toId = alt ? String(alt.id) : '';
      }
      const to = activeAccounts.find((a) => String(a.id) === String(toId));
      const rate = suggestedRate(from?.currency, to?.currency, latestRates);
      const fromAmount = Number(prev.from_amount) || 0;
      return {
        ...prev,
        from_account: value,
        to_account: toId,
        rate,
        to_amount: fromAmount > 0 ? String(Number((fromAmount * Number(rate)).toFixed(8))) : '',
      };
    });
  };

  const changeConvTo = (value) => {
    setConvForm((prev) => {
      const from = activeAccounts.find((a) => String(a.id) === String(prev.from_account));
      const to = activeAccounts.find((a) => String(a.id) === String(value));
      const rate = suggestedRate(from?.currency, to?.currency, latestRates);
      const fromAmount = Number(prev.from_amount) || 0;
      return {
        ...prev,
        to_account: value,
        rate,
        to_amount: fromAmount > 0 ? String(Number((fromAmount * Number(rate)).toFixed(8))) : '',
      };
    });
  };

  const changeConvFromAmount = (value) => {
    setConvForm((prev) => {
      const rate = Number(prev.rate) || 0;
      const fromAmount = Number(value) || 0;
      return {
        ...prev,
        from_amount: value,
        to_amount: rate && fromAmount ? String(Number((fromAmount * rate).toFixed(8))) : '',
      };
    });
  };

  const changeConvRate = (value) => {
    setConvForm((prev) => {
      const rate = Number(value) || 0;
      const fromAmount = Number(prev.from_amount) || 0;
      return {
        ...prev,
        rate: value,
        to_amount: rate && fromAmount ? String(Number((fromAmount * rate).toFixed(8))) : '',
      };
    });
  };

  const changeConvToAmount = (value) => {
    setConvForm((prev) => {
      const fromAmount = Number(prev.from_amount) || 0;
      const toAmount = Number(value) || 0;
      const rate = fromAmount > 0 && toAmount > 0
        ? String(Number((toAmount / fromAmount).toFixed(8)))
        : prev.rate;
      return { ...prev, to_amount: value, rate };
    });
  };

  const saveConversion = async (e) => {
    e.preventDefault();
    setConvError('');
    if (!convForm.from_account || !convForm.to_account) {
      setConvError('Selecciona la cuenta de origen y la de destino.');
      return;
    }
    if (String(convForm.from_account) === String(convForm.to_account)) {
      setConvError('Elige dos cuentas diferentes para convertir.');
      return;
    }
    if (!(Number(convForm.from_amount) > 0)) {
      setConvError('El monto a convertir debe ser mayor que cero.');
      return;
    }
    if (!(Number(convForm.to_amount) > 0)) {
      setConvError('El monto recibido debe ser mayor que cero.');
      return;
    }
    if (!(Number(convForm.rate) > 0)) {
      setConvError('La tasa debe ser mayor que cero.');
      return;
    }
    setConvSaving(true);
    try {
      await api.post('/exchanges/conversions/', {
        from_account: Number(convForm.from_account),
        to_account: Number(convForm.to_account),
        from_amount: convForm.from_amount,
        to_amount: convForm.to_amount,
        rate: convForm.rate,
        notes: convForm.notes,
      });
      notify('Conversión registrada', 'success');
      setConvForm((prev) => ({ ...prev, from_amount: '', to_amount: '', notes: '' }));
      setConvPage(1);
      loadConversions(1, true);
      loadAccounts(true);
    } catch (err) {
      setConvError(errorMessage(err));
    } finally {
      setConvSaving(false);
    }
  };

  const removeConversion = async (conv) => {
    if (!window.confirm(`¿Eliminar la conversión de ${conv.from_account_name} a ${conv.to_account_name}? Se devolverán los saldos a las cuentas.`)) return;
    setConvBusyId(conv.id);
    try {
      await api.delete(`/exchanges/conversions/${conv.id}/`);
      notify('Conversión eliminada', 'success');
      if (conversions.length === 1 && convPage > 1) {
        setConvPage((p) => p - 1);
      } else {
        loadConversions(convPage, true);
      }
      loadAccounts(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setConvBusyId(null);
    }
  };

  const fromAccount = activeAccounts.find((a) => String(a.id) === String(convForm.from_account));
  const toAccount = activeAccounts.find((a) => String(a.id) === String(convForm.to_account));
  const convPages = Math.max(1, Math.ceil(convCount / PAGE_SIZE));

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

      <section className="lb-panel" aria-labelledby="conv-title">
        <div className="card-head">
          <div>
            <h2 id="conv-title" className="inline-title">
              <ArrowRightLeft size={19} aria-hidden="true" /> Conversión entre cuentas
            </h2>
            <p className="today-note">
              Mueve saldos entre tus cuentas (ej. Facebank → Zinli, Zinli → Binance) sin contarlo
              como ingreso ni egreso.
            </p>
          </div>
        </div>
        {activeAccounts.length < 2 ? (
          <p className="app-sub">
            Necesitas al menos dos cuentas activas en Cuentas para registrar conversiones.
          </p>
        ) : (
          <form onSubmit={saveConversion}>
            <div className="form-grid form-grid--2">
              <Field
                label="Desde (cuenta origen)"
                hint={fromAccount ? `Saldo: ${fromAccount.currency} ${fmt(fromAccount.balance)}` : 'Elige la cuenta que entrega el dinero.'}
              >
                <Select
                  value={convForm.from_account}
                  onChange={(e) => changeConvFrom(e.target.value)}
                  required
                >
                  <option value="">Selecciona una cuenta…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency} · {fmt(a.balance)})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Hacia (cuenta destino)"
                hint={toAccount ? `Saldo: ${toAccount.currency} ${fmt(toAccount.balance)}` : 'Elige la cuenta que recibe el dinero.'}
              >
                <Select
                  value={convForm.to_account}
                  onChange={(e) => changeConvTo(e.target.value)}
                  required
                >
                  <option value="">Selecciona una cuenta…</option>
                  {activeAccounts
                    .filter((a) => String(a.id) !== String(convForm.from_account))
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency} · {fmt(a.balance)})
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
            <div className="form-grid form-grid--3">
              <Field label="Monto a convertir">
                <Input
                  type="number"
                  step="0.00000001"
                  min="0.00000001"
                  inputMode="decimal"
                  value={convForm.from_amount}
                  onChange={(e) => changeConvFromAmount(e.target.value)}
                  placeholder="0,00"
                  required
                />
              </Field>
              <Field label="Tasa" hint="Editable (ej. 0,98 por comisión)">
                <Input
                  type="number"
                  step="0.00000001"
                  min="0.00000001"
                  inputMode="decimal"
                  value={convForm.rate}
                  onChange={(e) => changeConvRate(e.target.value)}
                  placeholder="1,00"
                  required
                />
              </Field>
              <Field label="Monto recibido" hint="Se calcula con la tasa; puedes ajustarlo">
                <Input
                  type="number"
                  step="0.00000001"
                  min="0.00000001"
                  inputMode="decimal"
                  value={convForm.to_amount}
                  onChange={(e) => changeConvToAmount(e.target.value)}
                  placeholder="0,00"
                  required
                />
              </Field>
            </div>
            <div className="form-note-row">
              <Field label="Notas" hint="Opcional">
                <Input
                  value={convForm.notes}
                  onChange={(e) => setConvForm({ ...convForm, notes: e.target.value })}
                  placeholder="ej. Facebank → Zinli, Zinli → Binance"
                  maxLength={255}
                />
              </Field>
              <Button type="submit" variant="dark" className="w-full" loading={convSaving}>
                <ArrowRightLeft size={15} aria-hidden="true" /> Registrar conversión
              </Button>
            </div>
            {convError && <p className="form-error" role="alert" style={{ marginTop: '0.9rem' }}>{convError}</p>}
          </form>
        )}
      </section>

      <section className="panel" aria-labelledby="conv-history-title">
        <div className="panel__head">
          <h2 id="conv-history-title">Historial de conversiones</h2>
          <span className="section-label">{convCount} registros</span>
        </div>
        {conversions.length === 0 ? (
          <EmptyState
            icon={ArrowRightLeft}
            title="Sin conversiones"
            text="Registra tu primera conversión entre cuentas, por ejemplo Facebank → Zinli o Zinli → Binance."
          />
        ) : (
          <>
            <p className="table-hint">Desliza para ver más columnas →</p>
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 640 }}>
                <caption className="sr-only">Historial de conversiones entre cuentas</caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Desde</th>
                    <th scope="col">Hacia</th>
                    <th scope="col" className="th-right">Tasa</th>
                    <th scope="col">Notas</th>
                    <th scope="col" className="th-right"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {conversions.map((conv) => (
                    <tr key={conv.id}>
                      <td className="cell-muted">
                        {new Date(conv.date).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: '2-digit' })}
                      </td>
                      <td>
                        <b>{conv.from_account_name}</b>
                        <span className="entity-card__note" style={{ display: 'block' }}>
                          {fmt(conv.from_amount)} {conv.from_currency}
                        </span>
                      </td>
                      <td>
                        <b>{conv.to_account_name}</b>
                        <span className="entity-card__note" style={{ display: 'block' }}>
                          {fmt(conv.to_amount)} {conv.to_currency}
                        </span>
                      </td>
                      <td className="cell-num">{fmt(conv.rate)}</td>
                      <td className="cell-muted">{conv.notes || '-'}</td>
                      <td className="cell-actions">
                        <button
                          type="button"
                          className="icon-btn icon-btn--danger"
                          disabled={convBusyId === conv.id}
                          onClick={() => removeConversion(conv)}
                          aria-label={`Eliminar conversión de ${conv.from_account_name} a ${conv.to_account_name}`}
                          title="Eliminar y revertir saldos"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={convPage} pages={convPages} count={convCount} onPage={setConvPage} itemLabel="conversiones" />
          </>
        )}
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
              <Input type="number" step="0.0001" min="0" placeholder="804,81" value={editForm.usd_bs} onChange={(e) => setEditForm({ ...editForm, usd_bs: e.target.value })} />
            </Field>
            <Field label="BCV Euro (Bs)">
              <Input type="number" step="0.0001" min="0" placeholder="932,81" value={editForm.eur_bs} onChange={(e) => setEditForm({ ...editForm, eur_bs: e.target.value })} />
            </Field>
          </div>
          <Field label="P2P USDT (Bs)">
            <Input type="number" step="0.0001" min="0" placeholder="973,00" value={editForm.usdt_bs} onChange={(e) => setEditForm({ ...editForm, usdt_bs: e.target.value })} />
          </Field>
          <Field label="Notas">
            <Input value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} placeholder="ej. tasa ajustada" />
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
