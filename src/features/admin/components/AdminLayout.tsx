import {
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  MessageCircle,
  PackageCheck,
  Boxes,
  Sparkles,
  Tags,
  Users,
  TicketPercent,
  Headphones,
  Workflow,
  SlidersHorizontal,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  LogOut,
  ExternalLink,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import {
  ADMIN_ROUTE_PATHS,
  STAFF_ROLE_LABELS,
  canAccessRoute,
  isStaffRole,
  type AdminRouteKey,
} from '@/features/admin/lib/rbac';
import { AdminCommandPalette } from '@/features/admin/components/AdminCommandPalette';
import { AdminRouteGuard } from '@/features/admin/components/AdminRouteGuard';
import {
  AdminAgentBar,
  AdminAgentTriggerButton,
} from '@/features/admin/automations/components/AdminAgentBar';

export interface AdminLayoutProps {
  children?: ReactNode;
  requiredRoute?: AdminRouteKey;
  agentBarSlot?: ReactNode;
  onOpenAgentBar?: () => void;
}

interface AdminNavItem {
  key: AdminRouteKey;
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
}

const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    to: ADMIN_ROUTE_PATHS.dashboard,
    icon: LayoutDashboard,
    end: true,
  },
  {
    key: 'orders',
    label: 'Orders & Proofs',
    to: ADMIN_ROUTE_PATHS.orders,
    icon: PackageCheck,
  },
  {
    key: 'leads',
    label: 'Leads & Carts',
    to: ADMIN_ROUTE_PATHS.leads,
    icon: MessageCircle,
  },
  {
    key: 'catalog',
    label: 'Catalog',
    to: ADMIN_ROUTE_PATHS.catalog,
    icon: Boxes,
  },
  {
    key: 'auto-list',
    label: 'AI Auto-Lister',
    to: ADMIN_ROUTE_PATHS['auto-list'],
    icon: Sparkles,
  },
  {
    key: 'merchandising',
    label: 'Merchandising',
    to: ADMIN_ROUTE_PATHS.merchandising,
    icon: Tags,
  },
  {
    key: 'customers',
    label: 'Customers & Reviews',
    to: ADMIN_ROUTE_PATHS.customers,
    icon: Users,
  },
  {
    key: 'marketing',
    label: 'Coupons & Marketing',
    to: ADMIN_ROUTE_PATHS.marketing,
    icon: TicketPercent,
  },
  {
    key: 'support',
    label: 'Support Inbox',
    to: ADMIN_ROUTE_PATHS.support,
    icon: Headphones,
  },
  {
    key: 'automations',
    label: 'Automations',
    to: ADMIN_ROUTE_PATHS.automations,
    icon: Workflow,
  },
  {
    key: 'settings',
    label: 'Settings & Play',
    to: ADMIN_ROUTE_PATHS.settings,
    icon: SlidersHorizontal,
  },
];

