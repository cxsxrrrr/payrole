import { useId, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import BrandLoader from './BrandLoader';

const NON_PLACEHOLDER_TYPES = new Set([
  'date', 'datetime-local', 'time', 'month', 'week', 'color', 'checkbox', 'radio',
  'file', 'hidden', 'range', 'submit', 'button', 'reset', 'image',
]);

function decimalsFromStep(step) {
  if (step === undefined || step === null || step === '' || step === 'any') return 8;
  const text = String(step).trim().toLowerCase();
  if (text.includes('e-')) {
    const exp = Number(text.split('e-')[1]);
    return Number.isFinite(exp) ? Math.max(0, Math.min(8, exp)) : 8;
  }
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : Math.min(8, text.length - dot - 1);
}

function canonicalFromValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let text = String(value).trim();
  if (!text) return '';
  let negative = false;
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  }
  text = text.replace(/\s/g, '');
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  }
  text = text.replace(/[^\d.]/g, '');
  const firstDot = text.indexOf('.');
  if (firstDot !== -1) {
    text = text.slice(0, firstDot + 1) + text.slice(firstDot + 1).replace(/\./g, '');
  }
  if (!text || text === '.') return '';
  if (text.startsWith('.')) text = `0${text}`;
  const [intRaw, fracRaw] = text.split('.');
  const int = intRaw.replace(/^0+(?=\d)/, '') || '0';
  const out = fracRaw !== undefined ? `${int}.${fracRaw}` : int;
  return `${negative ? '-' : ''}${out}`;
}

function formatNumberDisplay(canonicalRaw) {
  if (!canonicalRaw) return '';
  let text = String(canonicalRaw);
  let negative = false;
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  }
  const [intRaw, fracRaw] = text.split('.');
  const int = (intRaw || '0').replace(/^0+(?=\d)/, '');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = fracRaw !== undefined ? fracRaw : null;
  return `${negative ? '-' : ''}${grouped}${frac !== null ? `,${frac}` : ''}`;
}

