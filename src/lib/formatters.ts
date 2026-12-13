/**
 * Formats a numeric amount into Indian Rupee (INR) display using en-IN grouping.
 */
export function formatINR(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(safeAmount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safeAmount);
}

/**
 * Formats a remaining duration in seconds into a compact editorial SLA countdown string.
 * Examples: "2h 14m", "42m 15s", "0m".
 */
export function formatCountdown(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0m';
  }

  const clamped = Math.floor(totalSeconds);
  if (clamped <= 0) {
    return '0m';
  }

  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  if (hours >= 1) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes >= 1) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}
