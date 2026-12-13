import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
});

function BootstrapPlaceholder() {
  return (
    <main className="min-h-[100dvh] bg-canvas text-ink flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-2">
        <p className="text-xs uppercase tracking-widest text-muted">Giftology 2.0</p>
        <h1 className="text-2xl font-semibold">Foundation Initialized</h1>
        <p className="text-sm text-muted">
          Phase 1 workspace and database schema ready. UI pages begin in Phase 2.
        </p>
      </div>
    </main>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<BootstrapPlaceholder />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
