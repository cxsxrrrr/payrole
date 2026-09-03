import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  ...props
}) {
  const styles = {
    primary:
      'bg-violet-600 hover:bg-violet-500 text-white shadow-[0_8px_24px_-10px_rgba(139,92,246,0.8)]',
    emerald:
      'bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold shadow-[0_8px_24px_-10px_rgba(52,211,153,0.7)]',
    ghost:
      'bg-white/5 hover:bg-white/10 text-ink border border-line',
    danger:
      'bg-white/5 hover:bg-rose-500/20 text-rose-400 border border-line',
    subtle:
      'bg-transparent hover:bg-white/5 text-mote hover:text-ink',
  };
  const sizes = {
    sm: 'h-8 px-3 text-xs',
    md: 'h-10 px-4 text-sm',
    lg: 'h-12 px-6 text-base',
  };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 disabled:opacity-45 disabled:pointer-events-none active:scale-[0.98] ${styles[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'neutral', className = '' }) {
  const tones = {
    neutral: 'bg-white/10 text-mote border-line',
    emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/25',
    rose: 'bg-rose-500/20 text-rose-300 border-rose-400/25',
    amber: 'bg-amber-400/20 text-amber-300 border-amber-300/25',
    violet: 'bg-violet-500/20 text-violet-300 border-violet-400/25',
    sky: 'bg-sky-500/20 text-sky-300 border-sky-400/25',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      {label && <span className="block text-xs font-semibold uppercase tracking-wider text-mote">{label}</span>}
      {children}
      {error ? (
        <span className="block text-xs text-rose-400">{error}</span>
      ) : hint ? (
        <span className="block text-xs text-faint">{hint}</span>
      ) : null}
    </label>
  );
}

export function Input({ className = '', ...props }) {
  return (
    <input
      className={`w-full h-11 rounded-xl border border-line bg-white/5 px-3.5 text-sm text-ink placeholder:text-faint transition-all hover:border-line-strong focus:border-violet-500 focus:bg-violet-500/5 focus:outline-none ${className}`}
      {...props}
    />
  );
}

export function Select({ children, className = '', ...props }) {
  return (
    <select
      className={`w-full h-11 rounded-xl border border-line bg-ground-2 px-3.5 text-sm text-ink transition-all hover:border-line-strong focus:border-violet-500 focus:outline-none [&>option]:bg-ground-2 [&>option]:text-ink ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({ className = '', ...props }) {
  return (
    <textarea
      className={`w-full rounded-xl border border-line bg-white/5 px-3.5 py-3 text-sm text-ink placeholder:text-faint transition-all hover:border-line-strong focus:border-violet-500 focus:outline-none ${className}`}
      {...props}
    />
  );
}

export function Modal({ open, onClose, title, children, wide = false }) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const trapFocus = (e) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusables = dialogRef.current.querySelectorAll(
        'button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trapFocus);
    document.body.style.overflow = 'hidden';
    const previousFocus = document.activeElement;
    const timer = setTimeout(() => {
      dialogRef.current?.querySelector('input, select, textarea')?.focus({ preventScroll: true });
    }, 40);
    return () => {
      document.removeEventListener('keydown', trapFocus);
      document.body.style.overflow = '';
      clearTimeout(timer);
      previousFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="flex min-h-full items-start sm:items-center justify-center p-4 sm:p-6">
        <div
          ref={dialogRef}
          className={`relative glass-strong w-full ${wide ? 'max-w-2xl' : 'max-w-md'} p-6 shadow-glass animate-fade-up`}
        >
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-lg font-semibold text-ink">{title}</h3>
            <button
              onClick={onClose}
              aria-label="Cerrar"
              className="h-9 w-9 grid place-items-center rounded-lg text-mote hover:bg-white/10 hover:text-ink transition"
            >
              <X size={18} />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-up">
      <div className="h-14 w-14 grid place-items-center rounded-2xl bg-white/10 border border-line text-mote mb-4">
        <Icon size={24} />
      </div>
      <h3 className="font-display font-semibold text-lg text-ink">{title}</h3>
      <p className="text-sm text-mote max-w-sm mt-1">{text}</p>
      {action && <div className="mt-5">{action}</div>}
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
    <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-line flex-wrap">
      <p className="text-xs text-faint">
        {count.toLocaleString('es-VE')} {itemLabel} · página {page} de {pages}
      </p>
      <nav aria-label="Paginación" className="flex items-center gap-1">
        <button
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Página anterior"
          className="h-9 px-3 rounded-lg text-sm text-mote hover:text-ink hover:bg-white/10 transition disabled:opacity-40 disabled:pointer-events-none"
        >
          ←
        </button>
        {pageWindow(page, pages).map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="px-1.5 text-faint text-sm">…</span>
          ) : (
            <button
              key={p}
              onClick={() => onPage(p)}
              aria-current={p === page ? 'page' : undefined}
              className={`h-9 w-9 grid place-items-center rounded-lg text-sm font-medium transition ${
                p === page ? 'bg-violet-600/25 text-violet-200 border border-violet-500/30' : 'text-mote hover:text-ink hover:bg-white/10'
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label="Página siguiente"
          className="h-9 px-3 rounded-lg text-sm text-mote hover:text-ink hover:bg-white/10 transition disabled:opacity-40 disabled:pointer-events-none"
        >
          →
        </button>
      </nav>
    </div>
  );
}
