import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface DraftPersonalization {
  recipient_name?: string;
  sender_name?: string;
  gift_message?: string;
  photo_storage_path?: string | null;
  photo_signed_url?: string | null;
  addon_ids?: string[];
  addon_titles?: string[];
  addon_total?: number;
  qr_video_enabled?: boolean;
  custom_fields?: Record<string, unknown>;
}

export interface StandardBagDraftItem {
  id: string;
  item_type: 'standard';
  product_id: string;
  product_title: string;
  product_slug: string;
  variant_id: string;
  variant_label: string;
  unit_price: number;
  quantity: number;
  image_url: string | null;
  personalization?: DraftPersonalization;
  line_total: number;
}

export interface HamperSlotItem {
  product_id: string;
  variant_id: string;
  title: string;
  price: number;
  image_url?: string | null;
}

export interface HamperFinishingTouches {
  ribbon_color: string;
  card_id: string | null;
  card_title?: string | null;
  personal_note: string;
  qr_video_enabled: boolean;
  addons_total?: number;
}

export interface CustomHamperBagDraftItem {
  id: string;
  item_type: 'custom_hamper';
  hamper_template_id: string;
  box_name: string;
  base_price: number;
  slot_items: HamperSlotItem[];
  finishing_touches: HamperFinishingTouches;
  bundle_discount_applied: number;
  final_calculated_price: number;
  quantity: number;
  image_url: string | null;
  line_total: number;
}

export type BagDraftItem = StandardBagDraftItem | CustomHamperBagDraftItem;

export type NewStandardBagDraftInput = Omit<StandardBagDraftItem, 'id' | 'line_total'>;
export type NewCustomHamperBagDraftInput = Omit<CustomHamperBagDraftItem, 'id' | 'line_total'>;
export type NewBagDraftInput = NewStandardBagDraftInput | NewCustomHamperBagDraftInput;

interface BagDraftState {
  items: BagDraftItem[];
  addItem: (input: NewBagDraftInput) => BagDraftItem;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearBag: () => void;
}

function generateDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `draft_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function computeLineTotal(item: NewBagDraftInput): number {
  if (item.item_type === 'custom_hamper') {
    return Math.round(item.final_calculated_price * item.quantity * 100) / 100;
  }
  const addonTotal = item.personalization?.addon_total ?? 0;
  return Math.round((item.unit_price + addonTotal) * item.quantity * 100) / 100;
}

export const useBagDraftStore = create<BagDraftState>()(
  persist(
    (set) => ({
      items: [],
      addItem: (input) => {
        const created: BagDraftItem = {
          ...input,
          id: generateDraftId(),
          line_total: computeLineTotal(input),
        } as BagDraftItem;
        set((state) => ({
          items: [...state.items, created],
        }));
        return created;
      },
      removeItem: (id) =>
        set((state) => ({
          items: state.items.filter((item) => item.id !== id),
        })),
      updateQuantity: (id, quantity) =>
        set((state) => {
          if (quantity <= 0) {
            return { items: state.items.filter((item) => item.id !== id) };
          }
          return {
            items: state.items.map((item) => {
              if (item.id !== id) return item;
              if (item.item_type === 'custom_hamper') {
                return {
                  ...item,
                  quantity,
                  line_total: Math.round(item.final_calculated_price * quantity * 100) / 100,
                };
              }
              const addonTotal = item.personalization?.addon_total ?? 0;
              return {
                ...item,
                quantity,
                line_total: Math.round((item.unit_price + addonTotal) * quantity * 100) / 100,
              };
            }),
          };
        }),
      clearBag: () => set({ items: [] }),
    }),
    {
      name: 'giftology_bag_draft',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
