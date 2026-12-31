import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Fragment, lazy, Suspense } from 'react';
import { SignIn, SignUp, useUser } from '@clerk/react';
import PrivateRoute from './components/PrivateRoute';
import Layout from './components/Layout';
import ThemeToggle from './components/ThemeToggle';
import BrandMark from './components/BrandMark';
import BrandLoader from './components/BrandLoader';
import { pageLoaders } from './routes';
import { Wallet, ArrowUpRight, Bell } from 'lucide-react';

const Dashboard = lazy(pageLoaders['/']);
const Transactions = lazy(pageLoaders['/transactions']);
const Services = lazy(pageLoaders['/services']);
const Exchanges = lazy(pageLoaders['/exchanges']);
const Payments = lazy(pageLoaders['/payments']);
const Reminders = lazy(pageLoaders['/reminders']);
const Accounts = lazy(pageLoaders['/accounts']);
const Calendar = lazy(pageLoaders['/calendar']);
const Splits = lazy(pageLoaders['/splits']);
const Savings = lazy(pageLoaders['/savings']);
const Recurring = lazy(pageLoaders['/recurring']);

function Suspender() {
  return (
    <div className="app-route-loader" role="status" aria-live="polite">
      <BrandLoader size="lg" />
      <span className="sr-only">Cargando página…</span>
    </div>
  );
}

const MARQUEE_ITEMS = ['Ingresos', 'Egresos', 'Servicios', 'Cambios', 'Pagos', 'Compartidos', 'Recordatorios', 'Calendario', 'BCV + P2P'];

function AuthGate({ children }) {
  const features = [
    { icon: ArrowUpRight, label: 'Gráficas de flujo', tone: 'tile--mint' },
    { icon: Wallet, label: 'Servicios y pagos', tone: 'tile--primary' },
    { icon: Bell, label: 'Recordatorios por email', tone: 'tile--pink' },
  ];

  return (
    <div className="auth">
      <div className="auth__prism" aria-hidden="true" />
      <div className="auth__theme">
        <ThemeToggle />
      </div>

      <div className="auth__grid">
        <section className="auth__hero" aria-label="Presentación de Payrole">
          <div className="auth-brand">
            <BrandMark />
            <span>Payrole</span>
          </div>

          <div className="auth__copy">
            <span className="auth__kicker">★ Tu centro financiero personal</span>
            <h1>
              Tu dinero,<br />
              en <span className="auth__pill">una sola</span><br />
              <span className="auth__underline">consola</span>.
            </h1>
            <p className="auth__lead">
              <b>Ingresos, egresos, servicios, cripto a bolívares, pagos y gastos compartidos.</b>{' '}
              Centralizado, con gráficas y recordatorios para no perderte de nada.
            </p>
            <div className="auth__pills">
              <span className="lb-tag lb-tag--cobalt">Tasas BCV + P2P diarias</span>
              <span className="lb-tag lb-tag--lemon">Calendario de pagos</span>
              <span className="lb-tag lb-tag--mint">Gastos compartidos</span>
            </div>
          </div>

          <div className="auth__preview lb-panel" aria-hidden="true">
            <p className="lb-label">Balance total</p>
            <span className="auth__preview-amount">$ 1.284,50</span>
            <div className="lb-row">
              <span>Nómina <small className="lb-label">Ingreso · hoy</small></span>
              <b className="lb-pos">+ 120,00</b>
            </div>
            <div className="lb-row">
              <span>Netflix <small className="lb-label">Servicio · mensual</small></span>
              <b className="lb-neg">− 9,99</b>
            </div>
          </div>
        </section>

        <section className="auth__panel" aria-label="Acceso a tu cuenta">
          <div className="auth__mobile-brand">
            <div className="auth-brand">
              <BrandMark />
              <span>Payrole</span>
            </div>
          </div>
          <div className="auth__form">{children}</div>
          <ul className="auth__features">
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

      <div className="lb-marquee" aria-hidden="true">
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
              <Route path="/splits" element={<Splits />} />
              <Route path="/splits/:groupId" element={<Splits />} />
              <Route path="/savings" element={<Savings />} />
              <Route path="/recurring" element={<Recurring />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App;
