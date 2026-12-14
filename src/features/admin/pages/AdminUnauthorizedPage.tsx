import { ShieldAlert, ArrowLeft, LogOut, Store } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/app/providers';
import {
  ADMIN_ROUTE_PATHS,
  STAFF_ROLE_LABELS,
  getPermittedRoutes,
  isStaffRole,
  type AdminRouteKey,
} from '@/features/admin/lib/rbac';

export interface AdminUnauthorizedPageProps {
  requiredRoute?: AdminRouteKey;
  currentRole?: string;
  reason?: string;
}

const ROUTE_TITLES: Record<AdminRouteKey, string> = {
  dashboard: 'Command Dashboard',
  orders: 'Orders & Proofs',
  leads: 'WhatsApp Leads & Live Carts',
  catalog: 'Catalog & Availability',
  'auto-list': 'AI Auto-Lister',
  merchandising: 'Merchandising & Discovery',
  customers: 'Customers & Reviews',
  marketing: 'Coupons & Marketing',
  support: 'Support Inbox',
  automations: 'AI Automations',
  settings: 'Settings & Play',
};

export function AdminUnauthorizedPage({
  requiredRoute,
  currentRole,
  reason,
}: AdminUnauthorizedPageProps) {
  const { role: authRole, signOut } = useAuth();
  const effectiveRole = currentRole ?? authRole;
  const permittedRoutes = getPermittedRoutes(effectiveRole);
  const firstPermitted = permittedRoutes[0];
  const fallbackAdminPath = firstPermitted
    ? ADMIN_ROUTE_PATHS[firstPermitted]
    : '/';

  const roleLabel = isStaffRole(effectiveRole)
    ? STAFF_ROLE_LABELS[effectiveRole]
    : 'Customer';

  return (
    <main className="min-h-[100dvh] bg-[#F8FAFC] text-[#0F172A] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-md border border-[#E2E8F0] bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-700">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600 tabular-nums">
                403 · RBAC Restricted
              </span>
              <span className="inline-flex items-center rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                Role: {roleLabel}
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">
              Access Restricted
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              {reason ??
                (requiredRoute
                  ? `Your current role (${roleLabel}) does not have permission to open the ${ROUTE_TITLES[requiredRoute]} workspace.`
                  : 'You do not have permission to view this administrative workspace.')}
            </p>
          </div>
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
          Administrative actions and views are enforced at both route-guard and
          PostgreSQL RLS layers. Contact a Super Admin if your workshop duties
          require elevated access.
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {firstPermitted && (
            <Link
              to={fallbackAdminPath}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#0F172A] px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Go to {ROUTE_TITLES[firstPermitted]}</span>
            </Link>
          )}
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2"
          >
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>Storefront</span>
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </main>
  );
}
