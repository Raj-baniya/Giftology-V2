export interface DispatchCutoffAlert {
  nextCutoffLabel: string;
  secondsRemaining: number;
  isUrgent: boolean;
  urgencyMessage: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const AFTERNOON_CUTOFF_SECONDS = 14 * 3600; // 14:00 IST
const EVENING_CUTOFF_SECONDS = 18 * 3600; // 18:00 IST
const SECONDS_PER_DAY = 24 * 3600;
const URGENT_THRESHOLD_SECONDS = 3600; // 60 minutes

function getIstSecondsSinceMidnight(now: Date): number {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  return (
    istNow.getUTCHours() * 3600 +
    istNow.getUTCMinutes() * 60 +
    istNow.getUTCSeconds()
  );
}

/**
 * Computes the next IST (UTC+5:30) daily courier handoff cutoff (14:00 or 18:00 IST)
 * and flags packing-desk urgency when under 60 minutes remain.
 */
export function computeDispatchCutoffAlert(
  now: Date = new Date()
): DispatchCutoffAlert {
  const istSeconds = getIstSecondsSinceMidnight(now);

  let nextCutoffLabel: string;
  let secondsRemaining: number;

  if (istSeconds < AFTERNOON_CUTOFF_SECONDS) {
    nextCutoffLabel = '14:00 IST Courier Run';
    secondsRemaining = AFTERNOON_CUTOFF_SECONDS - istSeconds;
  } else if (istSeconds < EVENING_CUTOFF_SECONDS) {
    nextCutoffLabel = '18:00 IST Courier Run';
    secondsRemaining = EVENING_CUTOFF_SECONDS - istSeconds;
  } else {
    nextCutoffLabel = 'Tomorrow 14:00 IST Courier Run';
    secondsRemaining = SECONDS_PER_DAY - istSeconds + AFTERNOON_CUTOFF_SECONDS;
  }

  const isUrgent = secondsRemaining <= URGENT_THRESHOLD_SECONDS;

  let urgencyMessage: string;
  if (isUrgent) {
    urgencyMessage = `SLA Critical: Under 60m to ${nextCutoffLabel}. Prioritize Ready-to-Pack & AWB manifests.`;
  } else if (secondsRemaining <= 2 * URGENT_THRESHOLD_SECONDS) {
    urgencyMessage = `Approaching ${nextCutoffLabel}. Clear pending personalization proofs and print packing slips.`;
  } else {
    urgencyMessage = `Packing line on schedule for ${nextCutoffLabel}.`;
  }

  return {
    nextCutoffLabel,
    secondsRemaining,
    isUrgent,
    urgencyMessage,
  };
}
