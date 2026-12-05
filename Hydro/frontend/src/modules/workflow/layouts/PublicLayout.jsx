import { Building2 } from 'lucide-react';
import { Link } from 'react-router-dom';

export function PublicLayout({ children }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/login" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-semibold tracking-tight text-slate-900">WorkFlowOS</span>
              <p className="text-xs text-slate-500">Task Management &amp; File Review</p>
            </div>
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link to="/login" className="font-medium text-slate-700 hover:text-indigo-600">
              Sign In
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
    </div>
  );
}
