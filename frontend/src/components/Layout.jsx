import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useClerk, useUser } from '@clerk/react';
import {
  LayoutDashboard, ArrowRightLeft, Wallet, CreditCard, Bell, Repeat, Landmark, LogOut, ChevronLeft, CalendarDays,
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
          <div className="flex items-center gap-1">
            {canGoBack && (
              <button
                onClick={() => navigate(-1)}
                aria-label="Volver a la página anterior"
                title="Volver"
                className="h-9 w-9 grid place-items-center rounded-lg text-mote hover:text-ink hover:bg-white/10 transition"
              >
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
            )}
            <Link to="/" className="flex items-center gap-2">
              <span className="h-8 w-8 grid place-items-center rounded-lg bg-violet-600/20 border border-violet-400/30 font-display font-bold text-violet-300">P</span>
              <span className="font-display font-bold tracking-tight">Payrole</span>
            </Link>
          </div>
          <button onClick={() => signOut()} aria-label="Cerrar sesión" className="h-9 w-9 grid place-items-center rounded-lg text-faint">
            <LogOut size={18} />
          </button>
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
    </div>
  );
}
