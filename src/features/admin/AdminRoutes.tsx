import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Skeleton } from '@/design-system';
import { AdminLayout } from '@/features/admin/components/AdminLayout';
import { AdminRouteGuard } from '@/features/admin/components/AdminRouteGuard';
import { AdminDashboardPage } from '@/features/admin/pages/AdminDashboardPage';

const AdminOrdersPage = lazy(() =>
  import('@/features/admin/pages/AdminOrdersPage').then((m) => ({
    default: m.AdminOrdersPage,
  })),
);
const AdminLeadsPage = lazy(() =>
  import('@/features/admin/leads/pages/AdminLeadsPage').then((m) => ({
    default: m.AdminLeadsPage,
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
const AdminSupportInboxPage = lazy(() =>
  import('@/features/admin/support/pages/AdminSupportInboxPage').then((m) => ({
    default: m.AdminSupportInboxPage,
  })),
);
const AdminAutomationsPage = lazy(() =>
  import('@/features/admin/automations/pages/AdminAutomationsPage').then((m) => ({
    default: m.AdminAutomationsPage,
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
            path="leads"
            element={
              <AdminRouteGuard requiredRoute="leads">
                <AdminLeadsPage />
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
                <AdminSupportInboxPage />
              </AdminRouteGuard>
            }
          />
          <Route
            path="automations"
            element={
              <AdminRouteGuard requiredRoute="automations">
                <AdminAutomationsPage />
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
