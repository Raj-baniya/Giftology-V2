import { Link } from 'react-router-dom';
import { ArrowRight, Box, Layers, Ribbon } from 'lucide-react';
import { Badge, Button } from '@/design-system';

const HAMPER_STEPS = [
  {
    step: '01',
    title: 'Choose Keepsake Box',
    detail: 'Matte Noir, Rustic Wood, or Pastel Botanical chest sized for 3–5 gifts.',
    icon: Box,
  },
  {
    step: '02',
    title: 'Curate 3–5 Gifts',
    detail: 'Fill live box slots and unlock 5% to 15% tiered bundle savings.',
    icon: Layers,
  },
  {
    step: '03',
    title: 'Ribbon & QR Card',
    detail: 'Finish with silk ribbon hues, a personal note & QR video greeting.',
    icon: Ribbon,
  },
] as const;

export function HamperStudioBanner() {
  return (
    <section
      aria-labelledby="hamper-studio-heading"
      className="border-b border-hairline bg-surface"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="rounded-sm border border-hairline bg-canvas p-6 sm:p-8 lg:p-10 space-y-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2.5">
              <Badge variant="brand">Build Your Own Hamper Studio</Badge>
              <h2
                id="hamper-studio-heading"
                className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl lg:text-4xl"
              >
                Compose a custom keepsake hamper in three calm steps.
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
                Pick your chest, pair 3 to 5 thoughtful gifts from across our studio, and watch
                your bundle discount update live before you check out.
              </p>
            </div>

            <Link to="/hampers/build" className="shrink-0">
              <Button variant="primary" size="lg" className="w-full sm:w-auto">
                <span>Open Hamper Studio</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {HAMPER_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-sm border border-hairline bg-surface p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-widest text-brand tabular-nums">
                      Step {item.step}
                    </span>
                    <Icon className="h-4 w-4 text-muted" aria-hidden="true" />
                  </div>
                  <h3 className="font-serif text-lg font-medium text-ink">{item.title}</h3>
                  <p className="text-xs leading-relaxed text-muted sm:text-sm">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
