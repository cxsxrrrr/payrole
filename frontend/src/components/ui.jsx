import { useId, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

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
  const variants = {
    primary: '',
    emerald: 'nb-btn--mint',
    ghost: 'nb-btn--white',
    white: 'nb-btn--white',
    dark: 'nb-btn--dark',
    accent: 'nb-btn--accent',
    danger: 'nb-btn--danger',
  };
  const sizes = {
    sm: 'nb-btn--sm',
    md: '',
    lg: 'nb-btn--lg',
  };
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`nb-btn ${variants[variant] ?? ''} ${sizes[size] ?? ''} ${className}`}
      {...props}
    >
      {loading && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'neutral', className = '' }) {
  return (
    <span className={`badge badge--${tone} ${className}`}>
      {children}
    </span>
  );
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <div className={`nb-field ${className}`}>
      <label className="nb-field__label">
        {label && <span>{label}</span>}
        {children}
      </label>
      {error ? (
        <span className="form-error" role="alert">{error}</span>
      ) : hint ? (
        <span className="nb-field__hint">{hint}</span>
      ) : null}
    </div>
  );
}

export function Input({ className = '', ...props }) {
  return <input className={`nb-input ${className}`} {...props} />;
}

export function Select({ children, className = '', ...props }) {
  return (
    <select className={`nb-select ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', ...props }) {
  return <textarea className={`nb-textarea ${className}`} {...props} />;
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

    const timer = setTimeout(() => {
      if (!dialogRef.current) return;
      const target =
        dialogRef.current.querySelector('[data-autofocus]') ||
        dialogRef.current.querySelector('input:not([type="hidden"]), select, textarea') ||
        dialogRef.current.querySelector('button');
      (target || dialogRef.current).focus({ preventScroll: true });
    }, 50);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      clearTimeout(timer);
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="modal">
      <div className="modal__backdrop" onClick={() => onCloseRef.current?.()} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`modal__dialog ${wide ? 'modal__dialog--wide' : ''}`}
      >
        <div className="modal__head">
          <h2 id={titleId} className="modal__title">{title}</h2>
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
    <div className="empty animate-fade-up">
      <span className="tile tile--primary empty__icon" aria-hidden="true">
        <Icon />
      </span>
      <h3 className="empty__title">{title}</h3>
      <p className="empty__text">{text}</p>
      {action && <div className="empty__action">{action}</div>}
    </div>
  );
}

export function PageLoader({ text = 'Cargando…' }) {
  return (
    <div className="loader" role="status" aria-live="polite">
      <span className="spinner spinner--lg" aria-hidden="true" />
      <span className="loader__text">{text}</span>
    </div>
  );
}

export function PanelLoader({ text = 'Cargando…' }) {
  return (
    <div className="panel-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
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

export function Pager({ page, pages, count, onPage, itemLabel = 'resultados' }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <p className="pager__info">
        {count.toLocaleString('es-VE')} {itemLabel} · página {page} de {pages}
      </p>
      <nav aria-label="Paginación" className="pager__nav">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Página anterior"
          className="pager__btn"
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        {pageWindow(page, pages).map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="pager__gap" aria-hidden="true">…</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPage(p)}
              aria-current={p === page ? 'page' : undefined}
              aria-label={`Página ${p}`}
              className="pager__btn"
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label="Página siguiente"
          className="pager__btn"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
