import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Fragment, lazy, Suspense } from 'react';
import { SignIn, SignUp, useUser } from '@clerk/react';
import PrivateRoute from './components/PrivateRoute';
import Layout from './components/Layout';
import ThemeToggle from './components/ThemeToggle';
import { pageLoaders } from './routes';
import { Wallet, ArrowUpRight, ArrowDownRight, Bell } from 'lucide-react';

const Dashboard = lazy(pageLoaders['/']);
const Transactions = lazy(pageLoaders['/transactions']);
const Services = lazy(pageLoaders['/services']);
const Exchanges = lazy(pageLoaders['/exchanges']);
const Payments = lazy(pageLoaders['/payments']);
const Reminders = lazy(pageLoaders['/reminders']);
const Accounts = lazy(pageLoaders['/accounts']);
const Calendar = lazy(pageLoaders['/calendar']);

function Suspender() {
  return (
    <div className="route-loader" role="status" aria-live="polite">
      <span className="spinner spinner--lg" aria-hidden="true" />
      <span className="sr-only">Cargando página…</span>
    </div>
  );
}

const MARQUEE_ITEMS = ['Ingresos', 'Gastos', 'Servicios', 'Cambios', 'Pagos', 'Recordatorios', 'Calendario', 'BCV + P2P'];

function AuthGate({ children }) {
  const features = [
    { icon: ArrowUpRight, label: 'Gráficas de flujo', tone: 'tile--mint' },
    { icon: Wallet, label: 'Servicios y pagos', tone: 'tile--primary' },
    { icon: Bell, label: 'Recordatorios por email', tone: 'tile--pink' },
  ];

  return (
    <div className="auth">
      <ThemeToggle className="auth__theme-toggle" />
      <div className="auth__grid">
        <section className="auth__hero" aria-label="Presentación de Payrole">
          <div className="auth__brand">
            <span className="brand-mark" aria-hidden="true">P</span>
            <span className="brand-text">
              <span className="brand-name">Payrole</span>
              <span className="brand-sub">Finanzas centrales</span>
            </span>
          </div>

          <div className="auth__copy">
            <span className="nb-pill nb-pill--yellow auth__kicker">★ Tu centro financiero personal</span>
            <h1>
              Tu dinero,<br />
              en <span className="nb-mark">una sola</span><br />
              <span className="nb-underline">consola</span>.
            </h1>
            <p className="auth__lead">
              <b>Ingresos, gastos, servicios, cripto a bolívares y pagos con tarjeta o PayPal.</b>{' '}
              Centralizado, con gráficas y recordatorios para no perderte de nada.
            </p>
            <div className="auth__pills">
              <span className="nb-pill nb-pill--mint">Tasas BCV + P2P diarias</span>
              <span className="nb-pill nb-pill--purple">Calendario de pagos</span>
              <span className="nb-pill nb-pill--pink">Recordatorios por email</span>
            </div>
          </div>

          <div className="auth-mock" aria-hidden="true">
            <span className="nb-star nb-star--purple auth-mock__star" style={{ '--s': '4.9rem' }}>
              <span>24/7</span>
            </span>
            <div className="auth-mock__balance">
              <span className="auth-mock__label">Balance total</span>
              <strong>$ 1.284,50</strong>
            </div>
            <div className="auth-mock__row">
              <span className="tile tile--mint"><ArrowUpRight size={17} /></span>
              <span><b>Nómina</b><small>Ingreso · hoy</small></span>
              <span className="numeric">+ 120,00</span>
            </div>
            <div className="auth-mock__row">
              <span className="tile tile--hot"><ArrowDownRight size={17} /></span>
              <span><b>Netflix</b><small>Servicio · mensual</small></span>
              <span className="numeric">− 9,99</span>
            </div>
          </div>
        </section>

        <section className="auth__panel" aria-label="Acceso a tu cuenta">
          <div className="auth__mobile-brand">
            <span className="brand-mark" aria-hidden="true">P</span>
            <span className="brand-text">
              <span className="brand-name">Payrole</span>
              <span className="brand-sub">Finanzas centrales</span>
            </span>
          </div>
          <div className="auth__form">{children}</div>
          <ul className="auth__features" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <li key={f.label} className="auth-feature">
                  <span className={`tile ${f.tone}`} aria-hidden="true"><Icon size={17} /></span>
                  <span>{f.label}</span>
                </li>
              );
            })}
          </ul>
          <p className="auth__foot">Crypto · Bolívares · USD · Tarjeta · PayPal</p>
        </section>
      </div>

      <div className="nb-marquee" aria-hidden="true">
        <div>
          {[0, 1].map((copy) => (
            <Fragment key={copy}>
              {MARQUEE_ITEMS.map((item) => (
                <Fragment key={item}>
                  <span>{item}</span>★
                </Fragment>
              ))}
            </Fragment>
          ))}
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

export default App;
