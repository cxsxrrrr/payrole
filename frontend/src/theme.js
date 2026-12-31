import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'payrole-theme';
const THEME_COLORS = { light: '#FFF9E3', dark: '#14121F' };
const listeners = new Set();

function notify() {
  listeners.forEach((callback) => callback());
}

function currentTheme() {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function applyTheme(theme, persist = true) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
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
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'light');
  return { theme, toggle: toggleTheme };
}

/** Sincroniza el tema con la preferencia del sistema mientras el usuario no elija uno manual. */
export function initTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const initial = document.documentElement.getAttribute('data-theme') || (media.matches ? 'dark' : 'light');
  applyTheme(initial === 'dark' ? 'dark' : 'light', false);

  if (media.addEventListener) {
    media.addEventListener('change', (event) => {
      const saved = readStored();
      if (saved !== 'light' && saved !== 'dark') {
        applyTheme(event.matches ? 'dark' : 'light', false);
      }
    });
  }
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && (event.newValue === 'light' || event.newValue === 'dark')) {
      applyTheme(event.newValue, false);
    }
  });
}
