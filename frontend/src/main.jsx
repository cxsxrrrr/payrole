import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/liquid-brutal.js';
import './styles/liquid-brutal.css';
import './styles/liquid-brutal-calma.css';
import './styles/liquid-brutal-desktop.css';
import './styles/liquid-brutal-retro.css';
import './index.css';
import Root from './Root.jsx';
import BrandMark from './components/BrandMark.jsx';
import { initTheme } from './theme';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

initTheme();

if (!publishableKey) {
  createRoot(document.getElementById('root')).render(
    <main className="fallback">
      <div className="lb-panel">
        <span className="lb-brand"><BrandMark />Payrole</span>
        <h1>Payrole</h1>
        <p>Falta <code>VITE_CLERK_PUBLISHABLE_KEY</code> en <code>.env</code>.</p>
        <p className="lb-muted">Corre <code>clerk env pull</code> y reinicia el servidor de desarrollo.</p>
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
