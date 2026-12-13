import { useQuery } from '@tanstack/react-query';
import { fetchHomePageData } from '@/services/homeService';
import { HeroConciergeSection } from '../components/HeroConciergeSection';
import { RealMomentGridSection } from '../components/RealMomentGridSection';
import { GiftFinderSpotlightSection } from '../components/GiftFinderSpotlightSection';
import { PersonalizationUnwrapShowcase } from '../components/PersonalizationUnwrapShowcase';
import { HamperStudioBanner } from '../components/HamperStudioBanner';
import { CollectionsShowcaseSection } from '../components/CollectionsShowcaseSection';
import { VerifiedReviewsSection } from '../components/VerifiedReviewsSection';

export function HomePage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['home-page-data'],
    queryFn: fetchHomePageData,
    staleTime: 2 * 60_000,
  });

  const recipientTags = data?.recipientTags ?? [];
  const occasionTags = data?.occasionTags ?? [];
  const collections = data?.collections ?? [];
  const featuredProducts = data?.featuredProducts ?? [];
  const verifiedReviews = data?.verifiedReviews ?? [];

  const firstCollection = collections[0];
  const heroVisualUrl =
    firstCollection?.bannerUrl ??
    firstCollection?.products[0]?.primaryImageUrl ??
    featuredProducts[0]?.primaryImageUrl ??
    null;
  const heroVisualAlt =
    firstCollection?.title ?? featuredProducts[0]?.title ?? null;

  return (
    <div className="bg-canvas text-ink">
      {/* 1. Gifting Concierge Hero + Quick Gift Bar */}
      <HeroConciergeSection
        recipientTags={recipientTags}
        occasionTags={occasionTags}
        heroVisualUrl={heroVisualUrl}
        heroVisualAlt={heroVisualAlt}
      />

      {/* 2. Shop by Real Moment (Asymmetric Lookbook Grid) */}
      <RealMomentGridSection />

      {/* 3. Interactive Gift Finder Spotlight */}
      <GiftFinderSpotlightSection />

      {/* 4. Personalization & QR Video Unwrap Showcase */}
      <PersonalizationUnwrapShowcase />

      {/* 5. Build Your Own Hamper Studio Banner */}
      <HamperStudioBanner />

      {/* 6. Curated & Seasonal Collections */}
      <CollectionsShowcaseSection
        collections={collections}
        featuredProducts={featuredProducts}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => {
          void refetch();
        }}
      />

      {/* 7. Context-Rich Verified Reviews */}
      <VerifiedReviewsSection
        reviews={verifiedReviews}
        isLoading={isLoading}
      />
    </div>
  );
}
