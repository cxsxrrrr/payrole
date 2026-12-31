import { Navigate, Outlet } from 'react-router-dom';
import { useUser } from '@clerk/react';

export default function PrivateRoute() {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return (
      <div className="route-loader" role="status" aria-live="polite">
        <span className="spinner spinner--lg" aria-hidden="true" />
        <span className="sr-only">Comprobando sesión…</span>
      </div>
    );
  }

  return isSignedIn ? <Outlet /> : <Navigate to="/login" replace />;
}
