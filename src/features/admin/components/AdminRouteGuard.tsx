import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Loader2, ShieldCheck, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/app/providers';
import { Skeleton } from '@/design-system';
import {
  canAccessRoute,
  isStaffRole,
  type AdminRouteKey,
} from '@/features/admin/lib/rbac';
import { AdminUnauthorizedPage } from '@/features/admin/pages/AdminUnauthorizedPage';
import { signInStaffWithPassword } from '@/services/admin/adminAuthService';

export interface AdminRouteGuardProps {
  requiredRoute?: AdminRouteKey;
  children: ReactNode;
}

function AdminStaffSignInGate() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);

    const result = await signInStaffWithPassword(email, password);
    setSubmitting(false);

    if (result.error) {
      setErrorMsg(result.error);
    }
  };

  return (
    <main className="min-h-[100dvh] bg-[#F8FAFC] text-[#0F172A] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-md border border-[#E2E8F0] bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#0F172A] text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Giftology 2.0 · Operations
              </p>
              <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                Admin Control Center
              </h1>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            Sign in with your authorized staff credentials. Access is governed
            by role-based PostgreSQL policies.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="admin-staff-email"
              className="block text-xs font-medium uppercase tracking-wider text-slate-700"
            >
              Staff Email
            </label>
            <input
              id="admin-staff-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ops@giftology.in"
              className="min-h-[44px] w-full rounded-md border border-[#E2E8F0] bg-white px-3.5 py-2 text-[16px] text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-staff-password"
              className="block text-xs font-medium uppercase tracking-wider text-slate-700"
            >
              Password
            </label>
            <input
              id="admin-staff-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="min-h-[44px] w-full rounded-md border border-[#E2E8F0] bg-white px-3.5 py-2 text-[16px] text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-[#0F172A] px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{submitting ? 'Verifying Staff Session...' : 'Sign In to Admin'}</span>
          </button>
        </form>

        <div className="border-t border-[#E2E8F0] pt-4 flex items-center justify-between text-xs text-slate-500">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-slate-600 hover:text-[#0F172A]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Return to Storefront</span>
          </Link>
          <span>Isolated Ops Shell</span>
        </div>
      </div>
    </main>
  );
}

function AdminAuthLoadingShell() {
  return (
    <div className="min-h-[100dvh] bg-[#F8FAFC] p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
          <Skeleton className="h-7 w-48 bg-slate-200" />
          <Skeleton className="h-9 w-36 bg-slate-200" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 w-full bg-slate-200" />
          <Skeleton className="h-24 w-full bg-slate-200" />
          <Skeleton className="h-24 w-full bg-slate-200" />
          <Skeleton className="h-24 w-full bg-slate-200" />
        </div>
        <Skeleton className="h-72 w-full bg-slate-200" />
      </div>
    </div>
  );
}

/**
 * Enforces staff authentication and route-level RBAC before rendering any admin module.
 */
export function AdminRouteGuard({
  requiredRoute,
  children,
}: AdminRouteGuardProps) {
  const { session, user, role, isLoading } = useAuth();

  if (isLoading) {
    return <AdminAuthLoadingShell />;
  }

  if (!session || !user) {
    return <AdminStaffSignInGate />;
  }

  if (!isStaffRole(role)) {
    return (
      <AdminUnauthorizedPage
        currentRole={role}
        reason="Customer accounts cannot access the Giftology Operations Control Center."
      />
    );
  }

  if (requiredRoute && !canAccessRoute(role, requiredRoute)) {
    return (
      <AdminUnauthorizedPage
        requiredRoute={requiredRoute}
        currentRole={role}
      />
    );
  }

  return <>{children}</>;
}
