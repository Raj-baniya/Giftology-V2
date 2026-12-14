import { lazy, Suspense, type ComponentType } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Button, Skeleton } from '@/design-system';
import { StorefrontLayout } from '@/app/layouts/StorefrontLayout';

const HomePage = lazy(() =>
  import('@/features/home').then((mod) => ({ default: mod.HomePage }))
);
const GiftFinderPage = lazy(() =>
  import('@/features/gift-finder').then((mod) => ({ default: mod.GiftFinderPage }))
);
const ShopPage = lazy(() =>
  import('@/features/catalog').then((mod) => ({ default: mod.ShopPage }))
);
const CollectionPage = lazy(() =>
  import('@/features/catalog').then((mod) => ({ default: mod.CollectionPage }))
);
const ProductDetailPage = lazy(() =>
  import('@/features/catalog').then((mod) => ({ default: mod.ProductDetailPage }))
);
const SearchPage = lazy(() =>
  import('@/features/catalog').then((mod) => ({ default: mod.SearchPage }))
);
const HamperBuilderPage = lazy(() =>
  import('@/features/hampers').then((mod) => ({ default: mod.HamperBuilderPage }))
);
const CheckoutPage = lazy(() =>
  import('@/features/cart-checkout').then((mod) => ({ default: mod.CheckoutPage }))
);
const OrderConfirmationPage = lazy(() =>
  import('@/features/cart-checkout').then((mod) => ({
    default: mod.OrderConfirmationPage,
  }))
);
const UnwrapPage = lazy(() =>
  import('@/features/unwrap').then((mod) => ({ default: mod.UnwrapPage }))
);
const ClaimGiftPage = lazy(() =>
  import('@/features/claims').then((mod) => ({ default: mod.ClaimGiftPage }))
);
const AccountPage = lazy(() =>
  import('@/features/account').then((mod) => ({ default: mod.AccountPage }))
);
const PlayPage = lazy(() =>
  import('@/features/play').then((mod) => ({ default: mod.PlayPage }))
);

/**
 * Strictly code-split Admin workspace chunk.
 * Storefront bundles load 0 KB of administrative code.
 */
const AdminShell = lazy(() =>
  import('@/features/admin/AdminRoutes').then((mod) => ({
    default: mod.AdminRoutes as ComponentType,
  }))
);

function RouteLoadingFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-6">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-44 w-full" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    </div>
  );
}

interface EditorialPlaceholderProps {
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel?: string;
  ctaTo?: string;
}

function EditorialRoutePlaceholder({
  eyebrow,
  title,
  description,
  ctaLabel = 'Explore Gift Finder',
  ctaTo = '/gift-finder',
}: EditorialPlaceholderProps) {
  return (
    <section className="mx-auto flex min-h-[calc(100dvh-12rem)] max-w-4xl items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full rounded-sm border border-hairline bg-surface p-6 text-center sm:p-10 space-y-4">
        <p className="text-xs font-medium uppercase tracking-widest text-brand">
          {eyebrow}
        </p>
        <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
          {title}
        </h1>
        <p className="mx-auto max-w-lg text-sm leading-relaxed text-muted">
          {description}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link to={ctaTo}>
            <Button variant="primary">{ctaLabel}</Button>
          </Link>
          <Link to="/shop">
            <Button variant="secondary">Browse Catalog</Button>
          </Link>
        </div>
      </div>
    </section>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route element={<StorefrontLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/shop" element={<ShopPage />} />
            <Route path="/collections/:slug" element={<CollectionPage />} />
            <Route path="/products/:slug" element={<ProductDetailPage />} />
            <Route path="/gift-finder" element={<GiftFinderPage />} />
            <Route path="/hampers/build" element={<HamperBuilderPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/orders/:id/confirmation" element={<OrderConfirmationPage />} />
            <Route path="/unwrap/:token" element={<UnwrapPage />} />
            <Route path="/claim/:token" element={<ClaimGiftPage />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/play" element={<PlayPage />} />
            <Route
              path="*"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Page Not Found"
                  title="Let’s Find the Right Gift Instead"
                  description="The page you requested could not be found. Start from our Gift Finder or browse our curated catalog."
                />
              }
            />
          </Route>

          <Route
            path="/admin/*"
            element={
              <Suspense fallback={<RouteLoadingFallback />}>
                <AdminShell />
              </Suspense>
            }
          />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
