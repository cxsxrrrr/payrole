import { memo, useEffect, useMemo, useRef, useState } from 'react';

const fmtMoney = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtRate = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

const LINE_SERIES = [
  { key: 'usd_bs', name: 'BCV Dólar', colorVar: '--chart-usd' },
  { key: 'eur_bs', name: 'BCV Euro', colorVar: '--chart-eur' },
  { key: 'usdt_bs', name: 'P2P USDT', colorVar: '--chart-usdt' },
];

function niceScale(maxValue, tickCount = 4) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: tickCount, ticks: Array.from({ length: tickCount + 1 }, (_, i) => i) };
  }
  const rough = maxValue / tickCount;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / pow;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * pow;
  const max = Math.ceil(maxValue / step) * step;
  const ticks = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return { max, ticks };
}

function niceDomain(lo, hi, tickCount = 4) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 4, ticks: [0, 1, 2, 3, 4] };
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const rough = (hi - lo) / tickCount;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / pow;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * pow;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return { min, max, ticks };
}

function smoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M${points[0][0].toFixed(2)},${points[0][1].toFixed(2)}`;
  const clampY = (value, a, b) => Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
  let d = `M${points[0][0].toFixed(2)},${points[0][1].toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    // Los puntos de control se mantienen dentro del rango vertical del tramo:
    // así la curva no se hunde por debajo del eje ni sobrepasa los máximos.
    const c1y = clampY(p1[1] + (p2[1] - p0[1]) / 6, p1[1], p2[1]);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = clampY(p2[1] - (p3[1] - p1[1]) / 6, p1[1], p2[1]);
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}

