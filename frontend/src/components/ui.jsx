import { useId, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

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

export function Input({ className = '', ...props }) {
  return <input className={`lb-input app-input ${className}`.trim()} {...props} />;
}

export function Select({ children, className = '', ...props }) {
  return (
    <select className={`lb-input lb-select ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', ...props }) {
  return <textarea className={`lb-input lb-textarea ${className}`.trim()} {...props} />;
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
      <span className="lb-spinner" aria-hidden="true" />
      <span className="app-loader__text">{text}</span>
    </div>
  );
}

export function PanelLoader({ text = 'Cargando…' }) {
  return (
    <div className="app-panel-loading" role="status" aria-live="polite">
      <span className="lb-spinner" aria-hidden="true" />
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
