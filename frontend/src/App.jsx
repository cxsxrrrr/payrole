import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { SignIn, SignUp, useUser } from '@clerk/react';
import PrivateRoute from './components/PrivateRoute';
import Layout from './components/Layout';
import { RefreshCw, Wallet, ArrowUpRight, Bell } from 'lucide-react';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Services = lazy(() => import('./pages/Services'));
const Exchanges = lazy(() => import('./pages/Exchanges'));
const Payments = lazy(() => import('./pages/Payments'));
const Reminders = lazy(() => import('./pages/Reminders'));
const Accounts = lazy(() => import('./pages/Accounts'));
const Calendar = lazy(() => import('./pages/Calendar'));

function Suspender() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <RefreshCw className="animate-spin text-violet-400" size={26} />
    </div>
  );
}

function AuthGate({ children }) {
  return (
    <div className="min-h-screen grid lg:grid-cols-[1fr_560px] xl:grid-cols-[minmax(0,1fr)_620px] relative overflow-x-hidden">
      <div className="absolute -top-40 -left-40 h-[560px] w-[560px] rounded-full bg-violet-600/20 blur-[140px] pointer-events-none" />
      <div className="absolute bottom-0 right-0 h-[420px] w-[420px] rounded-full bg-sky-500/10 blur-[140px] pointer-events-none" />

      <div className="relative hidden lg:flex flex-col justify-between p-14 px-16 xl:px-20">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 grid place-items-center rounded-2xl bg-violet-600/20 border border-violet-400/30">
            <Wallet size={22} className="text-violet-300" />
          </div>
          <span className="font-display font-bold text-xl tracking-tight">Payrole</span>
        </div>
        <div className="max-w-md">
          <h1 className="font-display text-5xl xl:text-6xl font-semibold leading-[1.05] tracking-tight text-ink">
            Tu dinero,
            <br />
            <span className="text-violet-400">en una sola</span>
            <br />
            consola.
          </h1>
          <p className="mt-6 text-ink/60 leading-relaxed text-base xl:text-lg max-w-sm">
            Ingresos, gastos, servicios, cripto a bolívares y pagos con tarjeta o PayPal.
            Centralizado, con gráficas y recordatorios para no perderte de nada.
          </p>
          <div className="mt-10 flex items-center gap-3 text-sm text-mote">
            <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-emerald-400 inline-block" /> Tasas BCV + P2P diarias</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-violet-400 inline-block" /> Calendario de pagos</span>
          </div>
        </div>
        <p className="text-xs text-faint">Crypto · Bolívares · USD · Tarjeta · PayPal</p>
      </div>

      <div className="relative flex min-h-screen lg:min-h-0 items-center justify-center p-6 sm:p-8 lg:p-12 xl:p-16">
        <div className="w-full max-w-[440px] animate-fade-up">
          <div className="text-center mb-6 lg:hidden">
            <span className="inline-block h-10 w-10 grid place-items-center rounded-xl bg-violet-600/20 border border-violet-400/30 font-display font-bold text-violet-300 text-lg">P</span>
          </div>
          {children}
          <div className="mt-8 pt-6 border-t border-line grid grid-cols-3 gap-4">
            {[
              { icon: ArrowUpRight, label: 'Gráficas de flujo' },
              { icon: Wallet, label: 'Servicios y pagos' },
              { icon: Bell, label: 'Recordatorios por email' },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.label} className="flex flex-col items-center gap-2 text-center">
                  <span className="h-9 w-9 grid place-items-center rounded-xl border border-line bg-white/5 text-mote">
                    <Icon size={16} />
                  </span>
                  <span className="text-[11px] leading-tight text-faint">{f.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function LoginRoute() {
  const { isSignedIn, isLoaded } = useUser();
  if (isLoaded && isSignedIn) return <Navigate to="/" replace />;
  return (
    <AuthGate>
      <SignIn routing="hash" signUpUrl="/register" afterSignInUrl="/" />
    </AuthGate>
  );
}

function RegisterRoute() {
  const { isSignedIn, isLoaded } = useUser();
  if (isLoaded && isSignedIn) return <Navigate to="/" replace />;
  return (
    <AuthGate>
      <SignUp routing="hash" signInUrl="/login" afterSignUpUrl="/" />
    </AuthGate>
  );
}

function App() {
  return (
    <Router>
      <Suspense fallback={<Suspender />}>
        <Routes>
          <Route path="/login" element={<LoginRoute />} />
          <Route path="/register" element={<RegisterRoute />} />
          <Route element={<PrivateRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/transactions" element={<Transactions />} />
              <Route path="/services" element={<Services />} />
              <Route path="/exchanges" element={<Exchanges />} />
              <Route path="/payments" element={<Payments />} />
              <Route path="/reminders" element={<Reminders />} />
              <Route path="/accounts" element={<Accounts />} />
              <Route path="/calendar" element={<Calendar />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App
