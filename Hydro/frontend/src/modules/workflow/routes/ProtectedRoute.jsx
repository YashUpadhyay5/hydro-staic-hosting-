import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { useAuth } from '../hooks/useAuth.js';

export function ProtectedRoute({ children }) {
  const { isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const hasHydroSession = Boolean(localStorage.getItem('adminToken'));

  if (isInitializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <LoadingSpinner label="Connecting to Workflow workspace..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    if (hasHydroSession) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm max-w-md">
            <h2 className="text-base font-bold text-slate-900">Workflow Session Unavailable</h2>
            <p className="mt-1 text-sm text-slate-500">
              Could not initialize your Workflow workspace from your active Hydro session.
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => navigate('/', { replace: true })}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back to Hydro Hub
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
}