function parseFormattedInput(incoming, prevDisplay, inputType, data, caret, allowNegative, maxDecimals) {
  let text = String(incoming).replace(/\s/g, '');
  if (!text) return { display: '', raw: '', caret: 0 };
  const negative = allowNegative && text.startsWith('-');
  const prevDots = (prevDisplay.match(/\./g) || []).length;
  const incomingDots = (text.match(/\./g) || []).length;
  const commaIndexOriginal = text.indexOf(',');
  let hasDecimal = commaIndexOriginal !== -1;

  if (!hasDecimal && incomingDots > 0) {
    let dotIsDecimal = false;
    let dotIndex = -1;
    const unsigned = text.replace(/^-/, '');
    const pasted = ['insertFromPaste', 'insertFromDrop', 'insertReplacementText'].includes(inputType);
    if (pasted) {
      if (incomingDots === 1 && !/^\d{1,3}(\.\d{3})+$/.test(unsigned)) {
        dotIsDecimal = true;
        dotIndex = text.indexOf('.');
      }
    } else if (inputType === 'insertText' && data === '.') {
      dotIndex = Math.max(0, (caret ?? text.length) - 1);
      if (text[dotIndex] === '.') dotIsDecimal = true;
    } else if (incomingDots > prevDots) {
      dotIndex = Math.max(0, (caret ?? text.length) - 1);
      if (text[dotIndex] !== '.') dotIndex = text.lastIndexOf('.');
      dotIsDecimal = dotIndex !== -1;
    }
    if (dotIsDecimal) {
      text = `${text.slice(0, dotIndex).replace(/\./g, '')},${text.slice(dotIndex + 1).replace(/[,.]/g, '')}`;
      hasDecimal = true;
    }
  } else if (hasDecimal) {
    const before = text.slice(0, commaIndexOriginal).replace(/\./g, '');
    const after = text.slice(commaIndexOriginal + 1).replace(/[,.]/g, '');
    text = `${before},${after}`;
  }

  let intRaw;
  let fracRaw = null;
  if (hasDecimal) {
    const ci = text.indexOf(',');
    intRaw = ci === -1 ? text : text.slice(0, ci);
    fracRaw = ci === -1 ? '' : text.slice(ci + 1);
  } else {
    intRaw = text;
  }
  let intPart = (intRaw || '').replace(/[^\d]/g, '');
  let fracPart = fracRaw === null ? null : fracRaw.replace(/[^\d]/g, '');
  if (maxDecimals <= 0) {
    if (fracPart) intPart += fracPart;
    fracPart = null;
  } else if (fracPart !== null) {
    fracPart = fracPart.slice(0, maxDecimals);
  }

  if (!intPart && fracPart === null) {
    if (negative) return { display: '-', raw: '', caret: 1 };
    return { display: '', raw: '', caret: 0 };
  }
  const intClean = intPart.replace(/^0+(?=\d)/, '') || (fracPart !== null ? '0' : '');
  if (!intClean && fracPart === null) {
    return { display: negative ? '-' : '', raw: '', caret: negative ? 1 : 0 };
  }
  const intDigitsCount = intClean.length;
  const grouped = intClean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = negative ? '-' : '';
  let display;
  let raw;
  if (fracPart !== null) {
    display = `${sign}${grouped},${fracPart}`;
    raw = `${sign}${intClean}${fracPart ? `.${fracPart}` : ''}`;
  } else {
    display = `${sign}${grouped}`;
    raw = `${sign}${intClean}`;
  }

  const rawCaret = Math.max(0, Math.min(caret ?? incoming.length, incoming.length));
  const beforeCaret = incoming.slice(0, rawCaret);
  const digitsBefore = (beforeCaret.match(/\d/g) || []).length;
  let decimalBefore = false;
  if (fracPart !== null) {
    if (commaIndexOriginal !== -1) {
      decimalBefore = rawCaret > commaIndexOriginal;
    } else if (hasDecimal) {
      decimalBefore = digitsBefore >= intDigitsCount && display.includes(',');
    }
  }
  let position;
  if (decimalBefore && fracPart !== null) {
    const commaPos = display.indexOf(',');
    const fracDigitsBefore = Math.max(0, Math.min(fracPart.length, digitsBefore - intDigitsCount));
    position = commaPos + 1 + fracDigitsBefore;
  } else {
    const target = Math.min(digitsBefore, intDigitsCount);
    if (target <= 0) {
      position = sign.length;
    } else {
      let seen = 0;
      position = sign.length;
      for (let i = sign.length; i < display.length; i += 1) {
        if (/\d/.test(display[i])) {
          seen += 1;
          position = i + 1;
          if (seen >= target) break;
        }
      }
    }
  }
  return { display, raw, caret: Math.max(0, Math.min(display.length, position)) };
}

function NumberInput({
  className = '',
  value,
  onChange,
  step,
  min,
  max,
  inputMode,
  allowNegative,
  onBlur,
  placeholder,
  ...rest
}) {
  const inputRef = useRef(null);
  const [display, setDisplay] = useState(() => formatNumberDisplay(canonicalFromValue(value)));
  const lastRawRef = useRef(canonicalFromValue(value));
  const pendingCaretRef = useRef(null);
  const maxDecimals = decimalsFromStep(step);
  const canBeNegative = allowNegative ?? (min === undefined || min === null || min === '' || Number(min) < 0);
  const effectivePlaceholder = placeholder !== undefined
    ? placeholder
    : (inputMode === 'numeric' || maxDecimals === 0 ? '0' : '0,00');

  useEffect(() => {
    const canonical = canonicalFromValue(value);
    if (canonical !== lastRawRef.current) {
      lastRawRef.current = canonical;
      setDisplay(formatNumberDisplay(canonical));
    }
  }, [value]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || pendingCaretRef.current == null) return;
    const pos = pendingCaretRef.current;
    pendingCaretRef.current = null;
    if (document.activeElement === el) {
      try { el.setSelectionRange(pos, pos); } catch { /* input sin selección */ }
    }
  }, [display]);

  const handleChange = (event) => {
    const el = event.target;
    const incoming = el.value;
    const caret = el.selectionStart ?? incoming.length;
    const parsed = parseFormattedInput(
      incoming,
      display,
      event.nativeEvent?.inputType || '',
      event.nativeEvent?.data ?? null,
      caret,
      canBeNegative,
      maxDecimals,
    );
    if (parsed.display === display) {
      if (el.value !== display) el.value = display;
      try { el.setSelectionRange(parsed.caret, parsed.caret); } catch { /* input sin selección */ }
      return;
    }
    lastRawRef.current = parsed.raw;
    setDisplay(parsed.display);
    pendingCaretRef.current = parsed.caret;
    onChange?.({
      target: { value: parsed.raw, name: rest.name },
      currentTarget: el,
      nativeEvent: event.nativeEvent,
    });
  };

  const handleBlur = (event) => {
    const normalized = formatNumberDisplay(canonicalFromValue(lastRawRef.current));
    if (normalized !== display) setDisplay(normalized);
    onBlur?.(event);
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode={inputMode || (maxDecimals === 0 ? 'numeric' : 'decimal')}
      className={`lb-input app-input app-number-input ${className}`.trim()}
      value={display}
      placeholder={effectivePlaceholder}
      onChange={handleChange}
      onBlur={handleBlur}
      min={min}
      max={max}
      step={step}
    />
  );
}

