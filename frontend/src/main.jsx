import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import Root from './Root.jsx';
import { initTheme } from './theme';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

initTheme();

if (!publishableKey) {
  createRoot(document.getElementById('root')).render(
    <main className="fallback">
      <div className="nb-card">
        <span className="brand-mark" aria-hidden="true">P</span>
        <h1>Payrole</h1>
        <p>Falta <code>VITE_CLERK_PUBLISHABLE_KEY</code> en <code>.env</code>.</p>
        <p className="nb-muted">Corre <code>clerk env pull</code> y reinicia el servidor de desarrollo.</p>
      </div>
    </main>
  );
} else {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <Root />
    </StrictMode>
  );
}
