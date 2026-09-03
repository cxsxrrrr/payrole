import { Navigate, Outlet } from 'react-router-dom';
import { useUser } from '@clerk/react';

export default function PrivateRoute() {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin h-8 w-8 rounded-full border-2 border-line border-t-violet-400" role="status" aria-label="Cargando" />
      </div>
    );
  }

  return isSignedIn ? <Outlet /> : <Navigate to="/login" replace />;
}
