import { Navigate, Outlet } from 'react-router-dom';
import { useUser } from '@clerk/react';
import BrandLoader from './BrandLoader';

export default function PrivateRoute() {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return (
      <div className="app-route-loader" role="status" aria-live="polite">
        <BrandLoader size="lg" />
        <span className="sr-only">Comprobando sesión…</span>
      </div>
    );
  }

  return isSignedIn ? <Outlet /> : <Navigate to="/login" replace />;
}
