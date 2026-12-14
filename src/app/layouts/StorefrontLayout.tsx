import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  Clock,
  Compass,
  Gift,
  Heart,
  Home,
  MapPin,
  MessageSquareHeart,
  Search,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
} from 'lucide-react';
import { Badge, Button } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { fetchNavigationData } from '@/services/navigationService';
import { useAuth, useCartDrawer, usePincode, useSupportDrawer } from '@/app/providers';
import { SearchOverlay } from '@/features/catalog/components/SearchOverlay';
import { SupportLauncher } from '@/features/support/components/SupportLauncher';
import { PwaInstallBanner } from '@/app/components/PwaInstallBanner';

type DesktopMenuKey = 'find-a-gift' | 'collections' | null;

const BUDGET_LINKS = [
  { label: 'Under ₹999', query: 'maxPrice=999', budgetKey: 'under-999' },
  { label: '₹1,000 – ₹2,499', query: 'minPrice=1000&maxPrice=2499', budgetKey: '1000-2499' },
  { label: '₹2,500 – ₹4,999', query: 'minPrice=2500&maxPrice=4999', budgetKey: '2500-4999' },
  { label: 'Luxury Keepsakes ₹5,000+', query: 'minPrice=5000', budgetKey: '5000-plus' },
];

const CURATED_COLLECTION_ROUTES = [
  {
    title: 'Curated Ready-Made Hampers',
    subtitle: 'Hand-packed keepsake boxes ready to ship',
    to: '/collections/curated-hampers',
  },
  {
    title: 'Build a Hamper Studio',
    subtitle: 'Assemble your own box with live tray pricing',
    to: '/hampers/build',
  },
  {
    title: 'Same-Day Dispatch',
    subtitle: 'Metro gifts crafted before 2:00 PM IST',
    to: '/shop?urgency=same-day',
  },
  {
    title: 'Personalized Keepsakes',
    subtitle: 'Engraved walnut, brass & custom photo frames',
    to: '/collections/personalized-keepsakes',
  },
];

