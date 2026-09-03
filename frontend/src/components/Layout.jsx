import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useClerk, useUser } from '@clerk/react';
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

export default function Layout() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const location = useLocation();
  const navigate = useNavigate();
  const canGoBack = location.pathname !== '/';
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const email = user?.primaryEmailAddress?.emailAddress || user?.emailAddresses?.[0]?.emailAddress || 'Usuario';
  const initial = (user?.firstName || user?.username || email[0] || 'P').toUpperCase();

  return (
    <div className="min-h-screen flex">
      <aside className="hidden md:flex w-[260px] shrink-0 flex-col border-r border-line bg-ground-2/80 backdrop-blur-xl sticky top-0 h-screen">
        <div className="flex items-center gap-3 px-6 pt-7 pb-6">
          <div className="h-10 w-10 grid place-items-center rounded-xl bg-violet-600/20 border border-violet-400/30">
            <span className="font-display font-bold text-violet-300 text-lg">P</span>
          </div>
          <div>
            <span className="font-display font-bold text-lg tracking-tight block leading-none">Payrole</span>
            <span className="text-[10px] text-faint uppercase tracking-widest">Finanzas centrales</span>
          </div>
        </div>

        <nav className="flex-1 px-4 space-y-6 overflow-y-auto pb-4">
          {nav.map((group) => (
            <div key={group.section}>
              <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">{group.section}</p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.path;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      aria-current={active ? 'page' : undefined}
                      className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                        active
                          ? 'bg-violet-600/15 text-violet-200 border border-violet-500/25'
                          : 'text-mote hover:text-ink hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <Icon size={18} className={active ? 'text-violet-300' : 'text-faint group-hover:text-mote'} />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="mx-4 mb-4 p-3 rounded-xl border border-line bg-white/5">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 grid place-items-center rounded-full bg-emerald-500/15 text-emerald-300 font-display font-bold text-sm">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink truncate">{email}</p>
              <p className="text-[11px] text-faint truncate">Cuenta Clerk</p>
            </div>
            <button
              onClick={() => signOut()}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-rose-400 hover:bg-rose-500/10 transition"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden sticky top-0 z-40 flex items-center justify-between px-4 py-3 border-b border-line bg-ground/90 backdrop-blur-xl">
          <div className="flex items-center gap-1 min-w-0">
            {canGoBack && (
              <button
                onClick={() => navigate(-1)}
                aria-label="Volver a la página anterior"
                title="Volver"
                className="h-9 w-9 shrink-0 grid place-items-center rounded-lg text-mote hover:text-ink hover:bg-white/10 transition"
              >
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
            )}
            <Link to="/" className="flex items-center gap-2 min-w-0">
              <span className="h-8 w-8 grid place-items-center rounded-lg bg-violet-600/20 border border-violet-400/30 font-display font-bold text-violet-300">P</span>
              <span className="font-display font-bold tracking-tight truncate">Payrole</span>
            </Link>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir menú de navegación"
              aria-expanded={menuOpen}
              className="h-9 w-9 grid place-items-center rounded-lg text-mote hover:text-ink hover:bg-white/10 transition"
            >
              <Menu size={20} />
            </button>
            <button onClick={() => signOut()} aria-label="Cerrar sesión" className="h-9 w-9 grid place-items-center rounded-lg text-faint">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 lg:px-12 py-8 lg:py-10 max-w-[1400px] w-full mx-auto">
          {canGoBack && (
            <div className="mb-5 -mt-2">
              <button
                onClick={() => navigate(-1)}
                aria-label="Volver a la página anterior"
                title="Volver"
                className="inline-flex items-center gap-1.5 h-9 pl-2 pr-3.5 rounded-lg text-sm font-medium text-mote hover:text-ink hover:bg-white/10 transition border border-transparent hover:border-line"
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
        <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menú de navegación">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
          <div className="absolute right-0 top-0 h-full w-[min(320px,85vw)] bg-ground-2 border-l border-line p-5 overflow-y-auto animate-fade-up">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2.5">
                <span className="h-9 w-9 grid place-items-center rounded-xl bg-violet-600/20 border border-violet-400/30 font-display font-bold text-violet-300">P</span>
                <div>
                  <span className="font-display font-bold tracking-tight block leading-none">Payrole</span>
                  <span className="text-[10px] text-faint uppercase tracking-widest">Finanzas centrales</span>
                </div>
              </div>
              <button
                onClick={() => setMenuOpen(false)}
                aria-label="Cerrar menú"
                className="h-9 w-9 grid place-items-center rounded-lg text-mote hover:text-ink hover:bg-white/10 transition"
              >
                <X size={19} />
              </button>
            </div>

            <nav className="space-y-6">
              {nav.map((group) => (
                <div key={group.section}>
                  <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">{group.section}</p>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname === item.path;
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-all ${
                            active
                              ? 'bg-violet-600/15 text-violet-200 border border-violet-500/25'
                              : 'text-mote hover:text-ink hover:bg-white/5 border border-transparent'
                          }`}
                        >
                          <Icon size={19} className={active ? 'text-violet-300' : 'text-faint'} />
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            <div className="mt-8 p-3 rounded-xl border border-line bg-white/5">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 grid place-items-center rounded-full bg-emerald-500/15 text-emerald-300 font-display font-bold text-sm">
                  {initial}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink truncate">{email}</p>
                  <p className="text-[11px] text-faint truncate">Cuenta Clerk</p>
                </div>
                <button
                  onClick={() => signOut()}
                  aria-label="Cerrar sesión"
                  className="h-8 w-8 grid place-items-center rounded-lg text-faint hover:text-rose-400 hover:bg-rose-500/10 transition"
                >
                  <LogOut size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
