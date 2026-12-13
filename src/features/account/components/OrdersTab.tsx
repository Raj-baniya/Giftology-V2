import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, ExternalLink, Gift, Package } from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { fetchAccountOrders } from '@/services/accountService';

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function OrdersTab({ userId }: { userId: string }) {
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const { data: orders = [], isLoading, error } = useQuery({
    queryKey: ['account-orders', userId],
    queryFn: () => fetchAccountOrders(userId),
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-sm border border-hairline bg-surface p-6 text-sm text-brand">
        {error instanceof Error ? error.message : 'Unable to load orders'}
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
          <Package className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="font-serif text-xl font-medium text-ink">No orders yet</h2>
          <p className="text-sm text-muted">
            When you send your first gift, tracking milestones and QR unwrap cards will appear here.
          </p>
        </div>
        <Link to="/gift-finder" className="inline-block">
          <Button variant="primary">Find a Thoughtful Gift</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((order) => {
        const isExpanded = expandedOrderId === order.id;
        return (
          <article
            key={order.id}
            className="rounded-sm border border-hairline bg-surface p-5 space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-serif text-lg font-medium text-ink">
                    Order #{order.order_number}
                  </span>
                  <Badge
                    variant={
                      order.status === 'delivered'
                        ? 'trust'
                        : order.status === 'cancelled' || order.status === 'expired'
                          ? 'subtle'
                          : 'brand'
                    }
                  >
                    {order.status.replace(/_/g, ' ')}
                  </Badge>
                  {order.is_gift && (
                    <Badge variant="subtle">
                      <Gift className="h-3 w-3" aria-hidden="true" />
                      <span>Gift</span>
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted">
                  Placed {formatDate(order.created_at)} · {order.items_count}{' '}
                  {order.items_count === 1 ? 'item' : 'items'}
                  {order.first_item_title ? ` (${order.first_item_title})` : ''}
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                <span className="text-base font-semibold text-ink tabular-nums">
                  {formatINR(order.total_amount)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedOrderId(isExpanded ? null : order.id)
                    }
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-sm border border-hairline px-3 text-xs font-medium text-ink hover:bg-subtle"
                  >
                    <span>Timeline</span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <Link to={`/orders/${order.id}/confirmation`}>
                    <Button variant="secondary" size="sm">
                      <span>Details & QR</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Link>
                </div>
              </div>
            </div>

            {isExpanded && (
              <div className="border-t border-hairline pt-4">
                {order.status_history.length === 0 ? (
                  <p className="text-xs text-muted">
                    Current fulfillment stage: {order.fulfillment_status.replace(/_/g, ' ')}.
                  </p>
                ) : (
                  <ol className="space-y-2.5 border-l border-hairline pl-4">
                    {order.status_history.map((entry) => (
                      <li key={entry.id} className="relative space-y-0.5">
                        <span
                          className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-brand"
                          aria-hidden="true"
                        />
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink">
                          {entry.to_status.replace(/_/g, ' ')}
                        </p>
                        {entry.notes && (
                          <p className="text-xs text-muted">{entry.notes}</p>
                        )}
                        <p className="text-[11px] text-muted/80">
                          {formatDate(entry.created_at)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
