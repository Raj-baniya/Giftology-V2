import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Package,
  Boxes,
  Truck,
  Headphones,
  ArrowRight,
  Loader2,
  X,
  Compass,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import { formatINR } from '@/lib/formatters';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import {
  ADMIN_ROUTE_PATHS,
  canAccessRoute,
  getPermittedRoutes,
  type AdminRouteKey,
} from '@/features/admin/lib/rbac';
import {
  searchAdminEntities,
  type AdminGlobalSearchResult,
} from '@/services/admin/adminSearchService';

export interface AdminCommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  category: 'Navigation' | 'Orders' | 'SKUs' | 'Shipments' | 'Tickets';
  title: string;
  subtitle: string;
  badge?: string;
  to: string;
}

const ROUTE_LABELS: Record<AdminRouteKey, string> = {
  dashboard: 'Command Dashboard',
  orders: 'Orders, Proofs & QR Print',
  leads: 'WhatsApp Leads & Live Carts',
  catalog: 'Catalog & Availability',
  'auto-list': 'AI Auto-Lister',
  merchandising: 'Merchandising & Gift Tags',
  customers: 'Customers & Reviews',
  marketing: 'Coupons & Marketing',
  support: 'Support Inbox',
  automations: 'AI Automations',
  settings: 'Settings & Play Admin',
};

const EMPTY_RESULTS: AdminGlobalSearchResult = {
  orders: [],
  skus: [],
  shipments: [],
  tickets: [],
};

export function AdminCommandPalette({
  isOpen,
  onClose,
}: AdminCommandPaletteProps) {
  const navigate = useNavigate();
  const { role } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [results, setResults] = useState<AdminGlobalSearchResult>(EMPTY_RESULTS);
  const [activeIndex, setActiveIndex] = useState(0);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setResults(EMPTY_RESULTS);
      setActiveIndex(0);
      setIsSearching(false);
      return;
    }

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(EMPTY_RESULTS);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const debounceId = window.setTimeout(async () => {
      const next = await searchAdminEntities(trimmed);
      if (!cancelled) {
        setResults(next);
        setIsSearching(false);
        setActiveIndex(0);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceId);
    };
  }, [isOpen, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    if (canAccessRoute(role, 'orders')) {
      for (const ord of results.orders) {
        list.push({
          id: `order-${ord.id}`,
          category: 'Orders',
          title: `${ord.order_number} · ${formatINR(ord.total_amount)}`,
          subtitle: [ord.fulfillment_status, ord.phone ?? 'No phone']
            .filter(Boolean)
            .join(' · '),
          badge: ord.status,
          to: `/admin/orders?q=${encodeURIComponent(ord.order_number)}`,
        });
      }

      for (const ship of results.shipments) {
        list.push({
          id: `ship-${ship.id}`,
          category: 'Shipments',
          title: `AWB ${ship.awb_code} (${ship.order_number})`,
          subtitle: ship.courier_name ?? 'Courier assigned',
          badge: ship.status,
          to: `/admin/orders?awb=${encodeURIComponent(ship.awb_code)}`,
        });
      }
    }

    if (canAccessRoute(role, 'catalog')) {
      for (const sku of results.skus) {
        list.push({
          id: `sku-${sku.variant_id}`,
          category: 'SKUs',
          title: `${sku.sku} — ${sku.product_title}`,
          subtitle: `${sku.label} · ${formatINR(sku.price)}`,
          badge: sku.is_available ? 'Available' : 'Paused',
          to: `/admin/catalog?q=${encodeURIComponent(sku.sku)}`,
        });
      }
    }

    if (canAccessRoute(role, 'support')) {
      for (const ticket of results.tickets) {
        list.push({
          id: `ticket-${ticket.id}`,
          category: 'Tickets',
          title: `${ticket.ticket_code}${ticket.customer_name ? ` · ${ticket.customer_name}` : ''}`,
          subtitle:
            ticket.ai_summary ?? ticket.customer_phone ?? 'Support conversation',
          badge: ticket.status,
          to: `/admin/support?ticket=${encodeURIComponent(ticket.ticket_code)}`,
        });
      }
    }

    const permittedRoutes = getPermittedRoutes(role);
    for (const routeKey of permittedRoutes) {
      const label = ROUTE_LABELS[routeKey];
      const path = ADMIN_ROUTE_PATHS[routeKey];
      if (
        !trimmed ||
        label.toLowerCase().includes(trimmed) ||
        routeKey.toLowerCase().includes(trimmed)
      ) {
        list.push({
          id: `nav-${routeKey}`,
          category: 'Navigation',
          title: label,
          subtitle: path,
          to: path,
        });
      }
    }

    return list;
  }, [query, results, role]);

  const handleSelect = useCallback(
    (item: PaletteItem) => {
      onClose();
      navigate(item.to);
    },
    [navigate, onClose]
  );

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (items.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = items[activeIndex];
      if (target) {
        handleSelect(target);
      }
    }
  };

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const getCategoryIcon = (category: PaletteItem['category']) => {
    switch (category) {
      case 'Orders':
        return <Package className="h-4 w-4 text-slate-500" aria-hidden="true" />;
      case 'SKUs':
        return <Boxes className="h-4 w-4 text-slate-500" aria-hidden="true" />;
      case 'Shipments':
        return <Truck className="h-4 w-4 text-slate-500" aria-hidden="true" />;
      case 'Tickets':
        return <Headphones className="h-4 w-4 text-slate-500" aria-hidden="true" />;
      case 'Navigation':
        return <Compass className="h-4 w-4 text-slate-500" aria-hidden="true" />;
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10dvh] px-4"
      role="presentation"
      onKeyDown={handleKeyDown}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Admin command palette"
        className="relative z-10 w-full max-w-2xl overflow-hidden rounded-md border border-[#E2E8F0] bg-white text-[#0F172A] shadow-xl"
      >
        <div className="flex items-center gap-3 border-b border-[#E2E8F0] px-4 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search #ORD-..., phone, SKU, AWB tracking, ticket code, or module..."
            aria-label="Search orders, phones, SKUs, AWBs, tickets, or modules"
            className="min-h-[40px] w-full bg-transparent text-[16px] text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
          />
          {isSearching && (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-slate-400"
              aria-hidden="true"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded border border-[#E2E8F0] bg-[#F8FAFC] text-slate-500 hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto divide-y divide-[#E2E8F0]/70">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              {query.trim().length < 2
                ? 'Type at least 2 characters to search orders, phones, SKUs, AWBs, or tickets.'
                : isSearching
                  ? 'Searching Giftology operations index...'
                  : `No matching records found for "${query.trim()}".`}
            </div>
          ) : (
            <ul role="listbox" className="py-1">
              {items.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li key={item.id} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={[
                        'flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors',
                        isActive ? 'bg-slate-100' : 'hover:bg-[#F8FAFC]',
                      ].join(' ')}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[#E2E8F0] bg-[#F8FAFC]">
                          {getCategoryIcon(item.category)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {item.category}
                            </span>
                            <span className="truncate text-sm font-medium text-[#0F172A] tabular-nums">
                              {item.title}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-500 tabular-nums">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {item.badge && (
                          <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {item.badge}
                          </span>
                        )}
                        <ArrowRight
                          className="h-3.5 w-3.5 text-slate-400"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>{' '}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px]">
                ↵
              </kbd>{' '}
              Open
            </span>
            <span>
              <kbd className="rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px]">
                Esc
              </kbd>{' '}
              Close
            </span>
          </div>
          <span>RBAC Scoped Index</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
