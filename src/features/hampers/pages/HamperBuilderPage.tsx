import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Gift, PackageOpen, RefreshCw, RotateCcw } from 'lucide-react';
import { Button, Skeleton } from '@/design-system';
import { SeoHead } from '@/app/components/SeoHead';
import { useBagActions, useToast } from '@/app/providers';
import {
  fetchHamperStudioData,
  type HamperStudioData,
} from '@/services/hamperService';
import { HamperMobileSummaryBar } from '../components/HamperMobileSummaryBar';
import { HamperStepIndicator } from '../components/HamperStepIndicator';
import { StepBoxSelection } from '../components/StepBoxSelection';
import { StepCurationEngine } from '../components/StepCurationEngine';
import { StepFinishingTouches } from '../components/StepFinishingTouches';
import {
  calculateHamperTotals,
  customHamperPayloadSchema,
} from '../lib/hamperPricing';
import { useHamperBuilderStore } from '../store/hamperBuilderStore';

function HamperStudioSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-10 w-80 max-w-full" />
        <Skeleton className="h-4 w-[480px] max-w-full" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="aspect-[4/5] w-full" />
        <Skeleton className="aspect-[4/5] w-full" />
        <Skeleton className="aspect-[4/5] w-full" />
      </div>
    </div>
  );
}

