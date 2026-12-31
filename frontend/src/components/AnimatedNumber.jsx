import { useEffect, useRef, useState } from 'react';

/** Cuenta animada (ease-out cúbica) para importes, respetando reduced-motion. */
export default function AnimatedNumber({ value, format, duration = 600 }) {
  const target = Number(value) || 0;
  const displayRef = useRef(0);
  const rafRef = useRef(0);
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const still = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const from = displayRef.current;
    if (still || !Number.isFinite(target) || from === target || duration <= 0) {
      displayRef.current = target;
      setDisplay(target);
      return undefined;
    }
    const start = performance.now();
    const tick = (now) => {
      const k = Math.min((now - start) / duration, 1);
      const eased = 1 - (1 - k) ** 3;
      const next = from + (target - from) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (k < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        displayRef.current = target;
        setDisplay(target);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, duration]);

  return <>{format ? format(display) : display.toLocaleString('es-VE', { maximumFractionDigits: 2 })}</>;
}
