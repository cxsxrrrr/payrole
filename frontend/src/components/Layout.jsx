import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { useClerk, useUser } from '@clerk/react';
import { clearApiCache } from '../api/axios';
import { prefetchAllPages, prefetchPage } from '../routes';
import ThemeToggle from './ThemeToggle';
import {
  LayoutDashboard, ArrowRightLeft, Wallet, CreditCard, Bell, Repeat, Landmark, LogOut, ChevronLeft, CalendarDays, Menu, X,
} from 'lucide-react';

const nav = [
  { section: 'Panel', items: [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/calendar', label: 'Calendario', icon: CalendarDays },
    { path: '/transactions', label: 'Transacciones', icon: ArrowRightLeft },
    { path: '/accounts', label: 'Cuentas', icon: Landmark },
  ]},
  { section: 'Control', items: [
    { path: '/services', label: 'Servicios', icon: Wallet },
    { path: '/exchanges', label: 'Cambios', icon: Repeat },
    { path: '/payments', label: 'Pagos', icon: CreditCard },
    { path: '/reminders', label: 'Recordatorios', icon: Bell },
  ]},
];

const ROUTE_TITLES = {
  '/': 'Dashboard',
  '/calendar': 'Calendario',
  '/transactions': 'Transacciones',
  '/accounts': 'Cuentas',
  '/services': 'Servicios',
  '/exchanges': 'Cambios',
  '/payments': 'Pagos',
  '/reminders': 'Recordatorios',
};

function Brand() {
  return (
    <>
      <span className="brand-mark" aria-hidden="true">P</span>
      <span className="brand-text">
        <span className="brand-name">Payrole</span>
        <span className="brand-sub">Finanzas centrales</span>
      </span>
    </>
  );
}

function NavLinks({ pathname, onNavigate }) {
  return (
    <>
      {nav.map((group) => (
        <div key={group.section}>
          <p className="nav-section__label">{group.section}</p>
          <div className="nav-list">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={onNavigate}
                  onPointerEnter={() => prefetchPage(item.path)}
                  onFocus={() => prefetchPage(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className="nav-link"
                >
                  <Icon size={18} aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

function UserBox({ email, initial, onSignOut, className }) {
  return (
    <div className={className}>
      <span className="avatar" aria-hidden="true">{initial}</span>
      <span className="user-meta">
        <span className="user-email" title={email}>{email}</span>
        <span className="user-sub">Cuenta Clerk</span>
      </span>
      <button
        type="button"
        onClick={onSignOut}
        className="icon-btn"
        aria-label="Cerrar sesión"
        title="Cerrar sesión"
      >
        <LogOut size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function Layout() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const location = useLocation();
  const navigate = useNavigate();
  const canGoBack = location.pathname !== '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef(null);
  const drawerRef = useRef(null);
  const mainRef = useRef(null);
  const prevPathRef = useRef(location.pathname);

  // Precarga en segundo plano los chunks de las páginas cuando el navegador está libre
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => prefetchAllPages(), { timeout: 2500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(() => prefetchAllPages(), 1500);
    return () => clearTimeout(id);
  }, []);

  // Título de documento + foco en el contenido al cambiar de ruta
  useEffect(() => {
    document.title = `${ROUTE_TITLES[location.pathname] || 'Payrole'} · Payrole`;
    if (prevPathRef.current === location.pathname) return;
    prevPathRef.current = location.pathname;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  // Drawer móvil: bloqueo de scroll, Escape, trampa de foco y retorno de foco
  useEffect(() => {
    if (!menuOpen) return undefined;
    const panel = drawerRef.current;
    const menuButton = menuBtnRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = setTimeout(() => {
      panel?.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
    }, 30);

    const onKey = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusables = Array.from(
        panel.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ).filter((el) => el.getClientRects().length > 0);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const onPopState = () => setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPopState);
      document.body.style.overflow = previousOverflow;
      clearTimeout(timer);
      menuButton?.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  const email = user?.primaryEmailAddress?.emailAddress || user?.emailAddresses?.[0]?.emailAddress || 'Usuario';
  const initial = (user?.firstName || user?.username || email[0] || 'P').trim().charAt(0).toUpperCase();
  const handleSignOut = () => {
    clearApiCache();
    signOut();
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#contenido">Saltar al contenido</a>

      <aside className="sidebar" aria-label="Barra lateral">
        <div className="sidebar__brand">
          <Brand />
        </div>
        <nav className="sidebar__nav" aria-label="Navegación principal">
          <NavLinks pathname={location.pathname} />
        </nav>
        <div className="sidebar__theme">
          <ThemeToggle showLabel />
        </div>
        <UserBox className="sidebar__user" email={email} initial={initial} onSignOut={handleSignOut} />
      </aside>

      <div className="app-main">
        <header className="mobile-header">
          <div className="mobile-header__group">
            {canGoBack && (
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label="Volver a la página anterior"
                title="Volver"
                className="icon-btn"
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
            )}
            <Link to="/" className="mobile-brand" aria-label="Payrole — ir al dashboard">
              <Brand />
            </Link>
          </div>
          <ThemeToggle />
          <button
            ref={menuBtnRef}
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menú de navegación"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="icon-btn"
          >
            <Menu size={19} aria-hidden="true" />
          </button>
        </header>

        <main id="contenido" ref={mainRef} tabIndex={-1} className="app-content">
          {canGoBack && (
            <div className="back-row">
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="nb-btn nb-btn--white nb-btn--sm"
              >
                <ChevronLeft size={16} aria-hidden="true" />
                Volver
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {menuOpen && (
        <div className="drawer" role="dialog" aria-modal="true" aria-label="Menú de navegación">
          <div className="drawer__backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <div ref={drawerRef} id="mobile-menu" className="drawer__panel">
            <div className="drawer__head">
              <div className="brand-row">
                <Brand />
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMenuOpen(false)}
                aria-label="Cerrar menú"
                data-autofocus
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <nav className="drawer__nav" aria-label="Navegación móvil">
              <NavLinks pathname={location.pathname} onNavigate={() => setMenuOpen(false)} />
            </nav>
            <div className="drawer__theme">
              <ThemeToggle showLabel />
            </div>
            <UserBox className="drawer__user" email={email} initial={initial} onSignOut={handleSignOut} />
          </div>
        </div>
      )}
    </div>
  );
}