const BTN_VARIANTS = {
  primary: 'lb-btn--cobalt',
  emerald: 'lb-btn--mint',
  mint: 'lb-btn--mint',
  ghost: '',
  white: '',
  dark: 'lb-btn--lemon',
  lemon: 'lb-btn--lemon',
  accent: 'lb-btn--lemon',
  danger: 'lb-btn--pink',
  pink: 'lb-btn--pink',
};
const BTN_SIZES = { sm: 'lb-btn--sm', md: '', lg: 'lb-btn--lg' };

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  disabled,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`lb-btn ${BTN_VARIANTS[variant] ?? ''} ${BTN_SIZES[size] ?? ''} app-btn ${className}`.trim()}
      {...props}
    >
      <span className="lb-btn__label">
        {loading && <span className="lb-spinner app-btn__spinner" aria-hidden="true" />}
        {children}
      </span>
    </button>
  );
}

const BADGE_TONES = {
  neutral: '',
  emerald: 'lb-tag--mint',
  mint: 'lb-tag--mint',
  success: 'lb-tag--mint',
  amber: 'lb-tag--lemon',
  warning: 'lb-tag--lemon',
  rose: 'lb-tag--pink',
  red: 'lb-tag--pink',
  danger: 'lb-tag--pink',
  pink: 'lb-tag--pink',
  sky: 'lb-tag--cobalt',
  violet: 'lb-tag--cobalt',
  cobalt: 'lb-tag--cobalt',
};

export function Badge({ children, tone = 'neutral', className = '' }) {
  return (
    <span className={`lb-tag ${BADGE_TONES[tone] ?? ''} ${className}`.trim()}>
      {children}
    </span>
  );
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <div className={`app-field ${className}`.trim()}>
      <label className="app-field__label">
        {label && <span>{label}</span>}
        {children}
      </label>
      {error ? (
        <span className="form-error" role="alert">{error}</span>
      ) : hint ? (
        <span className="app-field__hint">{hint}</span>
      ) : null}
    </div>
  );
}

export function Input({ className = '', type = 'text', placeholder, ...props }) {
  if (type === 'number') {
    return <NumberInput className={className} placeholder={placeholder} {...props} />;
  }
  const effectivePlaceholder = placeholder !== undefined
    ? placeholder
    : (NON_PLACEHOLDER_TYPES.has(type) ? undefined : 'Escribe aquí…');
  return (
    <input
      type={type}
      className={`lb-input app-input ${className}`.trim()}
      placeholder={effectivePlaceholder}
      {...props}
    />
  );
}

