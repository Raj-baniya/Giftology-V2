import { useSearchParams } from 'react-router-dom';
import {
  Award,
  Calendar,
  Heart,
  LogOut,
  MapPin,
  Package,
} from 'lucide-react';
import { Button, Skeleton } from '@/design-system';
import { useAuth, useToast } from '@/app/providers';
import { AccountAuthGate } from '../components/AccountAuthGate';
import { AddressesTab } from '../components/AddressesTab';
import { CalendarTab } from '../components/CalendarTab';
import { LoyaltyTab } from '../components/LoyaltyTab';
import { OrdersTab } from '../components/OrdersTab';
import { WishlistTab } from '../components/WishlistTab';

type AccountTabId = 'orders' | 'addresses' | 'wishlist' | 'loyalty' | 'calendar';

const ACCOUNT_TABS: Array<{
  id: AccountTabId;
  label: string;
  icon: typeof Package;
}> = [
  { id: 'orders', label: 'Orders & Tracking', icon: Package },
  { id: 'addresses', label: 'Address Book', icon: MapPin },
  { id: 'wishlist', label: 'Wishlist', icon: Heart },
  { id: 'loyalty', label: 'Loyalty Rewards', icon: Award },
  { id: 'calendar', label: 'Gifting Calendar', icon: Calendar },
];

function isValidTab(value: string | null): value is AccountTabId {
  return (
    value === 'orders' ||
    value === 'addresses' ||
    value === 'wishlist' ||
    value === 'loyalty' ||
    value === 'calendar'
  );
}

export function AccountPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, fullName, isLoading, signOut } = useAuth();
  const { showToast } = useToast();

  const rawTab = searchParams.get('tab');
  const activeTab: AccountTabId = isValidTab(rawTab) ? rawTab : 'orders';

  const handleTabChange = (nextTab: AccountTabId) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextTab);
    setSearchParams(nextParams, { replace: true });
  };

  if (isLoading) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6 space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-64 w-full" />
      </section>
    );
  }

  if (!user) {
    return <AccountAuthGate />;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-10 space-y-6 safe-bottom">
      <header className="flex flex-col gap-4 rounded-sm border border-hairline bg-surface p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Giftology Member Hub
          </p>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink">
            Hello, {fullName?.trim() || user.email?.split('@')[0] || 'Friend'}
          </h1>
          <p className="text-sm text-muted">{user.email}</p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            await signOut();
            showToast({ title: 'Signed out', variant: 'default' });
          }}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign Out</span>
        </Button>
      </header>

      {/* Responsive Tab Strip */}
      <nav
        aria-label="Account sections"
        className="flex gap-2 overflow-x-auto pb-1 no-scrollbar"
      >
        {ACCOUNT_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => handleTabChange(tab.id)}
              className={[
                'inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-sm border px-4 text-sm font-medium transition-colors',
                active
                  ? 'border-ink bg-ink text-surface'
                  : 'border-hairline bg-surface text-muted hover:bg-subtle hover:text-ink',
              ].join(' ')}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <main>
        {activeTab === 'orders' && <OrdersTab userId={user.id} />}
        {activeTab === 'addresses' && <AddressesTab userId={user.id} />}
        {activeTab === 'wishlist' && <WishlistTab userId={user.id} />}
        {activeTab === 'loyalty' && <LoyaltyTab userId={user.id} />}
        {activeTab === 'calendar' && <CalendarTab userId={user.id} />}
      </main>
    </div>
  );
}
