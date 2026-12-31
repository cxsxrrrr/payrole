import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../theme';

export default function ThemeToggle({ variant = 'icon', className = '' }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  const Icon = dark ? Sun : Moon;

  if (variant === 'cluster') {
    return (
      <button
        type="button"
        onClick={toggle}
        className={className}
        aria-label={label}
        title={label}
        aria-pressed={dark}
      >
        <Icon size={21} aria-hidden="true" />
      </button>
    );
  }

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={toggle}
        className={`app-nav-util ${className}`.trim()}
        aria-label={label}
        title={label}
      >
        <Icon size={18} aria-hidden="true" />
        <span>{dark ? 'Modo claro' : 'Modo oscuro'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={`lb-icon app-theme-icon ${className}`.trim()}
      aria-label={label}
      title={label}
      aria-pressed={dark}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}
