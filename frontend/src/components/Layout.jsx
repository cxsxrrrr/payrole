import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { useClerk, useUser } from '@clerk/react';
import api, { clearApiCache } from '../api/axios';
import { prefetchAllPages, prefetchPage } from '../routes';
import ThemeToggle from './ThemeToggle';
import NotificationsButton from './NotificationsButton';
import BrandMark from './BrandMark';
import useMediaQuery from '../hooks/useMediaQuery';
import {
  LayoutDashboard, ArrowRightLeft, Wallet, CreditCard, Bell, Repeat, Landmark, LogOut,
  ChevronLeft, CalendarDays, Plus, Eye, EyeOff, HandCoins, X, Menu, PiggyBank, CalendarClock,
} from 'lucide-react';

const nav = [
  {
    section: 'Panel',
    items: [
      { path: '/', label: 'Dashboard', icon: LayoutDashboard },
      { path: '/calendar', label: 'Calendario', icon: CalendarDays },
      { path: '/transactions', label: 'Transacciones', icon: ArrowRightLeft },
      { path: '/accounts', label: 'Cuentas', icon: Landmark },
      { path: '/savings', label: 'Ahorros', icon: PiggyBank },
      { path: '/recurring', label: 'Recurrentes', icon: CalendarClock },
    ],
  },
  {
    section: 'Control',
    items: [
      { path: '/services', label: 'Servicios', icon: Wallet },
      { path: '/exchanges', label: 'Cambios', icon: Repeat },
      { path: '/payments', label: 'Pagos', icon: CreditCard },
      { path: '/reminders', label: 'Recordatorios', icon: Bell },
      { path: '/splits', label: 'Compartidos', icon: HandCoins },
    ],
  },
];

const mobileTabs = [
  { path: '/', label: 'Inicio', icon: LayoutDashboard },
  { path: '/transactions', label: 'Registro', icon: ArrowRightLeft },
  { path: '/calendar', label: 'Calendario', tinyLabel: 'Calend.', icon: CalendarDays },
  { path: '/accounts', label: 'Cuentas', icon: Landmark },
];

const moreItems = [
  { path: '/services', label: 'Servicios', icon: Wallet },
  { path: '/exchanges', label: 'Cambios', icon: Repeat },
  { path: '/payments', label: 'Pagos', icon: CreditCard },
  { path: '/savings', label: 'Ahorros', icon: PiggyBank },
  { path: '/recurring', label: 'Recurrentes', icon: CalendarClock },
  { path: '/reminders', label: 'Recordatorios', icon: Bell },
  { path: '/splits', label: 'Gastos compartidos', icon: HandCoins },
];

const ROUTE_TITLES = {
  '/': 'Dashboard',
  '/calendar': 'Calendario',
  '/transactions': 'Transacciones',
  '/accounts': 'Cuentas',
  '/services': 'Servicios',
  '/exchanges': 'Cambios',
  '/payments': 'Pagos',
  '/savings': 'Ahorros',
  '/recurring': 'Recurrentes',
  '/reminders': 'Recordatorios',
  '/splits': 'Gastos compartidos',
};

function isActive(pathname, path) {
  if (path === '/') return pathname === '/';
  if (path === '/splits') return pathname === '/splits' || pathname.startsWith('/splits/');
  return pathname === path || pathname.startsWith(path + '/');
}

function pageTitle(pathname) {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (pathname.startsWith('/splits/')) return 'Gastos compartidos';
  return 'Payrole';
}

