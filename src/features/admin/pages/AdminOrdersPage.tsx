import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  Clock,
  Package,
  RefreshCw,
  Search,
  Truck,
} from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import { useAuth } from '@/app/providers/AuthProvider';
import {
  fetchAdminOrdersQueue,
  filterOrdersByTab,
  type AdminOrderQueueTab,
  type AdminOrderRecord,
} from '@/services/admin/adminOrderService';
import { ClaimQueueTab } from '@/features/admin/components/orders/ClaimQueueTab';
import { PersonalizationProofTab } from '@/features/admin/components/orders/PersonalizationProofTab';
import { ReadyToPackTab } from '@/features/admin/components/orders/ReadyToPackTab';
import { PostDispatchAndReturnsTab } from '@/features/admin/components/orders/PostDispatchAndReturnsTab';
import {
  resolveOrderRecipientName,
  resolveOrderRecipientPhone,
} from '@/features/admin/components/orders/orderFormatters';

const ADMIN_ORDERS_QUERY_KEY = ['admin', 'orders', 'queue'] as const;

const TAB_CONFIG: Array<{
  id: AdminOrderQueueTab;
  label: string;
  shortLabel: string;
  icon: typeof Clock;
}> = [
  {
    id: 'awaiting_claim',
    label: 'Awaiting Recipient Claim',
    shortLabel: 'Awaiting Claim',
    icon: Clock,
  },
  {
    id: 'proof_review',
    label: 'Personalization Proof Queue',
    shortLabel: 'Proof Queue',
    icon: Camera,
  },
  {
    id: 'ready_to_pack',
    label: 'Ready to Pack & Print Line',
    shortLabel: 'Pack & Print',
    icon: Package,
  },
  {
    id: 'post_dispatch',
    label: 'Dispatched, NDR, Delivered & Refunds',
    shortLabel: 'Dispatched & Refunds',
    icon: Truck,
  },
];

function matchesSearch(order: AdminOrderRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const recipientName = resolveOrderRecipientName(order).toLowerCase();
  const recipientPhone = (resolveOrderRecipientPhone(order) ?? '').toLowerCase();
  const buyerEmail = (order.buyer_email ?? '').toLowerCase();
  const buyerPhone = (order.buyer_phone ?? '').toLowerCase();
  const awb = (order.shipment?.awb_code ?? '').toLowerCase();

  return (
    order.order_number.toLowerCase().includes(q) ||
    recipientName.includes(q) ||
    recipientPhone.includes(q) ||
    buyerEmail.includes(q) ||
    buyerPhone.includes(q) ||
    awb.includes(q)
  );
}

export function AdminOrdersPage() {
  const { role } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<AdminOrderQueueTab>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('tab');
      if (
        param === 'awaiting_claim' ||
        param === 'proof_review' ||
        param === 'ready_to_pack' ||
        param === 'post_dispatch'
      ) {
        return param;
      }
    }
    return 'ready_to_pack';
  });

  const [searchTerm, setSearchTerm] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('q') ?? '';
    }
    return '';
  });

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ADMIN_ORDERS_QUERY_KEY,
    queryFn: () => fetchAdminOrdersQueue(),
    staleTime: 20_000,
  });

  const handleRefresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_QUERY_KEY });
  };

  const tabOrders = useMemo(() => {
    const allOrders = data?.orders ?? [];
    const byTab = filterOrdersByTab(allOrders, activeTab);
    return byTab.filter((o) => matchesSearch(o, searchTerm));
  }, [data?.orders, activeTab, searchTerm]);

  const counts = data?.counts ?? {
    awaiting_claim: 0,
    proof_review: 0,
    ready_to_pack: 0,
    post_dispatch: 0,
  };

  return (
    <div className="min-h-full bg-[#F8FAFC] text-[#0F172A]">
      {/* Industrial Sticky Header */}
      <div className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                  Orders Fulfilment & Print Line
                </h1>
                <Badge variant="subtle" className="uppercase tracking-wider">
                  {role.replace(/_/g, ' ')}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Addressless claims, personalization proof verification, price-hidden slips, QR
                cards, AWB dispatch & refunds.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Order #, Phone, AWB..."
                  aria-label="Filter orders by order number, phone, or AWB"
                  className="min-h-[40px] w-56 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:bg-white focus:outline-none sm:w-64"
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                isLoading={isFetching}
                onClick={() => void refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </div>

          {/* 4-Stage Pipeline Tabs */}
          <div
            role="tablist"
            aria-label="Order fulfilment pipeline stages"
            className="mt-4 flex gap-2 overflow-x-auto pb-1"
          >
            {TAB_CONFIG.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              const count = counts[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={[
                    'inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-sm border px-3.5 text-xs font-medium transition-colors',
                    active
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-slate-100',
                  ].join(' ')}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">{tab.label}</span>
                  <span className="md:hidden">{tab.shortLabel}</span>
                  <span
                    className={[
                      'rounded-sm px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-[#0F172A] border border-[#E2E8F0]',
                    ].join(' ')}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Queue Workspace */}
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : error ? (
          <div className="rounded-sm border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800">
            <p className="font-semibold">Could not load order queue</p>
            <p className="mt-1 text-xs">
              {error instanceof Error ? error.message : 'Unexpected database error.'}
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'awaiting_claim' && (
              <ClaimQueueTab orders={tabOrders} onMutated={handleRefresh} />
            )}
            {activeTab === 'proof_review' && (
              <PersonalizationProofTab orders={tabOrders} onMutated={handleRefresh} />
            )}
            {activeTab === 'ready_to_pack' && (
              <ReadyToPackTab orders={tabOrders} onMutated={handleRefresh} />
            )}
            {activeTab === 'post_dispatch' && (
              <PostDispatchAndReturnsTab orders={tabOrders} onMutated={handleRefresh} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default AdminOrdersPage;
