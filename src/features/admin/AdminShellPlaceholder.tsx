import { Link } from 'react-router-dom';
import { Button } from '@/design-system';

export function AdminShellPlaceholder() {
  return (
    <main className="min-h-dvh-safe bg-canvas text-ink flex items-center justify-center p-6">
      <div className="max-w-md rounded-sm border border-hairline bg-surface p-8 text-center space-y-3">
        <p className="text-xs font-medium uppercase tracking-widest text-muted">
          Giftology Operations
        </p>
        <h1 className="font-serif text-2xl font-medium text-ink">
          Admin Control Center
        </h1>
        <p className="text-sm leading-relaxed text-muted">
          Code-split backoffice workspace is isolated and scheduled for Phase 5A.
        </p>
        <div className="pt-2">
          <Link to="/">
            <Button variant="secondary">Return to Storefront</Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