function AdminShellContent({
  children,
  agentBarSlot,
  onOpenAgentBar,
}: Pick<AdminLayoutProps, 'children' | 'agentBarSlot' | 'onOpenAgentBar'>) {
  const { user, fullName, role, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isAgentBarOpen, setIsAgentBarOpen] = useState(false);
  const [resumeTelegramSessionId, setResumeTelegramSessionId] = useState<string | null>(null);

  const visibleNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => canAccessRoute(role, item.key)),
    [role]
  );

  const roleLabel = isStaffRole(role) ? STAFF_ROLE_LABELS[role] : 'Staff';
  const displayName = fullName?.trim() || user?.email || 'Workshop Operator';

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const isCmdOrCtrl = event.metaKey || event.ctrlKey;
      if (!isCmdOrCtrl) return;

      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      } else if (key === 'j') {
        event.preventDefault();
        if (onOpenAgentBar) {
          onOpenAgentBar();
        } else {
          setIsAgentBarOpen((prev) => !prev);
        }
      }
    };

    const handleOpenAgentEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{ telegramSessionId?: string }>;
      if (customEvent.detail?.telegramSessionId) {
        setResumeTelegramSessionId(customEvent.detail.telegramSessionId);
      }
      if (onOpenAgentBar) {
        onOpenAgentBar();
      } else {
        setIsAgentBarOpen(true);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('giftology:open-agent-bar', handleOpenAgentEvent);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('giftology:open-agent-bar', handleOpenAgentEvent);
    };
  }, [onOpenAgentBar]);

  const handleDefaultAgentTrigger = () => {
    if (onOpenAgentBar) {
      onOpenAgentBar();
      return;
    }
    setIsAgentBarOpen(true);
  };

  const handleAutomationChanged = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'automations'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'automation-runs'] });
    void queryClient.invalidateQueries({
      queryKey: ['admin', 'automation-pending-approvals'],
    });
  };

  return (
    <div className="min-h-[100dvh] bg-[#F8FAFC] text-[#0F172A] flex">
      {/* Desktop Sidebar Rail */}
      <aside
        aria-label="Admin primary navigation"
        className={[
          'hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[#E2E8F0] bg-white transition-[width] duration-200',
          isSidebarCollapsed ? 'w-16' : 'w-64',
        ].join(' ')}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#E2E8F0] px-3">
          {!isSidebarCollapsed && (
            <Link
              to="/admin"
              className="flex items-center gap-2 min-w-0 px-1"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#0F172A] text-xs font-bold text-white">
                G
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-[#0F172A]">
                  Giftology Ops
                </p>
                <p className="truncate text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  Control Center
                </p>
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            aria-label={
              isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
            }
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-slate-500 hover:bg-[#F8FAFC] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]"
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.key}
                to={item.to}
                end={item.end}
                title={isSidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  [
                    'flex min-h-[40px] items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors',
                    isSidebarCollapsed ? 'justify-center' : '',
                    isActive
                      ? 'bg-[#0F172A] text-white'
                      : 'text-slate-600 hover:bg-[#F8FAFC] hover:text-[#0F172A]',
                  ].join(' ')
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                {!isSidebarCollapsed && (
                  <span className="truncate">{item.label}</span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[#E2E8F0] p-2 space-y-1">
          <Link
            to="/"
            title={isSidebarCollapsed ? 'Open Storefront' : undefined}
            className={[
              'flex min-h-[40px] items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-[#F8FAFC] hover:text-[#0F172A]',
              isSidebarCollapsed ? 'justify-center' : '',
            ].join(' ')}
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isSidebarCollapsed && <span>View Storefront</span>}
          </Link>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setIsMobileDrawerOpen(false)}
            className="fixed inset-0 bg-slate-900/50"
          />
          <aside
            aria-label="Mobile admin navigation"
            className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-[#E2E8F0] bg-white"
          >
            <div className="flex h-14 items-center justify-between border-b border-[#E2E8F0] px-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded bg-[#0F172A] text-xs font-bold text-white">
                  G
                </span>
                <span className="text-sm font-semibold text-[#0F172A]">
                  Giftology Ops
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Close navigation drawer"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded text-slate-500 hover:text-[#0F172A]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    end={item.end}
                    onClick={() => setIsMobileDrawerOpen(false)}
                    className={({ isActive }) =>
                      [
                        'flex min-h-[44px] items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-[#0F172A] text-white'
                          : 'text-slate-700 hover:bg-[#F8FAFC]',
                      ].join(' ')
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="border-t border-[#E2E8F0] p-3">
              <Link
                to="/"
                className="flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium text-slate-600 hover:bg-[#F8FAFC]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>Open Storefront</span>
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#E2E8F0] text-slate-600 hover:bg-[#F8FAFC] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setIsPaletteOpen(true)}
              className="flex min-h-[38px] w-full max-w-md items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-left text-xs text-slate-500 transition-colors hover:border-slate-300 hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="truncate">
                  Search #ORD, phone, SKU, AWB, ticket...
                </span>
              </span>
              <kbd className="hidden sm:inline-flex shrink-0 items-center rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Phase 5C AI Agent Bar Top-Bar Slot */}
            {agentBarSlot ?? (
              <AdminAgentTriggerButton onClick={handleDefaultAgentTrigger} />
            )}

            <div className="hidden md:flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1">
              <span className="max-w-[130px] truncate text-xs font-medium text-[#0F172A]">
                {displayName}
              </span>
              <span className="rounded bg-[#0F172A] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                {roleLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out of Admin"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-[1440px]">
            {children ?? <Outlet />}
          </div>
        </main>
      </div>

      <AdminCommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
      />

      <AdminAgentBar
        isOpen={isAgentBarOpen}
        onOpen={() => setIsAgentBarOpen(true)}
        onClose={() => {
          setIsAgentBarOpen(false);
          setResumeTelegramSessionId(null);
        }}
        resumeTelegramSessionId={resumeTelegramSessionId}
        onAutomationChanged={handleAutomationChanged}
      />
    </div>
  );
}

/**
 * Isolated Admin Control Center workspace layout featuring collapsible sidebar rail,
 * Cmd+K global command palette, Phase 5C Cmd+J Agent slot, and RBAC navigation filtering.
 */
export function AdminLayout({
  children,
  requiredRoute,
  agentBarSlot,
  onOpenAgentBar,
}: AdminLayoutProps) {
  return (
    <AdminRouteGuard requiredRoute={requiredRoute}>
      <AdminShellContent
        agentBarSlot={agentBarSlot}
        onOpenAgentBar={onOpenAgentBar}
      >
        {children}
      </AdminShellContent>
    </AdminRouteGuard>
  );
}
