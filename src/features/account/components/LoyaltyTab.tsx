import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, Sparkles } from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import { fetchLoyaltySummary } from '@/services/accountService';

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function LoyaltyTab({ userId }: { userId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['account-loyalty', userId],
    queryFn: () => fetchLoyaltySummary(userId),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const balance = data?.balance ?? 0;
  const transactions = data?.transactions ?? [];

  return (
    <div className="space-y-6">
      <div className="rounded-sm border border-trust/30 bg-[#EBF2EF]/65 p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-trust">
            <Award className="h-4 w-4" aria-hidden="true" />
            <span>Giftology Rewards Balance</span>
          </p>
          <p className="font-serif text-4xl font-medium text-ink tabular-nums">
            {balance.toLocaleString('en-IN')} pts
          </p>
          <p className="text-xs text-muted">
            Redeemable directly at checkout on qualifying gifting orders.
          </p>
        </div>

        <Link to="/play">
          <Button variant="primary">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Explore Giftology Play</span>
          </Button>
        </Link>
      </div>

      <section className="rounded-sm border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <h2 className="font-serif text-lg font-medium text-ink">Points Ledger</h2>

        {transactions.length === 0 ? (
          <p className="text-sm text-muted">
            No points transactions yet. Complete an order or engage with Giftology Play to earn rewards.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {transactions.map((tx) => {
              const positive = tx.points_delta >= 0;
              return (
                <li
                  key={tx.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge variant={positive ? 'trust' : 'subtle'}>
                        {tx.transaction_type.replace(/_/g, ' ')}
                      </Badge>
                      <span className="text-xs text-muted">
                        {formatDate(tx.created_at)}
                      </span>
                    </div>
                    <p className="text-sm text-ink truncate">
                      {tx.description || 'Loyalty points activity'}
                    </p>
                  </div>
                  <span
                    className={[
                      'shrink-0 text-sm font-semibold tabular-nums',
                      positive ? 'text-trust' : 'text-brand',
                    ].join(' ')}
                  >
                    {positive ? `+${tx.points_delta}` : tx.points_delta} pts
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
