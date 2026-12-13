import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { MapPin, Check, Clock } from 'lucide-react';
import { Badge, BottomSheet, Button, Input, Modal } from '@/design-system';
import {
  computePincodeSla,
  DEFAULT_PINCODE,
  isValidIndianPincode,
  type PincodeSlaResult,
} from '@/lib/pincodeSla';
import {
  fetchUserPincode,
  getStoredPincode,
  saveStoredPincode,
  syncUserPincode,
} from '@/services/pincodeService';
import { useAuth } from './AuthProvider';
import { useToast } from './ToastProvider';

export interface PincodeContextValue {
  pincode: string;
  sla: PincodeSlaResult;
  isSwitcherOpen: boolean;
  openSwitcher: () => void;
  closeSwitcher: () => void;
  setPincode: (nextPin: string) => Promise<boolean>;
}

const PincodeContext = createContext<PincodeContextValue | null>(null);

const QUICK_METRO_PRESETS = [
  { pincode: '400063', label: 'Mumbai · 400063' },
  { pincode: '560001', label: 'Bengaluru · 560001' },
  { pincode: '110001', label: 'New Delhi · 110001' },
  { pincode: '411001', label: 'Pune · 411001' },
  { pincode: '500001', label: 'Hyderabad · 500001' },
];

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const handleChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
    };
    setIsMobile(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  return isMobile;
}

export function PincodeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isMobile = useIsMobileViewport();

  const [pincode, setPincodeState] = useState<string>(
    () => getStoredPincode() ?? DEFAULT_PINCODE
  );
  const [now, setNow] = useState<Date>(() => new Date());
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);

  // Switcher form state
  const [draftPin, setDraftPin] = useState<string>(pincode);
  const [inputError, setInputError] = useState<string | undefined>(undefined);

  // Live 1-second tick for IST dispatch countdown timers
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  // Hydrate from authenticated profile if local storage has no saved pincode yet
  useEffect(() => {
    let active = true;
    const userId = user?.id;
    if (!userId) return;

    async function hydrateFromProfile(uid: string) {
      const localPin = getStoredPincode();
      if (localPin) {
        await syncUserPincode(uid, localPin);
        return;
      }
      const remotePin = await fetchUserPincode(uid);
      if (active && remotePin) {
        setPincodeState(remotePin);
        saveStoredPincode(remotePin);
      }
    }

    void hydrateFromProfile(userId);
    return () => {
      active = false;
    };
  }, [user?.id]);

  const sla = useMemo(() => computePincodeSla(pincode, now), [pincode, now]);

  const openSwitcher = useCallback(() => {
    setDraftPin(pincode);
    setInputError(undefined);
    setIsSwitcherOpen(true);
  }, [pincode]);

  const closeSwitcher = useCallback(() => {
    setIsSwitcherOpen(false);
    setInputError(undefined);
  }, []);

  const applyPincode = useCallback(
    async (nextPin: string): Promise<boolean> => {
      const cleaned = nextPin.replace(/\D/g, '').slice(0, 6);
      if (!isValidIndianPincode(cleaned)) {
        setInputError('Please enter a valid 6-digit Indian pincode.');
        return false;
      }

      setPincodeState(cleaned);
      saveStoredPincode(cleaned);
      setInputError(undefined);
      setIsSwitcherOpen(false);

      if (user?.id) {
        void syncUserPincode(user.id, cleaned);
      }

      const nextSla = computePincodeSla(cleaned, new Date());
      showToast({
        title: `Delivering to ${cleaned} (${nextSla.cityHint})`,
        description: `${nextSla.tierLabel} · ${nextSla.dispatchTargetLabel}`,
        variant: 'success',
      });

      return true;
    },
    [showToast, user?.id]
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void applyPincode(draftPin);
  };

  const previewSla = useMemo(() => {
    if (!isValidIndianPincode(draftPin)) return null;
    return computePincodeSla(draftPin, now);
  }, [draftPin, now]);

  const switcherBody = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm text-muted">
          Check live dispatch cutoffs and guaranteed gift delivery timelines for your recipient’s area.
        </p>
      </div>

      <Input
        label="6-Digit Indian Pincode"
        name="pincode"
        type="text"
        inputMode="numeric"
        autoComplete="postal-code"
        maxLength={6}
        placeholder="e.g. 400063"
        value={draftPin}
        error={inputError}
        onChange={(event) => {
          const digitsOnly = event.target.value.replace(/\D/g, '').slice(0, 6);
          setDraftPin(digitsOnly);
          if (inputError) setInputError(undefined);
        }}
      />

      {previewSla && (
        <div className="rounded-sm border border-hairline bg-subtle/60 p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink">
              <MapPin className="h-4 w-4 text-brand" aria-hidden="true" />
              {previewSla.cityHint} · {previewSla.pincode}
            </span>
            <Badge variant={previewSla.tier === 'standard_express' ? 'subtle' : 'trust'}>
              {previewSla.tierLabel}
            </Badge>
          </div>
          <p className="inline-flex items-center gap-1.5 text-xs text-muted tabular-nums">
            <Clock className="h-3.5 w-3.5 text-trust" aria-hidden="true" />
            {previewSla.cutoffHeadline}
          </p>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted">
          Popular Metro Hubs
        </p>
        <div className="flex flex-wrap gap-2">
          {QUICK_METRO_PRESETS.map((preset) => {
            const isSelected = draftPin === preset.pincode;
            return (
              <button
                key={preset.pincode}
                type="button"
                onClick={() => {
                  setDraftPin(preset.pincode);
                  setInputError(undefined);
                  void applyPincode(preset.pincode);
                }}
                className={[
                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border px-3 py-2 text-xs font-medium transition-colors duration-150 ease-editorial',
                  isSelected
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-hairline bg-surface text-ink hover:bg-subtle',
                ].join(' ')}
              >
                {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <Button type="button" variant="secondary" onClick={closeSwitcher}>
          Cancel
        </Button>
        <Button type="submit" variant="primary">
          Update Delivery Pincode
        </Button>
      </div>
    </form>
  );

  const value = useMemo<PincodeContextValue>(
    () => ({
      pincode,
      sla,
      isSwitcherOpen,
      openSwitcher,
      closeSwitcher,
      setPincode: applyPincode,
    }),
    [pincode, sla, isSwitcherOpen, openSwitcher, closeSwitcher, applyPincode]
  );

  return (
    <PincodeContext.Provider value={value}>
      {children}
      {isMobile ? (
        <BottomSheet
          isOpen={isSwitcherOpen}
          onClose={closeSwitcher}
          title="Delivery Pincode & Speed"
        >
          {switcherBody}
        </BottomSheet>
      ) : (
        <Modal
          isOpen={isSwitcherOpen}
          onClose={closeSwitcher}
          title="Delivery Pincode & Speed"
          description="Confirm your recipient’s 6-digit Indian pincode for live dispatch estimates."
        >
          {switcherBody}
        </Modal>
      )}
    </PincodeContext.Provider>
  );
}

export function usePincode(): PincodeContextValue {
  const context = useContext(PincodeContext);
  if (!context) {
    throw new Error('usePincode must be used within a PincodeProvider');
  }
  return context;
}
