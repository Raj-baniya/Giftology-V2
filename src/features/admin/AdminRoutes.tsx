import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { Skeleton } from '@/design-system';
import { AdminLayout } from '@/features/admin/components/AdminLayout';
import { AdminRouteGuard } from '@/features/admin/components/AdminRouteGuard';
import { AdminDashboardPage } from '@/features/admin/pages/AdminDashboardPage';

const AdminOrdersPage = lazy(() =>
  import('@/features/admin/pages/AdminOrdersPage').then((m) => ({
    default: m.AdminOrdersPage,
  })),
);
const AdminCatalogPage = lazy(() =>
  import('@/features/admin/pages/AdminCatalogPage').then((m) => ({
    default: m.AdminCatalogPage,
  })),
);
const AdminAutoListPage = lazy(() =>
  import('@/features/admin/auto-list/pages/AdminAutoListPage').then((m) => ({
    default: m.AdminAutoListPage,
  })),
);
const AdminAutoListWorkbenchPage = lazy(() =>
  import('@/features/admin/auto-list/pages/AdminAutoListWorkbenchPage').then((m) => ({
    default: m.AdminAutoListWorkbenchPage,
  })),
);
const AdminMerchandisingPage = lazy(() =>
  import('@/features/admin/pages/AdminMerchandisingPage').then((m) => ({
    default: m.AdminMerchandisingPage,
  })),
);
const AdminCustomersPage = lazy(() =>
  import('@/features/admin/pages/AdminCustomersPage').then((m) => ({
    default: m.AdminCustomersPage,
  })),
);
const AdminMarketingPage = lazy(() =>
  import('@/features/admin/pages/AdminMarketingPage').then((m) => ({
    default: m.AdminMarketingPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import('@/features/admin/pages/AdminSettingsPage').then((m) => ({
    default: m.AdminSettingsPage,
  })),
);

function AdminPageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-64 bg-slate-200" />
      <Skeleton className="h-48 w-full bg-slate-200" />
    </div>
  );
}

function UpcomingPhaseCard({
  phase,
  title,
  description,
}: {
  phase: string;
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-md border border-[#E2E8F0] bg-white p-6 sm:p-8 space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
        {phase}
      </p>
      <h1 className="text-xl font-semibold text-[#0F172A]">{title}</h1>
      <p className="max-w-2xl text-sm text-slate-600 leading-relaxed">
        {description}
      </p>
      <div className="pt-2">
        <Link
          to="/admin"
          className="inline-flex min-h-[40px] items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-4 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
        >
          Back to Command Dashboard
        </Link>
      </div>
    </div>
  );
}

export function AdminRoutes() {
  return (
    <AdminLayout>
      <Suspense fallback={<AdminPageFallback />}>
        <Routes>
          <Route
            index
            element={
              <AdminRouteGuard requiredRoute="dashboard">
                <AdminDashboardPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="orders"
            element={
              <AdminRouteGuard requiredRoute="orders">
                <AdminOrdersPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="catalog"
            element={
              <AdminRouteGuard requiredRoute="catalog">
                <AdminCatalogPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="catalog/auto-list"
            element={
              <AdminRouteGuard requiredRoute="auto-list">
                <AdminAutoListPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="catalog/auto-list/:jobId"
            element={
              <AdminRouteGuard requiredRoute="auto-list">
                <AdminAutoListWorkbenchPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="merchandising"
            element={
              <AdminRouteGuard requiredRoute="merchandising">
                <AdminMerchandisingPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="customers"
            element={
              <AdminRouteGuard requiredRoute="customers">
                <AdminCustomersPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="marketing"
            element={
              <AdminRouteGuard requiredRoute="marketing">
                <AdminMarketingPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="support"
            element={
              <AdminRouteGuard requiredRoute="support">
                <UpcomingPhaseCard
                  phase="Phase 5E · AI Customer Support Concierge"
                  title="Unified Support Inbox & Owner Escalation Relay"
                  description="Tier-1 AI Concierge triage, Customer 360 sidebar, and Telegram Owner Relay composer arrive in Phase 5E."
                />
              </AdminRouteGuard>
            }
          />
          <Route
            path="automations"
            element={
              <AdminRouteGuard requiredRoute="automations">
                <UpcomingPhaseCard
                  phase="Phase 5C · Admin AI Agent Bar"
                  title="Dynamic Automations & Rollback Snapshots"
                  description="Conversational automation compiler, dry-run diff previews, scheduled runs, and 1-click snapshot rollback arrive in Phase 5C."
                />
              </AdminRouteGuard>
            }
          />
          <Route
            path="settings"
            element={
              <AdminRouteGuard requiredRoute="settings">
                <AdminSettingsPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="*"
            element={
              <AdminRouteGuard requiredRoute="dashboard">
                <AdminDashboardPage />
              </AdminRouteGuard>
            }
          />
        </Routes>
      </Suspense>
    </AdminLayout>
  );
}

export default AdminRoutes;
