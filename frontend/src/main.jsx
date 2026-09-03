import { ClerkProvider } from '@clerk/react';
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

export const clerkTheme = {
  variables: {
    colorPrimary: '#8b5cf6',
    colorBackground: '#0d1220',
    colorText: '#e8ecf4',
    colorTextSecondary: '#96a2b8',
    colorInputBackground: 'rgba(255,255,255,0.05)',
    colorInputText: '#e8ecf4',
    colorDanger: '#fb7185',
    borderRadius: '14px',
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    fontSize: '14px',
  },
  elements: {
    card: 'border: 1px solid rgba(255,255,255,0.08); box-shadow: 0 18px 38px -18px rgba(0,0,0,0.7); width: min(100%, 440px); margin: 0 auto;',
    headerTitle: "font-family: 'Space Grotesk', system-ui, sans-serif; font-weight: 600; letter-spacing: -0.02em; font-size: 22px; color: #e8ecf4;",
    headerSubtitle: 'color: #96a2b8;',
    socialButtonsBlockButton: 'background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; color: #e8ecf4;',
    formFieldLabel: 'color: #96a2b8; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em;',
    formFieldInput: 'background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); color: #e8ecf4; border-radius: 12px;',
    buttonPrimary: 'background: #8b5cf6; border-radius: 12px; font-weight: 600;',
    formErrorText: 'background: rgba(251,113,133,0.12); border: 1px solid rgba(251,113,133,0.25); color: #fda4af; border-radius: 12px;',
    formErrorTextIcon: 'color: #fb7185;',
    dividerLine: 'background: rgba(255,255,255,0.08);',
    dividerText: 'color: #808ba4;',
    footerActionText: 'color: #96a2b8;',
    footerActionLink: 'color: #a78bfa; font-weight: 500;',
    footer: 'background: transparent;',
  },
  layout: {
    showOptionalFields: false,
  },
};

if (!publishableKey) {
  createRoot(document.getElementById('root')).render(
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0a0e17', color: '#e8ecf4', fontFamily: 'Inter, system-ui, sans-serif', padding: '24px', textAlign: 'center' }}>
      <div>
        <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Payrole</h1>
        <p style={{ margin: '0 0 4px', opacity: 0.8 }}>Falta VITE_CLERK_PUBLISHABLE_KEY en <code>.env</code>.</p>
        <p style={{ margin: 0, opacity: 0.6, fontSize: 13 }}>Corre <code>clerk env pull</code> y reinicia el dev server.</p>
      </div>
    </div>,
  );
} else {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <ClerkProvider afterSignOutUrl="/" appearance={clerkTheme}>
        <App />
      </ClerkProvider>
    </StrictMode>,
  );
}