function UserBox({ email, initial, onSignOut, className = '' }) {
  return (
    <div className={`lb-sidebar-user ${className}`.trim()}>
      <span className="lb-avatar" aria-hidden="true">{initial}</span>
      <span className="lb-user-meta">
        <b title={email}>{email}</b>
        <small>Cuenta Clerk</small>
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
  const isMobile = useMediaQuery('(max-width: 699px)');
  const [hideAmounts, setHideAmounts] = useState(false);
  const [navVersion, setNavVersion] = useState(0);
  const [sheetTick, setSheetTick] = useState(0);
  const rootRef = useRef(null);
  const mainRef = useRef(null);
  const moreDialogRef = useRef(null);
  const prevPathRef = useRef(location.pathname);
  const lastNavRef = useRef(null);
  const pathRef = useRef(location.pathname);

  useEffect(() => {
    pathRef.current = location.pathname;
  }, [location.pathname]);

  const canGoBack = location.pathname !== '/';
  const title = pageTitle(location.pathname);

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
    document.title = `${pageTitle(location.pathname)} · Payrole`;
    if (prevPathRef.current === location.pathname) return;
    prevPathRef.current = location.pathname;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
    const source = lastNavRef.current;
    lastNavRef.current = null;
    // Si la navegación no vino de la barra lateral/pestañas, se remontan para recolocar la gota
    if (source !== 'side' && source !== 'tab') setNavVersion((v) => v + 1);
  }, [location.pathname]);

  // Inicializa los comportamientos de Liquid Brutal sobre el árbol renderizado
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    window.LiquidBrutal?.init(root);
  }, [location.pathname, navVersion, isMobile, sheetTick]);

  // Cierra la hoja "Más" si se navega desde uno de sus enlaces
  useEffect(() => {
    const dialog = moreDialogRef.current;
    if (dialog?.open) dialog.close();
  }, [location.pathname]);

  // La hoja "Más" usa <dialog> nativo: al cerrarse restaura la gota de la pestaña activa
  useEffect(() => {
    const dialog = moreDialogRef.current;
    if (!dialog) return undefined;
    const onClose = () => {
      setSheetTick((t) => t + 1);
      requestAnimationFrame(() => {
        const bar = rootRef.current?.querySelector('.lb-tabbar');
        const path = pathRef.current;
        const activeTab = mobileTabs.find((tab) => isActive(path, tab.path));
        if (bar && activeTab) {
          const btn = bar.querySelector(`.lb-tab[data-path="${activeTab.path}"]`);
          btn?.click();
        }
      });
    };
    dialog.addEventListener('close', onClose);
    return () => dialog.removeEventListener('close', onClose);
  }, [isMobile, navVersion]);

  const email = user?.primaryEmailAddress?.emailAddress || user?.emailAddresses?.[0]?.emailAddress || 'Usuario';
  const initial = (user?.firstName || user?.username || email[0] || 'P').trim().charAt(0).toUpperCase();

  // Sincroniza el correo real de Clerk con el usuario local para que las
  // invitaciones por correo siempre encuentren la cuenta.
  const syncEmail = email === 'Usuario' ? '' : email;
  const syncFirstName = user?.firstName || '';
  const syncLastName = user?.lastName || '';
  useEffect(() => {
    if (!syncEmail) return undefined;
    let cancelled = false;
    api.post('/accounts/users/me_sync/', {
      email: syncEmail,
      first_name: syncFirstName,
      last_name: syncLastName,
    }).then((res) => {
      if (!cancelled && res.data?.merged) window.location.reload();
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [syncEmail, syncFirstName, syncLastName]);
  const handleSignOut = () => {
    clearApiCache();
    signOut();
  };

  const handleNavigate = (path, source) => {
    lastNavRef.current = path === pathRef.current ? null : source;
  };

  const closeMore = () => {
    const dialog = moreDialogRef.current;
    if (dialog?.open) dialog.close();
  };

  // La gota de la tabbar se puede arrastrar: al pasar por otra pestaña o al
  // soltar, navega a esa sección (y al soltar sobre «Más» abre la hoja).
  useEffect(() => {
    if (!isMobile) return undefined;
    const root = rootRef.current;
    if (!root) return undefined;
    const onTabChange = (event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.classList.contains('lb-tabbar')) return;
      const source = event.detail?.source;
      if (source !== 'drag' && source !== 'release') return;
      const idx = event.detail?.index;
      if (typeof idx !== 'number') return;
      if (idx >= mobileTabs.length) {
        if (source === 'release') root.querySelector('[data-lb-open="more"]')?.click();
        return;
      }
      const tab = mobileTabs[idx];
      if (!tab || pathRef.current === tab.path) return;
      lastNavRef.current = 'tab';
      prefetchPage(tab.path);
      navigate(tab.path);
    };
    root.addEventListener('lb:change', onTabChange);
    return () => root.removeEventListener('lb:change', onTabChange);
  }, [isMobile, navigate]);

  const privacyLabel = hideAmounts ? 'Mostrar montos' : 'Ocultar montos';
  const moreActive = !mobileTabs.some((tab) => isActive(location.pathname, tab.path));

  return (
    <div className="app-root" ref={rootRef}>
      <a className="skip-link" href="#contenido">Saltar al contenido</a>

      {!isMobile ? (
        <div className={`lb-shell lb-only-desktop ${hideAmounts ? 'lb-hidden-amounts' : ''}`.trim()}>
          <aside key={`side-${navVersion}`} className="lb-sidebar" aria-label="Barra lateral">
            <Link to="/" className="lb-brand" aria-label="Payrole — ir al dashboard">
              <BrandMark />
              <span>Payrole</span>
            </Link>

            <nav className="sidebar__nav" aria-label="Navegación principal">
              {nav.map((group) => (
                <div className="lb-nav__group" key={group.section}>
                  <p>{group.section}</p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        data-value={item.label}
                        onClick={() => handleNavigate(item.path, 'side')}
                        onPointerEnter={() => prefetchPage(item.path)}
                        onFocus={() => prefetchPage(item.path)}
                        aria-current={isActive(location.pathname, item.path) ? 'page' : undefined}
                        className="lb-nav__item"
                      >
                        <Icon size={18} aria-hidden="true" />
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="lb-nav__foot">
              <UserBox className="app-sidebar-user" email={email} initial={initial} onSignOut={handleSignOut} />
              <ThemeToggle variant="sidebar" />
            </div>
          </aside>

          <div className="lb-shell__main">
            <header className="lb-topbar">
              <p className="lb-topbar__title">{title}</p>
              <div className="lb-topbar__actions">
                <NotificationsButton variant="topbar" />
                <button
                  type="button"
                  className="lb-icon lb-topbar__privacy"
                  onClick={() => setHideAmounts((v) => !v)}
                  aria-label={privacyLabel}
                  title={privacyLabel}
                  aria-pressed={hideAmounts}
                >
                  {hideAmounts ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                </button>
                <ThemeToggle />
                <Link
                  to="/transactions?nuevo=gasto"
                  className="lb-btn lb-btn--sm lb-btn--cobalt"
                  onClick={() => handleNavigate('/transactions', 'topbar')}
                >
                  <span className="lb-btn__label">
                    <Plus size={16} aria-hidden="true" /> Nuevo egreso
                  </span>
                </Link>
              </div>
            </header>

            <main id="contenido" ref={mainRef} tabIndex={-1} className="lb-main">
              {canGoBack && (
                <div className="app-back-row">
                  <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className="lb-btn lb-btn--sm"
                  >
                    <span className="lb-btn__label">
                      <ChevronLeft size={16} aria-hidden="true" /> Volver
                    </span>
                  </button>
                </div>
              )}
              <Outlet />
            </main>
          </div>
        </div>
      ) : (
        <div className="lb-only-mobile">
          <div className={`lb-app ${hideAmounts ? 'lb-hidden-amounts' : ''}`.trim()}>
            <div className="lb-prism" aria-hidden="true" />

            <header className="lb-top">
              <Link to="/" className="app-mobile-brand" aria-label="Payrole — ir al dashboard">
                <BrandMark />
                <span>Payrole</span>
              </Link>
              <div className="lb-cluster lb-glass">
                <NotificationsButton variant="cluster" />
                <button
                  type="button"
                  onClick={() => setHideAmounts((v) => !v)}
                  aria-label={privacyLabel}
                  title={privacyLabel}
                  aria-pressed={hideAmounts}
                >
                  {hideAmounts ? <EyeOff size={21} aria-hidden="true" /> : <Eye size={21} aria-hidden="true" />}
                </button>
                <ThemeToggle variant="cluster" />
              </div>
            </header>

            <main id="contenido" ref={mainRef} tabIndex={-1} className="app-mobile-main">
              {canGoBack && (
                <div className="app-mobile-back">
                  <button type="button" onClick={() => navigate(-1)} className="lb-btn lb-btn--sm">
                    <span className="lb-btn__label">
                      <ChevronLeft size={16} aria-hidden="true" /> Volver
                    </span>
                  </button>
                </div>
              )}
              <Outlet />
            </main>
          </div>

          <div className="lb-edge-fade" aria-hidden="true" />

          <nav
            key={`tabs-${navVersion}`}
            className="lb-tabbar lb-glass"
            aria-label="Navegación principal"
            data-lb-refract="26"
            data-lb-blur="12"
          >
            {mobileTabs.map((tab) => {
              const Icon = tab.icon;
              const active = isActive(location.pathname, tab.path);
              return (
                <button
                  key={tab.path}
                  type="button"
                  className="lb-tab"
                  data-path={tab.path}
                  data-value={tab.label}
                  aria-label={tab.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    handleNavigate(tab.path, 'tab');
                    prefetchPage(tab.path);
                    navigate(tab.path);
                  }}
                  onPointerEnter={() => prefetchPage(tab.path)}
                >
                  <Icon size={22} aria-hidden="true" />
                  <span className="lb-tab__full" aria-hidden="true">{tab.label}</span>
                  <span className="lb-tab__short" aria-hidden="true">{tab.shortLabel || tab.label}</span>
                  <span className="lb-tab__tiny" aria-hidden="true">{tab.tinyLabel || tab.shortLabel || tab.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              className="lb-tab"
              data-lb-open="more"
              data-value="Más"
              aria-current={moreActive ? 'page' : undefined}
              aria-haspopup="dialog"
              aria-label="Más secciones"
            >
              <Menu size={22} aria-hidden="true" />
              <span>Más</span>
            </button>
          </nav>

          <dialog
            ref={moreDialogRef}
            id="more"
            className="lb-dialog lb-glass lb-drawer app-more-sheet"
            aria-labelledby="more-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeMore();
              }
            }}
            onCancel={(event) => {
              event.preventDefault();
              closeMore();
            }}
            onClick={(event) => {
              if (event.target === event.currentTarget) closeMore();
            }}
          >
            <div className="app-more-sheet__head">
              <h2 id="more-title">Más</h2>
              <button type="button" className="icon-btn" onClick={closeMore} aria-label="Cerrar menú">
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <nav className="app-sheet-menu" aria-label="Más secciones">
              {moreItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`lb-btn ${item.path === '/splits' ? 'app-sheet-wide' : ''}`.trim()}
                    onPointerEnter={() => prefetchPage(item.path)}
                  >
                    <span className="lb-btn__label">
                      <Icon size={17} aria-hidden="true" /> {item.label}
                    </span>
                  </Link>
                );
              })}
            </nav>

            <div className="app-more-sheet__tools">
              <ThemeToggle variant="sidebar" />
            </div>

            <div className="app-sheet-user">
              <span className="lb-avatar" aria-hidden="true">{initial}</span>
              <span className="lb-user-meta">
                <b title={email}>{email}</b>
                <small>Cuenta Clerk</small>
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="icon-btn"
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
}
