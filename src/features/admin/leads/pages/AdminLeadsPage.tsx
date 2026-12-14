import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  ShoppingBag,
  User,
} from 'lucide-react';
import { useToast } from '@/app/providers/ToastProvider';
import { Badge, Button, Input, Skeleton, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { buildOwnerToCustomerFollowUpUrl } from '@/lib/whatsappEnquiry';
import {
  fetchAdminActiveCartLeads,
  fetchAdminWhatsAppEnquiries,
  updateAdminWhatsAppEnquiry,
  type AdminActiveCartLead,
  type AdminWhatsAppEnquiry,
  type WhatsAppEnquiryStatus,
} from '@/services/admin/adminLeadsService';

type LeadsTab = 'enquiries' | 'carts';

const STATUS_BADGE_MAP: Record<
  WhatsAppEnquiryStatus,
  { label: string; className: string }
> = {
  new: {
    label: 'New',
    className: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  contacted: {
    label: 'Contacted',
    className: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  converted: {
    label: 'Converted',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  closed: {
    label: 'Closed',
    className: 'border-slate-300 bg-slate-100 text-slate-700',
  },
};

const SOURCE_LABELS: Record<AdminWhatsAppEnquiry['source'], string> = {
  product_page: 'Product Page',
  cart_drawer: 'Cart Drawer',
  checkout: 'Checkout',
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function EnquiryRowCard({
  enquiry,
  onSave,
  isSaving,
}: {
  enquiry: AdminWhatsAppEnquiry;
  onSave: (id: string, status: WhatsAppEnquiryStatus, notes: string) => void;
  isSaving: boolean;
}) {
  const [status, setStatus] = useState<WhatsAppEnquiryStatus>(enquiry.status);
  const [notes, setNotes] = useState(enquiry.admin_notes ?? '');

  const hasChanges =
    status !== enquiry.status || notes.trim() !== (enquiry.admin_notes ?? '').trim();

  const followUpUrl = buildOwnerToCustomerFollowUpUrl(enquiry.customer_phone, {
    customerName: enquiry.customer_name,
    items: enquiry.items_snapshot,
    enquiryCode: enquiry.enquiry_code,
  });

  const badgeMeta = STATUS_BADGE_MAP[enquiry.status];

  return (
    <article className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-[#0F172A]">
              {enquiry.enquiry_code}
            </span>
            <span
              className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${badgeMeta.className}`}
            >
              {badgeMeta.label}
            </span>
            <Badge variant="subtle">{SOURCE_LABELS[enquiry.source]}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#334155]">
            <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
              <User className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              {enquiry.customer_name}
            </span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Phone className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              {enquiry.customer_phone}
            </span>
            <span className="inline-flex items-center gap-1 text-[#64748B]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {formatDateTime(enquiry.created_at)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="text-right mr-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Est. Value
            </span>
            <span className="text-base font-bold text-[#0F172A] tabular-nums">
              {formatINR(enquiry.estimated_total)}
            </span>
          </div>
          <a
            href={followUpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm bg-[#214E3E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#183B2E]"
          >
            <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Follow Up on WhatsApp</span>
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Items snapshot */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
          Requested Items ({enquiry.items_snapshot.length})
        </p>
        <ul className="divide-y divide-[#F1F5F9] rounded-sm border border-[#E2E8F0] bg-[#F8FAFC]">
          {enquiry.items_snapshot.map((item, idx) => (
            <li
              key={`${enquiry.id}-item-${idx}`}
              className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-[#0F172A]">
                  {item.product_title}{' '}
                  <span className="font-normal text-[#475569]">
                    ({item.variant_label}) × {item.quantity}
                  </span>
                </p>
                {item.personalization && (
                  <p className="text-[11px] text-[#475569]">
                    {[
                      item.personalization.recipient_name
                        ? `For: ${item.personalization.recipient_name}`
                        : null,
                      item.personalization.sender_name
                        ? `From: ${item.personalization.sender_name}`
                        : null,
                      item.personalization.gift_message
                        ? `Note: "${item.personalization.gift_message}"`
                        : null,
                      item.personalization.qr_video_enabled
                        ? 'QR Video Card'
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <span className="font-semibold text-[#0F172A] tabular-nums">
                {formatINR(item.unit_price * item.quantity)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {enquiry.customer_note && (
        <div className="rounded-sm border border-[#E2E8F0] bg-[#FFFDF9] px-3 py-2 text-xs text-[#334155]">
          <span className="font-semibold text-[#0F172A]">Customer Note: </span>
          {enquiry.customer_note}
        </div>
      )}

      {/* Status + Admin Notes */}
      <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-12 md:items-end">
        <div className="md:col-span-3">
          <label
            htmlFor={`status-${enquiry.id}`}
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#475569]"
          >
            Lead Status
          </label>
          <select
            id={`status-${enquiry.id}`}
            value={status}
            onChange={(e) => setStatus(e.target.value as WhatsAppEnquiryStatus)}
            className="min-h-[44px] w-full rounded-sm border border-[#CBD5E1] bg-white px-3 text-[16px] md:text-xs font-semibold text-[#0F172A]"
          >
            <option value="new">New</option>
            <option value="contacted">Contacted</option>
            <option value="converted">Converted</option>
            <option value="closed">Closed</option>
          </select>
        </div>

        <div className="md:col-span-7">
          <Textarea
            label="Internal Studio Notes"
            rows={1}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Quote shared, payment link sent, delivery date agreed..."
          />
        </div>

        <div className="md:col-span-2 flex justify-end">
          <Button
            type="button"
            variant={hasChanges ? 'primary' : 'secondary'}
            fullWidth
            isLoading={isSaving}
            disabled={!hasChanges}
            onClick={() => onSave(enquiry.id, status, notes)}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>Save</span>
          </Button>
        </div>
      </div>
    </article>
  );
}

function ActiveCartLeadCard({ cart }: { cart: AdminActiveCartLead }) {
  const displayName = cart.customer_name?.trim() || 'Guest Shopper';
  const hasPhone = Boolean(cart.customer_phone?.trim());
  const followUpUrl = hasPhone
    ? buildOwnerToCustomerFollowUpUrl(cart.customer_phone, {
        customerName: displayName,
        items: cart.items,
      })
    : null;

  return (
    <article className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
              <User className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              {displayName}
            </span>
            {cart.user_id ? (
              <Badge variant="trust">Registered Account</Badge>
            ) : (
              <Badge variant="subtle">
                Guest {cart.guest_token ? `(${cart.guest_token.slice(0, 8)})` : ''}
              </Badge>
            )}
            {cart.last_enquired_at && (
              <Badge variant="subtle">Enquired {formatDateTime(cart.last_enquired_at)}</Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569]">
            {cart.customer_phone && (
              <span className="inline-flex items-center gap-1 font-mono text-[#0F172A]">
                <Phone className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                {cart.customer_phone}
              </span>
            )}
            {cart.customer_email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                {cart.customer_email}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              Updated {formatDateTime(cart.updated_at)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              {cart.item_count} item{cart.item_count === 1 ? '' : 's'}
            </span>
            <span className="text-base font-bold text-[#0F172A] tabular-nums">
              {formatINR(cart.estimated_total)}
            </span>
          </div>

          {followUpUrl ? (
            <a
              href={followUpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm bg-[#214E3E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#183B2E]"
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Enquire on WhatsApp</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <span className="inline-flex min-h-[44px] items-center rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[11px] font-medium text-[#64748B]">
              Anonymous browser cart
            </span>
          )}
        </div>
      </div>

      <ul className="divide-y divide-[#F1F5F9] rounded-sm border border-[#E2E8F0] bg-[#F8FAFC]">
        {cart.items.map((item, idx) => (
          <li
            key={`${cart.cart_id}-${idx}`}
            className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-xs"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-[#0F172A]">
                {item.product_title}{' '}
                <span className="font-normal text-[#475569]">
                  ({item.variant_label}) × {item.quantity}
                </span>
              </p>
              {item.personalization && (
                <p className="text-[11px] text-[#475569]">
                  {[
                    item.personalization.recipient_name
                      ? `For: ${item.personalization.recipient_name}`
                      : null,
                    item.personalization.gift_message
                      ? `Note: "${item.personalization.gift_message}"`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
            <span className="font-semibold text-[#0F172A] tabular-nums">
              {formatINR(item.unit_price * item.quantity)}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function AdminLeadsPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<LeadsTab>('enquiries');
  const [statusFilter, setStatusFilter] = useState<WhatsAppEnquiryStatus | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const enquiriesQuery = useQuery({
    queryKey: ['admin', 'leads', 'enquiries', statusFilter],
    queryFn: () => fetchAdminWhatsAppEnquiries(statusFilter, 150),
    refetchInterval: 30_000,
  });

  const activeCartsQuery = useQuery({
    queryKey: ['admin', 'leads', 'active-carts'],
    queryFn: () => fetchAdminActiveCartLeads(150),
    refetchInterval: 30_000,
  });

  const updateEnquiryMutation = useMutation({
    mutationFn: ({
      id,
      status,
      notes,
    }: {
      id: string;
      status: WhatsAppEnquiryStatus;
      notes: string;
    }) => updateAdminWhatsAppEnquiry(id, status, notes),
    onMutate: ({ id }) => setSavingId(id),
    onSuccess: async () => {
      showToast({
        title: 'Enquiry updated',
        description: 'Status and notes saved to audit log.',
        variant: 'success',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'leads', 'enquiries'] });
    },
    onError: (err) => {
      showToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update enquiry',
        variant: 'error',
      });
    },
    onSettled: () => setSavingId(null),
  });

  const filteredEnquiries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = enquiriesQuery.data ?? [];
    if (!q) return list;
    return list.filter((e) => {
      const itemsText = e.items_snapshot.map((i) => i.product_title).join(' ').toLowerCase();
      return (
        e.enquiry_code.toLowerCase().includes(q) ||
        e.customer_name.toLowerCase().includes(q) ||
        e.customer_phone.toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [enquiriesQuery.data, searchTerm]);

  const filteredCarts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = activeCartsQuery.data ?? [];
    if (!q) return list;
    return list.filter((c) => {
      const itemsText = c.items.map((i) => i.product_title).join(' ').toLowerCase();
      return (
        (c.customer_name ?? '').toLowerCase().includes(q) ||
        (c.customer_phone ?? '').toLowerCase().includes(q) ||
        (c.customer_email ?? '').toLowerCase().includes(q) ||
        (c.guest_token ?? '').toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [activeCartsQuery.data, searchTerm]);

  const handleRefresh = () => {
    void enquiriesQuery.refetch();
    void activeCartsQuery.refetch();
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 rounded-sm border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-[#0F172A]">
            WhatsApp Leads &amp; Live Shopping Carts
          </h1>
          <p className="text-xs text-[#64748B]">
            Track incoming WhatsApp product enquiries and inspect active shopping bags added by visitors in real time.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          onClick={handleRefresh}
          isLoading={enquiriesQuery.isFetching || activeCartsQuery.isFetching}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Refresh Live Feed</span>
        </Button>
      </header>

      {/* Tabs & Search */}
      <div className="flex flex-col gap-3 rounded-sm border border-[#E2E8F0] bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('enquiries')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-sm px-4 text-xs font-semibold transition-colors ${
              activeTab === 'enquiries'
                ? 'bg-[#0F172A] text-white'
                : 'border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]'
            }`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>WhatsApp Enquiries</span>
            <span className="rounded-sm bg-white/20 px-1.5 py-0.5 text-[11px] tabular-nums">
              {enquiriesQuery.data?.length ?? 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('carts')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-sm px-4 text-xs font-semibold transition-colors ${
              activeTab === 'carts'
                ? 'bg-[#0F172A] text-white'
                : 'border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]'
            }`}
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            <span>Live Active Carts</span>
            <span className="rounded-sm bg-white/20 px-1.5 py-0.5 text-[11px] tabular-nums">
              {activeCartsQuery.data?.length ?? 0}
            </span>
          </button>
        </div>

        <div className="w-full sm:w-72">
          <Input
            label="Search leads or products"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Name, phone, ENQ-WA, or gift title..."
          />
        </div>
      </div>

      {activeTab === 'enquiries' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'new', 'contacted', 'converted', 'closed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[36px] rounded-sm px-3 text-xs font-semibold capitalize transition-colors ${
                  statusFilter === st
                    ? 'bg-[#0F172A] text-white'
                    : 'border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {enquiriesQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-40 w-full bg-slate-200" />
              <Skeleton className="h-40 w-full bg-slate-200" />
            </div>
          ) : enquiriesQuery.isError ? (
            <div className="rounded-sm border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              {enquiriesQuery.error instanceof Error
                ? enquiriesQuery.error.message
                : 'Unable to load WhatsApp enquiries.'}
            </div>
          ) : filteredEnquiries.length === 0 ? (
            <div className="rounded-sm border border-[#E2E8F0] bg-white p-8 text-center text-xs text-[#64748B]">
              No WhatsApp enquiries match this filter yet.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEnquiries.map((enquiry) => (
                <EnquiryRowCard
                  key={enquiry.id}
                  enquiry={enquiry}
                  isSaving={savingId === enquiry.id && updateEnquiryMutation.isPending}
                  onSave={(id, status, notes) =>
                    updateEnquiryMutation.mutate({ id, status, notes })
                  }
                />
              ))}
            </div>
          )}
        </div>
      ) : activeCartsQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-36 w-full bg-slate-200" />
          <Skeleton className="h-36 w-full bg-slate-200" />
        </div>
      ) : activeCartsQuery.isError ? (
        <div className="rounded-sm border border-red-200 bg-red-50 p-4 text-xs text-red-800">
          {activeCartsQuery.error instanceof Error
            ? activeCartsQuery.error.message
            : 'Unable to load live active carts.'}
        </div>
      ) : filteredCarts.length === 0 ? (
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-8 text-center text-xs text-[#64748B]">
          No active shopping carts with items right now.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCarts.map((cart) => (
            <ActiveCartLeadCard key={cart.cart_id} cart={cart} />
          ))}
        </div>
      )}
    </div>
  );
}