export function HamperBuilderPage() {
  const { addDraftItem } = useBagActions();
  const { showToast } = useToast();

  const currentStep = useHamperBuilderStore((s) => s.currentStep);
  const selectedTemplate = useHamperBuilderStore((s) => s.selectedTemplate);
  const slotItems = useHamperBuilderStore((s) => s.slotItems);
  const ribbonColor = useHamperBuilderStore((s) => s.ribbonColor);
  const selectedCardId = useHamperBuilderStore((s) => s.selectedCardId);
  const selectedCardTitle = useHamperBuilderStore((s) => s.selectedCardTitle);
  const personalNote = useHamperBuilderStore((s) => s.personalNote);
  const qrVideoEnabled = useHamperBuilderStore((s) => s.qrVideoEnabled);

  const setStep = useHamperBuilderStore((s) => s.setStep);
  const selectTemplate = useHamperBuilderStore((s) => s.selectTemplate);
  const addSlotItem = useHamperBuilderStore((s) => s.addSlotItem);
  const removeSlotItem = useHamperBuilderStore((s) => s.removeSlotItem);
  const setFinishingTouches = useHamperBuilderStore((s) => s.setFinishingTouches);
  const resetDraft = useHamperBuilderStore((s) => s.resetDraft);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    data,
    isPending,
    isFetching,
    refetch,
  } = useQuery<HamperStudioData>({
    queryKey: ['hamper-studio-data'],
    queryFn: fetchHamperStudioData,
    staleTime: 1000 * 60 * 5,
  });

  const templates = data?.templates ?? [];
  const eligibleProducts = data?.products ?? [];
  const greetingCards = data?.greetingCards ?? [];
  const qrVideoCard = data?.qrVideoCard ?? null;

  // Keep persisted draft template synchronized with live active DB templates
  const activeTemplate = useMemo(() => {
    if (!selectedTemplate) return null;
    if (templates.length === 0) return selectedTemplate;
    return templates.find((t) => t.id === selectedTemplate.id) ?? null;
  }, [selectedTemplate, templates]);

  useEffect(() => {
    if (!data || data.isOfflineOrError) return;
    if (selectedTemplate && templates.length > 0 && !activeTemplate) {
      resetDraft();
    }
  }, [data, selectedTemplate, templates.length, activeTemplate, resetDraft]);

  // Ensure currentStep stays valid relative to draft state
  const effectiveStep = useMemo(() => {
    if (!activeTemplate) return 1;
    if (currentStep === 3 && slotItems.length < activeTemplate.min_items) {
      return 2;
    }
    return currentStep;
  }, [activeTemplate, currentStep, slotItems.length]);

  const selectedCard = useMemo(
    () => greetingCards.find((card) => card.id === selectedCardId) ?? null,
    [greetingCards, selectedCardId],
  );

  const addonsTotal = useMemo(() => {
    const cardPrice = selectedCard?.price ?? 0;
    const qrPrice = qrVideoEnabled ? (qrVideoCard?.price ?? 0) : 0;
    return cardPrice + qrPrice;
  }, [selectedCard, qrVideoEnabled, qrVideoCard]);

  const totals = useMemo(
    () =>
      calculateHamperTotals({
        basePrice: activeTemplate?.base_price ?? 0,
        slotItems,
        addonsTotal: effectiveStep === 3 ? addonsTotal : 0,
        templateMaxDiscountPct: activeTemplate?.bundle_discount_pct,
      }),
    [
      activeTemplate?.base_price,
      activeTemplate?.bundle_discount_pct,
      slotItems,
      effectiveStep,
      addonsTotal,
    ],
  );

  const canAccessStep2 = Boolean(activeTemplate);
  const canAccessStep3 = Boolean(
    activeTemplate && slotItems.length >= activeTemplate.min_items,
  );

  const handleAddSlotItem = (item: Parameters<typeof addSlotItem>[0]) => {
    const added = addSlotItem(item);
    if (!added && activeTemplate) {
      showToast({
        title: `All ${activeTemplate.max_items} box slots are filled`,
        description: 'Remove an item from the tray to swap in another keepsake.',
        variant: 'default',
      });
    }
  };

  const handleSubmitToBag = () => {
    if (!activeTemplate) {
      setStep(1);
      return;
    }

    if (slotItems.length < activeTemplate.min_items) {
      setValidationError(
        `Please select at least ${activeTemplate.min_items} gifts before adding this hamper to your bag.`,
      );
      setStep(2);
      return;
    }

    setIsSubmitting(true);
    setValidationError(null);

    try {
      const candidate = {
        item_type: 'custom_hamper' as const,
        hamper_template_id: activeTemplate.id,
        box_name: activeTemplate.title,
        base_price: activeTemplate.base_price,
        slot_items: slotItems,
        finishing_touches: {
          ribbon_color: ribbonColor,
          card_id: selectedCard?.id ?? null,
          card_title: selectedCard?.title ?? null,
          personal_note: personalNote.trim(),
          qr_video_enabled: qrVideoEnabled,
          addons_total: addonsTotal,
        },
        bundle_discount_applied: totals.discountRate,
        final_calculated_price: totals.finalPrice,
      };

      const parsed = customHamperPayloadSchema.safeParse(candidate);
      if (!parsed.success) {
        const firstIssue =
          parsed.error.issues[0]?.message ??
          'Please check your hamper selections and try again.';
        setValidationError(firstIssue);
        showToast({
          title: 'Could not validate custom hamper',
          description: firstIssue,
          variant: 'error',
        });
        return;
      }

      addDraftItem(
        {
          ...parsed.data,
          quantity: 1,
          image_url: activeTemplate.box_image_url || null,
        },
        {
          openDrawer: true,
          toastTitle: `${activeTemplate.title} added to your gift bag`,
        },
      );

      resetDraft();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isPending) {
    return <HamperStudioSkeleton />;
  }

  // Graceful unseeded / offline DB state — zero dummy product arrays
  if (templates.length === 0) {
    return (
      <section className="mx-auto flex min-h-dvh-safe max-w-3xl items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full rounded-sm border border-hairline bg-surface p-6 text-center sm:p-10 space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-subtle text-brand">
            <PackageOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-widest text-brand">
              Build Your Own Hamper Studio
            </p>
            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
              {data?.isOfflineOrError
                ? 'Hamper Studio Is Temporarily Unavailable'
                : 'Keepsake Boxes Are Being Prepared'}
            </h1>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
              {data?.isOfflineOrError
                ? 'We could not reach the catalog right now. Please retry in a moment or browse our curated gifts.'
                : 'No active keepsake boxes are published in the catalog yet. Check back shortly or explore our ready-to-gift collection.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Button
              variant="primary"
              isLoading={isFetching}
              onClick={() => void refetch()}
            >
              <span className="inline-flex items-center gap-2">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Retry Studio</span>
              </span>
            </Button>
            <Link to="/gift-finder">
              <Button variant="secondary">Launch Gift Finder</Button>
            </Link>
            <Link to="/shop">
              <Button variant="subtle">Browse All Gifts</Button>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="min-h-dvh-safe bg-canvas pb-28 lg:pb-14">
      <SeoHead
        title="Build Your Own Custom Gift Hamper Studio — Giftology"
        description="Choose a rigid keepsake box, curate 3 to 5 thoughtful gifts with live bundle savings, and finish with satin ribbon and QR video greetings."
        pathname="/hampers/build"
      />
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {/* Studio Masthead */}
        <header className="flex flex-col gap-4 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-brand">
              <Gift className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bespoke Hamper Studio</span>
            </div>
            <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
              Build Your Own Hamper
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted">
              Pair a handcrafted keepsake box with curated gifts, silk ribbons, and an optional post-checkout QR video greeting.
            </p>
          </div>

          {(activeTemplate || slotItems.length > 0) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setValidationError(null);
                resetDraft();
              }}
              className="self-start sm:self-auto text-muted"
            >
              <span className="inline-flex items-center gap-1.5">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Start Fresh</span>
              </span>
            </Button>
          )}
        </header>

        {/* 3-Step Indicator */}
        <HamperStepIndicator
          currentStep={effectiveStep}
          canAccessStep2={canAccessStep2}
          canAccessStep3={canAccessStep3}
          onSelectStep={(step) => {
            setValidationError(null);
            setStep(step);
          }}
        />

        {/* Active Step Workspace */}
        {effectiveStep === 1 && (
          <StepBoxSelection
            templates={templates}
            selectedTemplateId={activeTemplate?.id ?? null}
            onSelectTemplate={(template) => {
              setValidationError(null);
              selectTemplate(template);
            }}
            onContinue={() => setStep(2)}
          />
        )}

        {effectiveStep === 2 && activeTemplate && (
          <StepCurationEngine
            template={activeTemplate}
            products={eligibleProducts}
            slotItems={slotItems}
            onAddSlotItem={handleAddSlotItem}
            onRemoveSlotItem={removeSlotItem}
            onBack={() => setStep(1)}
            onContinue={() => setStep(3)}
          />
        )}

        {effectiveStep === 3 && activeTemplate && (
          <StepFinishingTouches
            template={activeTemplate}
            slotItems={slotItems}
            greetingCards={greetingCards}
            qrVideoCard={qrVideoCard}
            finishingTouches={{
              ribbonColor,
              selectedCardId,
              selectedCardTitle,
              personalNote,
              qrVideoEnabled,
            }}
            validationError={validationError}
            isSubmitting={isSubmitting}
            onUpdateFinishingTouches={(touches) => {
              setValidationError(null);
              setFinishingTouches(touches);
            }}
            onBack={() => setStep(2)}
            onSubmitToBag={handleSubmitToBag}
          />
        )}
      </div>

      {/* Mobile Safe-Bottom Summary Bar */}
      <HamperMobileSummaryBar
        currentStep={effectiveStep}
        selectedTemplate={activeTemplate}
        slotItems={slotItems}
        totals={totals}
        canProceedFromStep2={canAccessStep3}
        isSubmitting={isSubmitting}
        onBack={() => setStep(effectiveStep === 3 ? 2 : 1)}
        onContinue={() => setStep(effectiveStep === 1 ? 2 : 3)}
        onSubmitToBag={handleSubmitToBag}
      />
    </div>
  );
}