function useWidth(ref, fallback = 640) {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => setWidth(Math.max(240, Math.round(el.getBoundingClientRect().width)));
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

function useBoxSize(ref, fallback = 640) {
  const [size, setSize] = useState({ width: fallback, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize({
        width: Math.max(240, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height)),
      });
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export const AreaFlowChart = memo(function AreaFlowChart({
  data = [],
  height = 300,
  fill = false,
  reducedMotion = false,
  ariaLabel = 'Gráfico de flujo de dinero',
}) {
  const rootRef = useRef(null);
  const wrapRef = useRef(null);
  const box = useBoxSize(rootRef, 640);
  const width = box.width;
  const chartHeight = fill ? Math.max(260, box.height || height) : height;
  const [active, setActive] = useState(null);

  const margin = { top: 14, right: 14, bottom: 30, left: 48 };
  const innerW = Math.max(80, width - margin.left - margin.right);
  const innerH = Math.max(60, chartHeight - margin.top - margin.bottom);
  const baseY = margin.top + innerH;

  const { max, ticks } = useMemo(() => {
    const peak = data.reduce(
      (acc, d) => Math.max(acc, Number(d.income) || 0, Number(d.expense) || 0),
      0
    );
    return niceScale(peak, 4);
  }, [data]);

  const incomePts = useMemo(
    () =>
      data.map((d, i) => {
        const x = data.length > 1 ? margin.left + (i / (data.length - 1)) * innerW : margin.left + innerW / 2;
        const value = Math.max(0, Number(d.income) || 0);
        return [x, margin.top + innerH * (1 - value / max), value];
      }),
    [data, innerW, innerH, margin.left, margin.top, max]
  );
  const expensePts = useMemo(
    () =>
      data.map((d, i) => {
        const x = data.length > 1 ? margin.left + (i / (data.length - 1)) * innerW : margin.left + innerW / 2;
        const value = Math.max(0, Number(d.expense) || 0);
        return [x, margin.top + innerH * (1 - value / max), value];
      }),
    [data, innerW, innerH, margin.left, margin.top, max]
  );

  const areaPath = (pts) => {
    if (!pts.length) return '';
    return `${smoothPath(pts)} L${pts[pts.length - 1][0].toFixed(2)},${baseY} L${pts[0][0].toFixed(2)},${baseY} Z`;
  };

  const handleMove = (event) => {
    if (!data.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = Math.min(Math.max(event.clientX - rect.left, margin.left), margin.left + innerW);
    const idx = data.length > 1 ? Math.round(((relX - margin.left) / innerW) * (data.length - 1)) : 0;
    setActive(Math.min(data.length - 1, Math.max(0, idx)));
  };

  const activeData = active != null ? data[active] : null;
  const activeX =
    active != null && data.length
      ? data.length > 1
        ? margin.left + (active / (data.length - 1)) * innerW
        : margin.left + innerW / 2
      : 0;
  const tooltipLeft = Math.min(Math.max(activeX, 96), Math.max(96, width - 96));

  return (
    <div className="chart-root" ref={rootRef}>
      <div
        ref={wrapRef}
        className="chart-canvas"
        style={{ height: chartHeight }}
        role="img"
        aria-label={ariaLabel}
        onPointerMove={handleMove}
        onPointerDown={handleMove}
        onPointerCancel={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
      >
        {width > 0 && (
          <svg width={width} height={chartHeight} className="chart-svg" aria-hidden="true">
            {ticks.map((tick) => {
              const y = margin.top + innerH * (1 - tick / max);
              return (
                <g key={tick}>
                  <line x1={margin.left} x2={margin.left + innerW} y1={y} y2={y} className="chart-grid" />
                  <text x={margin.left - 8} y={y + 4} textAnchor="end" className="chart-tick">
                    ${Math.round(tick)}
                  </text>
                </g>
              );
            })}
            <line x1={margin.left} x2={margin.left + innerW} y1={baseY} y2={baseY} className="chart-axis" />
            {data.map((d, i) => {
              const x = data.length > 1 ? margin.left + (i / (data.length - 1)) * innerW : margin.left + innerW / 2;
              return (
                <text key={`${d.month}-${i}`} x={x} y={chartHeight - 8} textAnchor="middle" className="chart-tick">
                  {d.month}
                </text>
              );
            })}
            <g className={reducedMotion ? undefined : 'chart-fade'}>
              <path
                d={areaPath(incomePts)}
                className="chart-area--in"
                fillOpacity={0.85}
                stroke="#000000"
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
              <path
                d={areaPath(expensePts)}
                className="chart-area--out"
                fillOpacity={0.75}
                stroke="#000000"
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
            </g>
            {activeData && (
              <g>
                <line x1={activeX} x2={activeX} y1={margin.top} y2={baseY} className="chart-guide" />
                <circle cx={activeX} cy={incomePts[active][1]} r={5} className="chart-point chart-area--in" />
                <circle cx={activeX} cy={expensePts[active][1]} r={5} className="chart-point chart-area--out" />
              </g>
            )}
          </svg>
        )}
        {activeData && (
          <div className="chart-tooltip" style={{ left: tooltipLeft }} aria-hidden="true">
            <p className="chart-tooltip__title">{activeData.month}</p>
            <p className="chart-tooltip__row">
              <i className="chart-dot chart-dot--in" /> Ingresos
              <b>${fmtMoney.format(Number(activeData.income) || 0)}</b>
            </p>
            <p className="chart-tooltip__row">
              <i className="chart-dot chart-dot--out" /> Egresos
              <b>${fmtMoney.format(Number(activeData.expense) || 0)}</b>
            </p>
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>Datos del gráfico de flujo de dinero</caption>
          <thead>
            <tr>
              <th scope="col">Mes</th>
              <th scope="col">Ingresos (USD)</th>
              <th scope="col">Egresos (USD)</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={`${d.month}-${i}`}>
                <td>{d.month}</td>
                <td>{fmtMoney.format(Number(d.income) || 0)}</td>
                <td>{fmtMoney.format(Number(d.expense) || 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});

const CATEGORY_COLORS = ['#92fcf8', '#1efc70', '#fcd800', '#fc0001', '#8b5cf6', '#ff8a3d', '#3b82f6', '#ec4899'];

function categoryColor(row, index) {
  if (row.isOther) return '#8a8a85';
  const raw = (row.color || '').trim();
  if (raw && raw.toUpperCase() !== '#3B82F6') return raw;
  return CATEGORY_COLORS[index % CATEGORY_COLORS.length];
}

function buildDonutSegments(rows, total) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const segments = [];
  let offset = 0;
  rows.forEach((row, i) => {
    const length = (row.total / total) * circumference;
    segments.push({
      key: row.id ?? `${row.name}-${i}`,
      color: categoryColor(row, i),
      dasharray: `${Math.max(length - 2, 0)} ${Math.max(circumference - length + 2, 0)}`,
      dashoffset: -offset,
    });
    offset += length;
  });
  return segments;
}

export const CategoryDonutChart = memo(function CategoryDonutChart({
  data = [],
  ariaLabel = 'Egresos por categoría',
  periodLabel = 'Todos',
}) {
  const { total, rows } = useMemo(() => {
    const sorted = (data || [])
      .map((d) => ({ ...d, total: Number(d.total) || 0 }))
      .filter((d) => d.total > 0)
      .sort((a, b) => b.total - a.total);
    const sum = sorted.reduce((acc, d) => acc + d.total, 0);
    if (!sorted.length || sum <= 0) return { total: 0, rows: [] };
    const top = sorted.slice(0, 5);
    const restTotal = sorted.slice(5).reduce((acc, d) => acc + d.total, 0);
    const other = restTotal > 0.004 ? [{ id: 'otros', name: 'Otros', total: restTotal, isOther: true }] : [];
    return { total: sum, rows: [...top, ...other] };
  }, [data]);

  if (!total) {
    return <p className="cat-chart__empty">Sin egresos en este periodo.</p>;
  }

  const radius = 54;
  const segments = buildDonutSegments(rows, total);

  return (
    <div className="cat-chart">
      <div
        className="cat-chart__donut"
        role="img"
        aria-label={`${ariaLabel}: total ${fmtMoney.format(total)} USD en ${rows.length} categoría${rows.length === 1 ? '' : 's'}`}
      >
        <svg viewBox="0 0 140 140" aria-hidden="true">
          <circle cx="70" cy="70" r={radius} className="cat-chart__track" />
          {segments.map((seg) => (
            <circle
              key={seg.key}
              cx="70"
              cy="70"
              r={radius}
              className="cat-chart__seg"
              stroke={seg.color}
              strokeDasharray={seg.dasharray}
              strokeDashoffset={seg.dashoffset}
              transform="rotate(-90 70 70)"
            />
          ))}
        </svg>
        <div className="cat-chart__center">
          <span className="lb-label">{periodLabel}</span>
          <b className="numeric">${fmtMoney.format(total)}</b>
        </div>
      </div>
      <ul className="cat-chart__legend">
        {rows.map((row, i) => (
          <li key={row.id ?? `${row.name}-${i}`}>
            <i style={{ background: categoryColor(row, i) }} aria-hidden="true" />
            <span className="cat-chart__name" title={row.name}>{row.name}</span>
            <b className="numeric">${fmtMoney.format(row.total)}</b>
            <small className="numeric">{Math.round((row.total / total) * 100)}%</small>
          </li>
        ))}
      </ul>
    </div>
  );
});

export const RateLinesChart = memo(function RateLinesChart({
  data = [],
  height = 280,
  reducedMotion = false,
  ariaLabel = 'Gráfico de evolución de tasas',
}) {
  const wrapRef = useRef(null);
  const width = useWidth(wrapRef, 640);
  const [active, setActive] = useState(null);

  const legendH = 30;
  const chartH = Math.max(120, height - legendH);
  const margin = { top: 12, right: 14, bottom: 30, left: 46 };
  const innerW = Math.max(80, width - margin.left - margin.right);
  const innerH = Math.max(60, chartH - margin.top - margin.bottom);
  const baseY = margin.top + innerH;

  const { min, max, ticks } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    data.forEach((d) => {
      LINE_SERIES.forEach(({ key }) => {
        if (d[key] != null && Number.isFinite(Number(d[key]))) {
          const v = Number(d[key]);
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      });
    });
    return niceDomain(lo, hi, 4);
  }, [data]);

  const xFor = (i) =>
    data.length > 1 ? margin.left + (i / (data.length - 1)) * innerW : margin.left + innerW / 2;
  const yFor = (value) => margin.top + innerH * (1 - (Number(value) - min) / (max - min));

  const labelIndexes = useMemo(() => {
    const n = data.length;
    if (!n) return [];
    const maxLabels = Math.max(2, Math.floor(innerW / 56));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    const idxs = [];
    for (let i = 0; i < n; i += step) idxs.push(i);
    if (idxs[idxs.length - 1] !== n - 1) idxs.push(n - 1);
    return idxs;
  }, [data.length, innerW]);

  const seriesPaths = useMemo(() => {
    const n = data.length;
    const xAt = (i) => (n > 1 ? margin.left + (i / (n - 1)) * innerW : margin.left + innerW / 2);
    const yAt = (value) => margin.top + innerH * (1 - (Number(value) - min) / (max - min));
    return LINE_SERIES.map(({ key }) => {
      let d = '';
      let segment = [];
      const flush = () => {
        if (segment.length) {
          d += `${smoothPath(segment)} `;
          segment = [];
        }
      };
      data.forEach((row, i) => {
        const value = row[key];
        if (value == null || !Number.isFinite(Number(value))) {
          flush();
          return;
        }
        segment.push([xAt(i), yAt(value)]);
      });
      flush();
      return d.trim();
    });
  }, [data, innerW, innerH, min, max, margin.left, margin.top]);

  const handleMove = (event) => {
    if (!data.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = Math.min(Math.max(event.clientX - rect.left, margin.left), margin.left + innerW);
    const idx = data.length > 1 ? Math.round(((relX - margin.left) / innerW) * (data.length - 1)) : 0;
    setActive(Math.min(data.length - 1, Math.max(0, idx)));
  };

  const activeData = active != null ? data[active] : null;
  const activeX = active != null && data.length ? xFor(active) : 0;
  const tooltipLeft = Math.min(Math.max(activeX, 96), Math.max(96, width - 96));

  return (
    <div className="chart-root">
      <div
        ref={wrapRef}
        className="chart-canvas"
        style={{ height: chartH }}
        role="img"
        aria-label={ariaLabel}
        onPointerMove={handleMove}
        onPointerDown={handleMove}
        onPointerCancel={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
      >
        {width > 0 && (
          <svg width={width} height={chartH} className="chart-svg" aria-hidden="true">
            {ticks.map((tick) => {
              const y = yFor(tick);
              return (
                <g key={tick}>
                  <line x1={margin.left} x2={margin.left + innerW} y1={y} y2={y} className="chart-grid" />
                  <text x={margin.left - 8} y={y + 4} textAnchor="end" className="chart-tick">
                    {Math.round(tick)}
                  </text>
                </g>
              );
            })}
            <line x1={margin.left} x2={margin.left + innerW} y1={baseY} y2={baseY} className="chart-axis" />
            {labelIndexes.map((i) => (
              <text key={i} x={xFor(i)} y={chartH - 8} textAnchor="middle" className="chart-tick">
                {data[i].label}
              </text>
            ))}
            {LINE_SERIES.map((s, idx) => (
              <path
                key={s.key}
                d={seriesPaths[idx]}
                fill="none"
                style={{ stroke: `var(${s.colorVar})` }}
                strokeWidth={s.key === 'usdt_bs' ? 3.5 : 3}
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={reducedMotion ? undefined : 1}
                className={reducedMotion ? undefined : 'chart-line'}
              />
            ))}
            {activeData && (
              <g>
                <line x1={activeX} x2={activeX} y1={margin.top} y2={baseY} className="chart-guide" />
                {LINE_SERIES.map((s) => {
                  const value = activeData[s.key];
                  if (value == null || !Number.isFinite(Number(value))) return null;
                  return (
                    <circle
                      key={s.key}
                      cx={activeX}
                      cy={yFor(value)}
                      r={4.5}
                      className="chart-point"
                      style={{ fill: `var(${s.colorVar})` }}
                    />
                  );
                })}
              </g>
            )}
          </svg>
        )}
        {activeData && (
          <div className="chart-tooltip" style={{ left: tooltipLeft }} aria-hidden="true">
            <p className="chart-tooltip__title">{activeData.date}</p>
            {LINE_SERIES.map((s) => (
              <p className="chart-tooltip__row" key={s.key}>
                <i className="chart-dot" style={{ background: `var(${s.colorVar})` }} /> {s.name}
                <b>{activeData[s.key] != null ? `${fmtRate.format(Number(activeData[s.key]))} Bs` : '—'}</b>
              </p>
            ))}
          </div>
        )}
      </div>
      <div className="chart-legend chart-legend--lines" aria-hidden="true">
        {LINE_SERIES.map((s) => (
          <span key={s.key} className="chart-legend__item">
            <i className="chart-legend__line" style={{ background: `var(${s.colorVar})` }} /> {s.name}
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>Datos del gráfico de evolución de tasas</caption>
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">BCV Dólar (Bs)</th>
              <th scope="col">BCV Euro (Bs)</th>
              <th scope="col">P2P USDT (Bs)</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={`${d.date}-${i}`}>
                <td>{d.date}</td>
                <td>{d.usd_bs != null ? fmtRate.format(Number(d.usd_bs)) : '—'}</td>
                <td>{d.eur_bs != null ? fmtRate.format(Number(d.eur_bs)) : '—'}</td>
                <td>{d.usdt_bs != null ? fmtRate.format(Number(d.usdt_bs)) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});
