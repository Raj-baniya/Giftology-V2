import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { HamperSlotItem } from '@/features/cart-checkout';
import type { HamperTemplate } from '@/services/hamperService';

export type HamperBuilderStep = 1 | 2 | 3;

export interface FinishingTouchesDraft {
  ribbonColor: string;
  selectedCardId: string | null;
  selectedCardTitle: string | null;
  personalNote: string;
  qrVideoEnabled: boolean;
}

export interface HamperBuilderState extends FinishingTouchesDraft {
  currentStep: HamperBuilderStep;
  selectedTemplate: HamperTemplate | null;
  slotItems: HamperSlotItem[];
  setStep: (step: HamperBuilderStep) => void;
  selectTemplate: (template: HamperTemplate) => void;
  addSlotItem: (item: HamperSlotItem) => boolean;
  removeSlotItem: (slotIndexOrProductId: number | string) => void;
  setFinishingTouches: (touches: Partial<FinishingTouchesDraft>) => void;
  resetDraft: () => void;
}

const DEFAULT_DRAFT_VALUES: {
  currentStep: HamperBuilderStep;
  selectedTemplate: HamperTemplate | null;
  slotItems: HamperSlotItem[];
  ribbonColor: string;
  selectedCardId: string | null;
  selectedCardTitle: string | null;
  personalNote: string;
  qrVideoEnabled: boolean;
} = {
  currentStep: 1,
  selectedTemplate: null,
  slotItems: [],
  ribbonColor: 'Eucalyptus Green',
  selectedCardId: null,
  selectedCardTitle: null,
  personalNote: '',
  qrVideoEnabled: false,
};

const memoryFallbackStorage = new Map<string, string>();

const safeSessionStorage: StateStorage = {
  getItem: (name) => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(name);
    }
    return memoryFallbackStorage.get(name) ?? null;
  },
  setItem: (name, value) => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(name, value);
      return;
    }
    memoryFallbackStorage.set(name, value);
  },
  removeItem: (name) => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(name);
      return;
    }
    memoryFallbackStorage.delete(name);
  },
};

export const useHamperBuilderStore = create<HamperBuilderState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_DRAFT_VALUES,

      setStep: (step) => set({ currentStep: step }),

      selectTemplate: (template) =>
        set((state) => {
          const maxItems = Math.max(1, template.max_items);
          const trimmedSlots =
            state.slotItems.length > maxItems
              ? state.slotItems.slice(0, maxItems)
              : state.slotItems;

          return {
            selectedTemplate: template,
            slotItems: trimmedSlots,
          };
        }),

      addSlotItem: (item) => {
        const { selectedTemplate, slotItems } = get();
        if (!selectedTemplate) {
          return false;
        }
        const maxItems = Math.max(1, selectedTemplate.max_items);
        if (slotItems.length >= maxItems) {
          return false;
        }
        set({
          slotItems: [...slotItems, item],
        });
        return true;
      },

      removeSlotItem: (slotIndexOrProductId) =>
        set((state) => {
          if (typeof slotIndexOrProductId === 'number') {
            return {
              slotItems: state.slotItems.filter((_, idx) => idx !== slotIndexOrProductId),
            };
          }

          const targetIdx = [...state.slotItems]
            .reverse()
            .findIndex(
              (slot) =>
                slot.product_id === slotIndexOrProductId ||
                slot.variant_id === slotIndexOrProductId,
            );

          if (targetIdx === -1) {
            return state;
          }

          const actualIndex = state.slotItems.length - 1 - targetIdx;
          return {
            slotItems: state.slotItems.filter((_, idx) => idx !== actualIndex),
          };
        }),

      setFinishingTouches: (touches) =>
        set((state) => ({
          ribbonColor: touches.ribbonColor ?? state.ribbonColor,
          selectedCardId:
            touches.selectedCardId !== undefined
              ? touches.selectedCardId
              : state.selectedCardId,
          selectedCardTitle:
            touches.selectedCardTitle !== undefined
              ? touches.selectedCardTitle
              : state.selectedCardTitle,
          personalNote:
            touches.personalNote !== undefined
              ? touches.personalNote.slice(0, 500)
              : state.personalNote,
          qrVideoEnabled:
            touches.qrVideoEnabled !== undefined
              ? touches.qrVideoEnabled
              : state.qrVideoEnabled,
        })),

      resetDraft: () => set({ ...DEFAULT_DRAFT_VALUES }),
    }),
    {
      name: 'giftology_hamper_builder_draft',
      storage: createJSONStorage(() => safeSessionStorage),
    },
  ),
);
