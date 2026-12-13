import { createContext, useContext } from 'react';
import type {
  BagDraftItem,
  NewBagDraftInput,
} from '@/features/cart-checkout/store/bagDraftStore';

export interface CartDrawerContextValue {
  isOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  itemCount: number;
  subtotal: number;
  items: BagDraftItem[];
  setItemCount: (count: number) => void;
  addDraftItem: (
    input: NewBagDraftInput,
    options?: { openDrawer?: boolean; toastTitle?: string },
  ) => BagDraftItem;
  removeDraftItem: (id: string) => void;
  updateDraftQuantity: (id: string, quantity: number) => void;
  clearDraftBag: () => void;
}

export const CartDrawerContext = createContext<CartDrawerContextValue | null>(null);

export function useCartDrawer(): CartDrawerContextValue {
  const context = useContext(CartDrawerContext);
  if (!context) {
    throw new Error('useCartDrawer must be used within a CartDrawerProvider');
  }
  return context;
}

export function useBagActions() {
  const {
    addDraftItem,
    removeDraftItem,
    updateDraftQuantity,
    clearDraftBag,
    items,
    itemCount,
    subtotal,
    openDrawer,
  } = useCartDrawer();

  return {
    addDraftItem,
    removeDraftItem,
    updateDraftQuantity,
    clearDraftBag,
    items,
    itemCount,
    subtotal,
    openDrawer,
  };
}
