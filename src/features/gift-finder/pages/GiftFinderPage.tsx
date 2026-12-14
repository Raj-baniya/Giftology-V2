import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowRight, Compass, RefreshCw } from 'lucide-react';
import { Button, Skeleton } from '@/design-system';
import { SeoHead } from '@/app/components/SeoHead';
import {
  fetchGiftFinderTags,
  fetchGiftRecommendations,
  type GiftRecommendation,
} from '@/services/giftFinderService';
import { GiftRecommendationCard } from '../components/GiftRecommendationCard';
import { PreferencesEditorSheet } from '../components/PreferencesEditorSheet';
import { ResultsSummaryBar } from '../components/ResultsSummaryBar';
import { WizardProgressHeader } from '../components/WizardProgressHeader';
import { WizardStepView } from '../components/WizardStepView';
import {
  hasGiftFinderCriteria,
  parseGiftFinderSearchParams,
  serializeGiftFinderSearchParams,
  type GiftFinderCriteria,
} from '../lib/giftFinderUrl';

const TOTAL_STEPS = 5;
const PAGE_SIZE = 12;

const STEP_LABELS = [
  'Recipient',
  'Occasion',
  'Personality & Interests',
  'Budget Band',
  'Delivery Urgency',
] as const;

export function GiftFinderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const criteria = useMemo(
    () => parseGiftFinderSearchParams(searchParams),
    [searchParams],
  );

  const internalNavRef = useRef(false);
  const [viewMode, setViewMode] = useState<'wizard' | 'results'>(() =>
    hasGiftFinderCriteria(criteria) ? 'results' : 'wizard',
  );
  const [currentStep, setCurrentStep] = useState(0);
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  // Sync viewMode if URL params change from external navigation (e.g. SearchOverlay or Homepage Quick Gift Bar)
  useEffect(() => {
    if (internalNavRef.current) {
      internalNavRef.current = false;
      return;
    }
    if (hasGiftFinderCriteria(criteria)) {
      setViewMode('results');
    }
  }, [criteria]);

  function commitCriteria(next: GiftFinderCriteria) {
    internalNavRef.current = true;
    setSearchParams(serializeGiftFinderSearchParams(next));
  }

  function enterResults(nextCriteria?: GiftFinderCriteria) {
    const resolved = nextCriteria ?? { ...criteria, showResults: true };
    commitCriteria({ ...resolved, showResults: true });
    setViewMode('results');
  }

  function restartWizard() {
    internalNavRef.current = true;
    setSearchParams(new URLSearchParams());
    setCurrentStep(0);
    setViewMode('wizard');
  }

  const tagsQuery = useQuery({
    queryKey: ['gift-finder-tags'],
    queryFn: fetchGiftFinderTags,
    staleTime: 5 * 60_000,
  });

  const recommendationsQuery = useInfiniteQuery({
    queryKey: [
      'gift-finder-recommendations',
      criteria.recipient,
      criteria.occasion,
      criteria.interests.join(','),
      criteria.minPrice,
      criteria.maxPrice,
      criteria.urgencyDays,
    ],
    initialPageParam: 0,
    enabled: viewMode === 'results',
    queryFn: ({ pageParam }) =>
      fetchGiftRecommendations({
        recipientSlug: criteria.recipient,
        occasionSlug: criteria.occasion,
        interestSlugs: criteria.interests,
        minPrice: criteria.minPrice,
        maxPrice: criteria.maxPrice,
        urgencyDays: criteria.urgencyDays,
        limit: PAGE_SIZE,
        offset: pageParam,
      }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === PAGE_SIZE ? allPages.length * PAGE_SIZE : undefined,
    staleTime: 60_000,
  });

  const recommendations = useMemo(() => {
    const pages = recommendationsQuery.data?.pages ?? [];
    const seen = new Set<string>();
    const items: GiftRecommendation[] = [];

    for (const page of pages) {
      for (const item of page) {
        if (!seen.has(item.product_id)) {
          seen.add(item.product_id);
          items.push(item);
        }
      }
    }
    return items;
  }, [recommendationsQuery.data]);

  function handleAdvanceStep() {
    if (currentStep < TOTAL_STEPS - 1) {
      setCurrentStep((prev) => prev + 1);
    } else {
      enterResults();
    }
  }

  function handleBackStep() {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    }
  }

  if (viewMode === 'wizard') {
    return (
      <main className="min-h-dvh-safe bg-canvas text-ink safe-bottom">
        <SeoHead
          title="20-Second Gift Finder Concierge — Giftology"
          description="Answer 5 quick questions about your recipient, occasion, interests, budget, and delivery date to get tailored Giftology gift picks."
          pathname="/gift-finder"
        />
        <div className="mx-auto flex min-h-dvh-safe w-full max-w-2xl flex-col justify-between px-4 py-6 sm:px-6 sm:py-10">
          <div className="space-y-8">
            <WizardProgressHeader
              currentStep={currentStep}
              totalSteps={TOTAL_STEPS}
              stepLabel={STEP_LABELS[currentStep] ?? 'Preferences'}
              canGoBack={currentStep > 0}
              onBack={handleBackStep}
              onSkip={handleAdvanceStep}
              onJumpToResults={() => enterResults()}
            />

            <WizardStepView
              stepIndex={currentStep}
              criteria={criteria}
              tagGroups={tagsQuery.data}
              isLoadingTags={tagsQuery.isLoading}
              onSelectRecipient={(slug) => {
                const next = { ...criteria, recipient: slug };
                commitCriteria(next);
                if (slug !== null) {
                  setCurrentStep(1);
                }
              }}
              onSelectOccasion={(slug) => {
                const next = { ...criteria, occasion: slug };
                commitCriteria(next);
                if (slug !== null) {
                  setCurrentStep(2);
                }
              }}
              onToggleInterest={(slug) => {
                const exists = criteria.interests.includes(slug);
                const nextInterests = exists
                  ? criteria.interests.filter((item) => item !== slug)
                  : [...criteria.interests, slug];
                commitCriteria({ ...criteria, interests: nextInterests });
              }}
              onSelectBudget={(minPrice, maxPrice) => {
                const next = { ...criteria, minPrice, maxPrice };
                commitCriteria(next);
                if (minPrice !== null || maxPrice !== null) {
                  setCurrentStep(4);
                }
              }}
              onSelectUrgency={(urgencyDays) => {
                const next: GiftFinderCriteria = {
                  ...criteria,
                  urgencyDays,
                  showResults: true,
                };
                enterResults(next);
              }}
              onContinue={handleAdvanceStep}
            />
          </div>

          <footer className="mt-10 border-t border-hairline pt-4 text-center sm:text-left">
            <p className="text-xs text-muted">
              Every selection updates your shareable URL in real time so you can bookmark or send your shortlist.
            </p>
          </footer>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh-safe bg-canvas text-ink safe-bottom">
      <SeoHead
        title="Personalized Gift Recommendations — Giftology Gift Finder"
        description="Handpicked gifts tailored to your recipient, occasion, INR budget, and Indian delivery timeline."
        pathname="/gift-finder"
        search={searchParams.toString()}
      />
      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <ResultsSummaryBar
          criteria={criteria}
          resultCount={recommendations.length}
          isLoading={recommendationsQuery.isLoading}
          onUpdateCriteria={(next) => commitCriteria({ ...next, showResults: true })}
          onOpenEditor={() => setIsEditorOpen(true)}
          onRestartWizard={restartWizard}
        />

        {/* Loading Skeleton Grid */}
        {recommendationsQuery.isLoading && (
          <section
            aria-busy="true"
            aria-label="Loading gift recommendations"
            className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4"
          >
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="space-y-2.5">
                <Skeleton className="aspect-[4/5] w-full" />
                <Skeleton className="h-5 w-4/5" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
              </div>
            ))}
          </section>
        )}

        {/* Error Recovery */}
        {!recommendationsQuery.isLoading && recommendationsQuery.isError && (
          <section className="rounded-sm border border-hairline bg-surface p-6 text-center sm:p-10 space-y-4">
            <p className="font-serif text-xl font-medium text-ink">
              We had trouble reaching our gift catalog
            </p>
            <p className="mx-auto max-w-md text-sm text-muted">
              Please try again in a moment, or adjust your preferences to explore other curated keepsakes.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button
                variant="primary"
                onClick={() => recommendationsQuery.refetch()}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Try Again</span>
              </Button>
              <Button variant="secondary" onClick={() => setIsEditorOpen(true)}>
                Edit Preferences
              </Button>
            </div>
          </section>
        )}

        {/* Matched Recommendations Grid */}
        {!recommendationsQuery.isLoading &&
          !recommendationsQuery.isError &&
          recommendations.length > 0 && (
            <section aria-label="Matched gift recommendations" className="space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                {recommendations.map((item) => (
                  <GiftRecommendationCard key={item.product_id} item={item} />
                ))}
              </div>

              {recommendationsQuery.hasNextPage && (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="secondary"
                    size="lg"
                    isLoading={recommendationsQuery.isFetchingNextPage}
                    onClick={() => recommendationsQuery.fetchNextPage()}
                  >
                    Load More Recommendations
                  </Button>
                </div>
              )}
            </section>
          )}

        {/* Graceful Empty State (Unseeded DB or Strict Filter Mix) */}
        {!recommendationsQuery.isLoading &&
          !recommendationsQuery.isError &&
          recommendations.length === 0 && (
            <section
              aria-label="No recommendations found"
              className="rounded-sm border border-hairline bg-surface p-6 text-center sm:p-10 space-y-4"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
                <Compass className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-2xl font-medium text-ink">
                  No exact gifts matched that combination yet
                </h2>
                <p className="mx-auto max-w-lg text-sm leading-relaxed text-muted">
                  Try widening your budget band, removing an urgency constraint, or clearing the recipient filter to see more thoughtfully crafted options.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button variant="primary" onClick={() => setIsEditorOpen(true)}>
                  Adjust Preferences
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    commitCriteria({
                      recipient: null,
                      occasion: null,
                      interests: [],
                      minPrice: null,
                      maxPrice: null,
                      urgencyDays: null,
                      q: null,
                      showResults: true,
                    })
                  }
                >
                  Clear All Filters
                </Button>
                <Link
                  to="/shop"
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3 text-sm font-medium text-brand hover:underline"
                >
                  <span>Browse All Gifts</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </section>
          )}
      </div>

      <PreferencesEditorSheet
        isOpen={isEditorOpen}
        onClose={() => setIsEditorOpen(false)}
        criteria={criteria}
        tagGroups={tagsQuery.data}
        onApply={(next) => commitCriteria(next)}
        onRestartWizard={restartWizard}
      />
    </main>
  );
}
