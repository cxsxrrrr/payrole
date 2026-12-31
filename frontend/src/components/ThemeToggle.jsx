import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../theme';

export default function ThemeToggle({ showLabel = false, className = '' }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  const base = showLabel ? 'nb-btn nb-btn--white nb-btn--sm' : 'icon-btn';

  return (
    <button
      type="button"
      onClick={toggle}
      className={`${base} ${className}`.trim()}
      aria-label={label}
      title={label}
      aria-pressed={dark}
    >
      {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
      {showLabel && <span>{dark ? 'Modo claro' : 'Modo oscuro'}</span>}
    </button>
  );
}
