import { useCallback, useMemo, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { ToastContext } from './toast-context';

const ICONS = { success: CircleCheck, danger: CircleAlert, info: Info };

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const notify = useCallback((message, tone = 'success') => {
    const id = ++idRef.current;
    setToasts((current) => [...current.slice(-2), { id, message, tone }]);
    timersRef.current.set(id, setTimeout(() => dismiss(id), 4500));
  }, [dismiss]);

  const value = useMemo(() => notify, [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="lb-toasts app-toasts" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => {
          const Icon = ICONS[t.tone] || CircleCheck;
          return (
            <div key={t.id} className={`lb-toast lb-glass app-toast app-toast--${t.tone}`} role="status">
              <Icon size={18} aria-hidden="true" />
              <span className="app-toast__msg">{t.message}</span>
              <button
                type="button"
                className="app-toast__close"
                onClick={() => dismiss(t.id)}
                aria-label="Cerrar aviso"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