export function StorefrontLayout() {
  const location = useLocation();
  const { user, isStaff } = useAuth();
  const { pincode, sla, openSwitcher: openPincodeSwitcher } = usePincode();
  const { itemCount, openDrawer: openCartDrawer } = useCartDrawer();
  const { isOpen: isSupportOpen, openDrawer: openSupportDrawer } = useSupportDrawer();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<DesktopMenuKey>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  const { data: navData } = useQuery({
    queryKey: ['navigation-data'],
    queryFn: fetchNavigationData,
    staleTime: 5 * 60_000,
  });

  // Close open mega-menus on route transition
  useEffect(() => {
    setActiveMenu(null);
  }, [location.pathname, location.search]);

  // Close desktop mega-menu on outside click
  useEffect(() => {
    if (!activeMenu) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setActiveMenu(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [activeMenu]);

  // Keyboard shortcuts: Cmd/Ctrl+K or '/' opens SearchOverlay; Escape closes mega-drawer
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveMenu(null);
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setActiveMenu(null);
        setIsSearchOpen(true);
        return;
      }

      if (event.key === '/' && !isEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setActiveMenu(null);
        setIsSearchOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const recipients = navData?.tagsByGroup.recipient ?? [];
  const occasions = navData?.tagsByGroup.occasion ?? [];
  const vibes = [
    ...(navData?.tagsByGroup.interest ?? []),
    ...(navData?.tagsByGroup.personality ?? []),
  ].slice(0, 6);
  const dynamicCollections = navData?.collections ?? [];

  const toggleMenu = (key: Exclude<DesktopMenuKey, null>) => {
    setActiveMenu((prev) => (prev === key ? null : key));
  };

  return (
    <div className="min-h-dvh-safe flex flex-col bg-canvas text-ink">
      {/* Live Pincode & Delivery Promise Strip (Desktop & Tablet) */}
      <div className="hidden border-b border-hairline bg-subtle/80 md:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-2 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openPincodeSwitcher}
              className="inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 font-medium text-ink transition-colors duration-150 ease-editorial hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>
                Deliver to <strong className="tabular-nums">{pincode}</strong> ({sla.cityHint})
              </span>
              <span className="text-brand underline underline-offset-2">Change</span>
            </button>
            <span className="text-hairline" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5 text-trust font-medium tabular-nums">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{sla.cutoffHeadline}</span>
            </span>
          </div>

          <div className="flex items-center gap-4 text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Truck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>
                Free gift-boxed shipping above{' '}
                <strong className="font-medium text-ink tabular-nums">{formatINR(999)}</strong>
              </span>
            </span>
            {isStaff && (
              <Link
                to="/admin"
                className="font-medium text-brand hover:underline underline-offset-2"
              >
                Admin Suite
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Single-Row Header */}
      <header
        ref={headerRef}
        className="sticky top-0 z-40 border-b border-hairline bg-surface/95 backdrop-blur-sm"
      >
        {/* Desktop Navigation Bar */}
        <div className="mx-auto hidden max-w-7xl items-center justify-between gap-6 px-6 py-3 md:flex">
          <div className="flex items-center gap-8">
            <Link
              to="/"
              className="font-serif text-2xl font-medium tracking-tight text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm"
            >
              Giftology
            </Link>

            <nav aria-label="Primary Storefront Navigation" className="flex items-center gap-1">
              <button
                type="button"
                aria-expanded={activeMenu === 'find-a-gift'}
                onClick={() => toggleMenu('find-a-gift')}
                className={[
                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-sm px-3 text-sm font-medium transition-colors duration-150 ease-editorial focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  activeMenu === 'find-a-gift'
                    ? 'bg-subtle text-brand'
                    : 'text-ink hover:bg-subtle/70',
                ].join(' ')}
              >
                <span>Find a Gift</span>
                <ChevronDown
                  className={[
                    'h-4 w-4 transition-transform duration-200 ease-editorial',
                    activeMenu === 'find-a-gift' ? 'rotate-180 text-brand' : 'text-muted',
                  ].join(' ')}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                aria-expanded={activeMenu === 'collections'}
                onClick={() => toggleMenu('collections')}
                className={[
                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-sm px-3 text-sm font-medium transition-colors duration-150 ease-editorial focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  activeMenu === 'collections'
                    ? 'bg-subtle text-brand'
                    : 'text-ink hover:bg-subtle/70',
                ].join(' ')}
              >
                <span>Collections</span>
                <ChevronDown
                  className={[
                    'h-4 w-4 transition-transform duration-200 ease-editorial',
                    activeMenu === 'collections' ? 'rotate-180 text-brand' : 'text-muted',
                  ].join(' ')}
                  aria-hidden="true"
                />
              </button>

              <NavLink
                to="/collections/personalized-keepsakes"
                className={({ isActive }) =>
                  [
                    'inline-flex min-h-[44px] items-center rounded-sm px-3 text-sm font-medium transition-colors duration-150 ease-editorial focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                    isActive ? 'text-brand' : 'text-ink hover:bg-subtle/70',
                  ].join(' ')
                }
              >
                Personalize
              </NavLink>

              <NavLink
                to="/play"
                className={({ isActive }) =>
                  [
                    'inline-flex min-h-[44px] items-center gap-1.5 rounded-sm px-3 text-sm font-medium transition-colors duration-150 ease-editorial focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                    isActive ? 'text-brand' : 'text-ink hover:bg-subtle/70',
                  ].join(' ')
                }
              >
                <span>Play</span>
                <Badge variant="brand" className="px-1.5 py-0.5 text-[10px]">
                  Rewards
                </Badge>
              </NavLink>
            </nav>
          </div>

          {/* Desktop Utility Cluster */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-expanded={isSearchOpen}
              aria-label="Open gift search"
              className="inline-flex min-h-[44px] items-center gap-2.5 rounded-sm border border-hairline bg-canvas px-3.5 text-sm text-muted transition-colors duration-150 ease-editorial hover:border-ink/40 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Search className="h-4 w-4 text-ink" aria-hidden="true" />
              <span className="hidden lg:inline">Search gifts, occasions...</span>
              <span className="lg:hidden">Search</span>
              <kbd className="hidden rounded-sm border border-hairline bg-surface px-1.5 py-0.5 font-sans text-[11px] text-muted xl:inline-block">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={openPincodeSwitcher}
              aria-label={`Change delivery pincode (${pincode})`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-hairline bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 ease-editorial hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span className="tabular-nums">{pincode}</span>
            </button>

            <Link
              to="/account?tab=wishlist"
              aria-label="Saved Wishlist"
              className="relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm text-ink transition-colors duration-150 ease-editorial hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Heart className="h-5 w-5" aria-hidden="true" />
            </Link>

            <Link
              to="/account"
              aria-label={user ? 'My Giftology Account' : 'Sign in or Account'}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm text-ink transition-colors duration-150 ease-editorial hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <User className="h-5 w-5" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={openCartDrawer}
              aria-label={`Open gift bag (${itemCount} items)`}
              className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm border border-hairline bg-surface px-3 text-sm font-medium text-ink transition-colors duration-150 ease-editorial hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span className="tabular-nums">{itemCount}</span>
            </button>
          </div>
        </div>

        {/* Desktop 4-Column Mega-Drawer: Find a Gift */}
        {activeMenu === 'find-a-gift' && (
          <div className="hidden border-t border-hairline bg-surface md:block">
            <div className="mx-auto max-w-7xl px-6 py-6">
              <div className="grid grid-cols-4 gap-8">
                {/* Column 1: By Recipient */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    By Recipient
                  </p>
                  <ul className="space-y-1.5">
                    {recipients.map((tag) => (
                      <li key={tag.id}>
                        <Link
                          to={`/gift-finder?recipient=${encodeURIComponent(tag.slug)}`}
                          onClick={() => setActiveMenu(null)}
                          className="block rounded-sm py-1 text-sm text-ink transition-colors hover:text-brand"
                        >
                          {tag.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Column 2: By Occasion */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    By Occasion
                  </p>
                  <ul className="space-y-1.5">
                    {occasions.map((tag) => (
                      <li key={tag.id}>
                        <Link
                          to={`/gift-finder?occasion=${encodeURIComponent(tag.slug)}`}
                          onClick={() => setActiveMenu(null)}
                          className="block rounded-sm py-1 text-sm text-ink transition-colors hover:text-brand"
                        >
                          {tag.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Column 3: By Budget */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    By Budget
                  </p>
                  <ul className="space-y-1.5">
                    {BUDGET_LINKS.map((budget) => (
                      <li key={budget.budgetKey}>
                        <Link
                          to={`/shop?${budget.query}`}
                          onClick={() => setActiveMenu(null)}
                          className="block rounded-sm py-1 text-sm text-ink transition-colors hover:text-brand tabular-nums"
                        >
                          {budget.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Column 4: By Interest & Vibe */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    By Interest & Vibe
                  </p>
                  <ul className="space-y-1.5">
                    {vibes.map((tag) => (
                      <li key={tag.id}>
                        <Link
                          to={`/gift-finder?interest=${encodeURIComponent(tag.slug)}`}
                          onClick={() => setActiveMenu(null)}
                          className="block rounded-sm py-1 text-sm text-ink transition-colors hover:text-brand"
                        >
                          {tag.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-hairline pt-4">
                <div className="flex items-center gap-2 text-sm text-muted">
                  <Sparkles className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>Answer 5 quick questions for tailored keepsakes and hamper matches.</span>
                </div>
                <Link to="/gift-finder" onClick={() => setActiveMenu(null)}>
                  <Button variant="primary" size="sm">
                    Launch 5-Step Gift Finder
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Desktop Collections Dropdown Panel */}
        {activeMenu === 'collections' && (
          <div className="hidden border-t border-hairline bg-surface md:block">
            <div className="mx-auto max-w-7xl px-6 py-6">
              <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
                {CURATED_COLLECTION_ROUTES.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setActiveMenu(null)}
                    className="group rounded-sm border border-hairline bg-canvas p-4 transition-colors duration-150 ease-editorial hover:border-brand/60 hover:bg-subtle/60"
                  >
                    <p className="font-serif text-base font-medium text-ink group-hover:text-brand">
                      {item.title}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{item.subtitle}</p>
                  </Link>
                ))}
              </div>

              {dynamicCollections.length > 0 && (
                <div className="mt-5 border-t border-hairline pt-4">
                  <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    Seasonal & Featured Edits
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {dynamicCollections.map((col) => (
                      <Link
                        key={col.id}
                        to={`/collections/${encodeURIComponent(col.slug)}`}
                        onClick={() => setActiveMenu(null)}
                        className="inline-flex min-h-[36px] items-center rounded-sm border border-hairline bg-subtle/50 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-brand hover:text-brand"
                      >
                        {col.title}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Mobile Sticky Top Utility Bar (< 768px) */}
        <div className="safe-top px-4 pb-2.5 md:hidden">
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/"
              className="font-serif text-xl font-medium tracking-tight text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm"
            >
              Giftology
            </Link>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openPincodeSwitcher}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-hairline bg-canvas px-2.5 text-xs font-medium text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                <span className="tabular-nums">Deliver to: {pincode}</span>
              </button>

              <button
                type="button"
                onClick={openSupportDrawer}
                aria-label="Open Giftology Concierge"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <MessageSquareHeart className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            aria-expanded={isSearchOpen}
            className="mt-2 flex min-h-[44px] w-full items-center gap-2.5 rounded-sm border border-hairline bg-canvas px-3.5 text-left text-sm text-muted transition-colors hover:border-ink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Search className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
            <span className="truncate">Search gifts, occasions, or &ldquo;under 1000&rdquo;...</span>
          </button>

          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-trust tabular-nums">
            <span className="inline-flex items-center gap-1 truncate font-medium">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{sla.cutoffHeadline}</span>
            </span>
            <span className="shrink-0 text-muted">
              Free ship {formatINR(999)}+
            </span>
          </div>
        </div>
      </header>

      {/* Main Routed Storefront Canvas */}
      <main className="flex-1 pb-24 md:pb-0">
        <Outlet />
      </main>

      {/* Editorial Footer */}
      <footer className="hidden border-t border-hairline bg-subtle/60 md:block">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-6 py-10 md:grid-cols-4">
          <div className="space-y-2.5">
            <p className="font-serif text-xl font-medium text-ink">Giftology</p>
            <p className="text-xs leading-relaxed text-muted">
              Make Every Moment Gift-Worthy. Crafted keepsakes, custom hampers, and digital QR unwrap cards delivered across India.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <p className="font-semibold uppercase tracking-wider text-ink">Discover</p>
            <ul className="space-y-1.5 text-muted">
              <li>
                <Link to="/gift-finder" className="hover:text-brand">
                  5-Step Gift Finder
                </Link>
              </li>
              <li>
                <Link to="/shop" className="hover:text-brand">
                  All Gifts
                </Link>
              </li>
              <li>
                <Link to="/hampers/build" className="hover:text-brand">
                  Build Your Own Hamper
                </Link>
              </li>
              <li>
                <Link to="/play" className="hover:text-brand">
                  Giftology Play Rewards
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <p className="font-semibold uppercase tracking-wider text-ink">Gifting Services</p>
            <ul className="space-y-1.5 text-muted">
              <li>
                <Link to="/collections/personalized-keepsakes" className="hover:text-brand">
                  Engraving & Photo Framing
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openPincodeSwitcher}
                  className="hover:text-brand text-left"
                >
                  Check Delivery Pincode ({pincode})
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openSupportDrawer}
                  className="hover:text-brand text-left"
                >
                  Concierge Support
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <p className="font-semibold uppercase tracking-wider text-ink">Your Account</p>
            <ul className="space-y-1.5 text-muted">
              <li>
                <Link to="/account" className="hover:text-brand">
                  Orders & Gifting Calendar
                </Link>
              </li>
              <li>
                <Link to="/account?tab=wishlist" className="hover:text-brand">
                  Saved Wishlist
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openCartDrawer}
                  className="hover:text-brand text-left"
                >
                  Gift Bag ({itemCount})
                </button>
              </li>
            </ul>
          </div>
        </div>
      </footer>

      {/* Pinned 5-Tab Safe-Area Mobile Bottom Navigation (< 768px) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-surface/95 backdrop-blur-sm md:hidden"
      >
        <div className="grid grid-cols-5 items-end px-1 pt-1.5">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              [
                'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-sm text-[11px] font-medium transition-colors',
                isActive ? 'text-brand' : 'text-muted hover:text-ink',
              ].join(' ')
            }
          >
            <Home className="h-5 w-5" aria-hidden="true" />
            <span>Home</span>
          </NavLink>

          <NavLink
            to="/shop"
            className={({ isActive }) =>
              [
                'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-sm text-[11px] font-medium transition-colors',
                isActive ? 'text-brand' : 'text-muted hover:text-ink',
              ].join(' ')
            }
          >
            <Compass className="h-5 w-5" aria-hidden="true" />
            <span>Browse</span>
          </NavLink>

          <Link
            to="/gift-finder"
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 -mt-3 text-[11px] font-semibold text-brand"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-brand text-surface">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <span>Gift Finder</span>
          </Link>

          <Link
            to="/account?tab=wishlist"
            className={[
              'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-sm text-[11px] font-medium transition-colors',
              location.pathname === '/account' && location.search.includes('wishlist')
                ? 'text-brand'
                : 'text-muted hover:text-ink',
            ].join(' ')}
          >
            <Heart className="h-5 w-5" aria-hidden="true" />
            <span>Wishlist</span>
          </Link>

          <button
            type="button"
            onClick={openCartDrawer}
            aria-label={`Open gift bag (${itemCount} items)`}
            className="relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-sm text-[11px] font-medium text-muted transition-colors hover:text-ink"
          >
            <span className="relative">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              {itemCount > 0 && (
                <span className="absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-surface tabular-nums">
                  {itemCount}
                </span>
              )}
            </span>
            <span>Bag</span>
          </button>
        </div>
      </nav>

      <PwaInstallBanner />
      <SupportLauncher isOpen={isSupportOpen} onOpen={openSupportDrawer} />
      <SearchOverlay isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </div>
  );
}