export function Select({ children, className = '', ...props }) {
  return (
    <select className={`lb-input lb-select ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', placeholder, ...props }) {
  return (
    <textarea
      className={`lb-input lb-textarea ${className}`.trim()}
      placeholder={placeholder !== undefined ? placeholder : 'Escribe aquí…'}
      {...props}
    />
  );
}

/** Control segmentado con la gota viajera de Liquid Brutal. */
export function Segmented({ options, value, onChange, ariaLabel, className = '' }) {
  const ref = useRef(null);
  const onChangeRef = useRef(onChange);
  const optionsRef = useRef(options);

  useEffect(() => {
    onChangeRef.current = onChange;
    optionsRef.current = options;
  }, [onChange, options]);

  useEffect(() => {
    const seg = ref.current;
    if (!seg) return undefined;
    window.LiquidBrutal?.init(seg);
    const handler = (event) => onChangeRef.current?.(event.detail?.value);
    seg.addEventListener('lb:change', handler);
    return () => seg.removeEventListener('lb:change', handler);
  }, []);

  // Mantiene la gota alineada si el valor cambia desde fuera (p. ej. reinicio de filtros).
  useEffect(() => {
    const seg = ref.current;
    if (!seg) return;
    const idx = Math.max(0, options.findIndex((o) => o.value === value));
    const item = seg.querySelectorAll('.lb-seg__item')[idx];
    const drop = seg.querySelector('.lb-seg__drop');
    if (!item || !drop) return;
    drop.style.setProperty('--l', `${item.offsetLeft}px`);
    drop.style.setProperty('--r', `${seg.clientWidth - item.offsetLeft - item.offsetWidth}px`);
  }, [value, options]);

  return (
    <div
      ref={ref}
      className={`lb-seg lb-glass app-seg ${className}`.trim()}
      aria-label={ariaLabel}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="lb-seg__item"
          data-value={option.value}
          aria-checked={option.value === value ? 'true' : 'false'}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide = false }) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.getClientRects().length > 0);
      if (!focusables.length) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Mientras el diálogo está abierto, el resto de la app queda inerte para lectores/teclado
    const rootEl = document.getElementById('root');
    if (rootEl) rootEl.setAttribute('inert', '');

    const timer = setTimeout(() => {
      if (!dialogRef.current) return;
      window.LiquidBrutal?.init(dialogRef.current);
      const target =
        dialogRef.current.querySelector('[data-autofocus]') ||
        dialogRef.current.querySelector('input:not([type="hidden"]), select, textarea') ||
        dialogRef.current.querySelector('button');
      (target || dialogRef.current).focus({ preventScroll: true });
    }, 50);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (rootEl) rootEl.removeAttribute('inert');
      clearTimeout(timer);
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="app-modal">
      <div className="app-modal__backdrop" onClick={() => onCloseRef.current?.()} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`app-modal__dialog ${wide ? 'app-modal__dialog--wide' : ''}`.trim()}
      >
        <div className="app-modal__head">
          <h2 id={titleId} className="app-modal__title">{title}</h2>
          <button type="button" className="icon-btn" onClick={() => onCloseRef.current?.()} aria-label="Cerrar ventana">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

export function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="app-empty">
      <span className="app-empty__icon" aria-hidden="true">
        <Icon size={24} />
      </span>
      <h3 className="app-empty__title">{title}</h3>
      <p className="app-empty__text">{text}</p>
      {action && <div className="app-empty__action">{action}</div>}
    </div>
  );
}

export function PageLoader({ text = 'Cargando…' }) {
  return (
    <div className="app-loader" role="status" aria-live="polite">
      <BrandLoader size="md" />
      <span className="app-loader__text">{text}</span>
    </div>
  );
}

export function PanelLoader({ text = 'Cargando…' }) {
  return (
    <div className="app-panel-loading" role="status" aria-live="polite">
      <BrandLoader size="sm" />
      <span>{text}</span>
    </div>
  );
}

function pageWindow(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = [1];
  if (page > 3) out.push('…');
  for (let p = Math.max(2, page - 1); p <= Math.min(pages - 1, page + 1); p++) out.push(p);
  if (page < pages - 2) out.push('…');
  out.push(pages);
  return out;
}

export function Pager({ page, pages, count, onPage, itemLabel = 'resultados', className = '' }) {
  if (pages <= 1) return null;
  return (
    <div className={`app-pager ${className}`.trim()}>
      <p className="app-pager__info">
        {count.toLocaleString('es-VE')} {itemLabel} · página {page} de {pages}
      </p>
      <nav aria-label="Paginación" className="app-pager__nav">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Página anterior"
          className="lb-btn lb-btn--sm app-pagebtn"
        >
          <span className="lb-btn__label"><ChevronLeft size={16} aria-hidden="true" /></span>
        </button>
        {pageWindow(page, pages).map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="app-pager__gap" aria-hidden="true">…</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPage(p)}
              aria-current={p === page ? 'page' : undefined}
              aria-label={`Página ${p}`}
              className={`lb-btn lb-btn--sm app-pagebtn ${p === page ? 'lb-btn--lemon' : ''}`.trim()}
            >
              <span className="lb-btn__label">{p}</span>
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label="Página siguiente"
          className="lb-btn lb-btn--sm app-pagebtn"
        >
          <span className="lb-btn__label"><ChevronRight size={16} aria-hidden="true" /></span>
        </button>
      </nav>
    </div>
  );
}
