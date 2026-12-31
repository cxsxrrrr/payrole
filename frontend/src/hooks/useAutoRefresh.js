import { useEffect, useRef } from 'react';

/**
 * Revalida datos automáticamente: cada `intervalMs`, al volver a la pestaña,
 * al recuperar foco o al volver la conexión. Se pausa si la pestaña está oculta,
 * si no hay red o si hay un diálogo abierto (para no interrumpir al usuario).
 */
export default function useAutoRefresh(callback, intervalMs = 30000) {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    let timer = null;
    let lastRun = 0;

    const canRun = () => {
      if (document.visibilityState !== 'visible') return false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      if (document.querySelector('[role="dialog"], dialog[open]')) return false;
      return true;
    };

    const run = () => {
      const now = Date.now();
      if (!canRun() || now - lastRun < 2000) return;
      lastRun = now;
      callbackRef.current?.();
    };

    const start = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(run, intervalMs);
    };
    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        run();
        start();
      } else {
        stop();
      }
    };
    const onFocus = () => run();
    const onOnline = () => run();

    start();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [intervalMs]);
}
