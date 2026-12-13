import type { ReactNode } from 'react';
import { QueryClientProvider } from './QueryClientProvider';
import { ToastProvider } from './ToastProvider';
import { AuthProvider } from './AuthProvider';
import { PincodeProvider } from './PincodeProvider';
import { CartDrawerProvider } from './CartDrawerProvider';
import { SupportDrawerProvider } from './SupportDrawerProvider';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider>
      <ToastProvider>
        <AuthProvider>
          <PincodeProvider>
            <CartDrawerProvider>
              <SupportDrawerProvider>{children}</SupportDrawerProvider>
            </CartDrawerProvider>
          </PincodeProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
