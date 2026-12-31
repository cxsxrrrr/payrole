import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'payrole-theme';
const THEME_COLORS = { light: '#f2f1ea', dark: '#000000' };
const listeners = new Set();

function notify() {
  listeners.forEach((callback) => callback());
}

function currentTheme() {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-lb-theme') === 'light' ? 'light' : 'dark';
}

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function applyTheme(theme, persist = true) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-lb-theme', next);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[next]);
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* almacenamiento no disponible */
    }
  }
  notify();
}

export function toggleTheme() {
  applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}

function subscribe(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'dark');
  return { theme, toggle: toggleTheme };
}

/** Aplica el tema guardado (Calma oscuro por defecto) y sincroniza entre pestañas. */
export function initTheme() {
  const attr = document.documentElement.getAttribute('data-lb-theme');
  const stored = readStored();
  const initial = stored === 'light' || stored === 'dark' ? stored : attr === 'light' ? 'light' : 'dark';
  applyTheme(initial, false);

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && (event.newValue === 'light' || event.newValue === 'dark')) {
      applyTheme(event.newValue, false);
    }
  });
}
