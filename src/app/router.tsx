import { lazy, Suspense, type ComponentType } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Button, Skeleton } from '@/design-system';
import { StorefrontLayout } from '@/app/layouts/StorefrontLayout';
import { SearchPage } from '@/features/catalog/pages/SearchPage';

/**
 * Strictly code-split Admin workspace chunk.
 * Storefront bundles load 0 KB of administrative code.
 */
const AdminShell = lazy(() =>
  import('@/features/admin').then((mod) => ({
    default: mod.AdminShell as ComponentType,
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
            <Route
              path="/"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Giftology 2.0 · Editorial Storefront"
                  title="Make Every Moment Gift-Worthy"
                  description="Phase 2 navigation shell, live IST delivery SLA engine, and intent search foundations are active. Editorial lookbooks and curated catalog arrive in Phase 3."
                />
              }
            />
            <Route
              path="/shop"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Curated Catalog"
                  title="All Gifts & Occasions"
                  description="Faceted gifting filters, budget tiers, and always-available keepsakes connect in Phase 3."
                />
              }
            />
            <Route
              path="/collections/:slug"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Curated Collection"
                  title="Editorial Collection Lookbook"
                  description="Collection storytelling and curated assortments connect to Supabase collections in Phase 3."
                />
              }
            />
            <Route
              path="/products/:slug"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Product Detail & Personalization"
                  title="Crafted Keepsake Studio"
                  description="Gift-box presentation slides, live dispatch cutoff badges, and engraving previews launch in Phase 3."
                />
              }
            />
            <Route
              path="/gift-finder"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="5-Step Discovery"
                  title="Interactive Gift Finder"
                  description="Conversational recipient, occasion, personality, and budget matching launches in Phase 3."
                  ctaLabel="Browse All Gifts"
                  ctaTo="/shop"
                />
              }
            />
            <Route
              path="/hampers/build"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="BYOH Studio"
                  title="Build Your Own Hamper"
                  description="Interactive keepsake box selection, tray constraints, and live bundle pricing launch in Phase 3."
                />
              }
            />
            <Route path="/search" element={<SearchPage />} />
            <Route
              path="/checkout"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Gifting Checkout"
                  title="Guest-First Gift Checkout"
                  description="Recipient delivery options, addressless WhatsApp gifting, and Razorpay verification arrive in Phase 4."
                />
              }
            />
            <Route
              path="/orders/:id/confirmation"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Order Confirmed"
                  title="Your Gift Is Being Crafted"
                  description="Order confirmation, QR Digital Unwrap studio, and claim link sharing arrive in Phase 4."
                />
              }
            />
            <Route
              path="/unwrap/:token"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Digital Unwrap"
                  title="Someone Sent You a Moment"
                  description="Animated QR greeting card reveal and 1-tap thank-you note launch in Phase 4."
                />
              }
            />
            <Route
              path="/claim/:token"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Addressless Gift Claim"
                  title="Accept Your Gift"
                  description="Zero-price recipient address capture and delivery date scheduling launch in Phase 4."
                />
              }
            />
            <Route
              path="/account"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Account & Gifting Calendar"
                  title="Your Giftology Hub"
                  description="Saved wishlists, order history, loyalty points, and occasion reminders arrive in Phase 4."
                />
              }
            />
            <Route
              path="/play"
              element={
                <EditorialRoutePlaceholder
                  eyebrow="Giftology Play"
                  title="Play & Rewards Lounge"
                  description="Shoppable gifting stories, daily check-ins, and loyalty points launch in Phase 4."
                />
              }
            />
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
