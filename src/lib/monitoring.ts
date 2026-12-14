interface MonitoringConfig {
  dsn: string | undefined;
  environment: string;
  storeEndpoint: string | null;
}

interface NormalizedErrorPayload {
  name: string;
  message: string;
  stack?: string;
}

const MAX_EVENTS_PER_SESSION = 20;

let isMonitoringInitialized = false;
let reportedEventCount = 0;
let cachedConfig: MonitoringConfig | null = null;

function readEnvString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildSentryStoreEndpoint(dsn: string): string | null {
  try {
    const parsed = new URL(dsn);
    const publicKey = parsed.username;
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const projectId = pathSegments.at(-1);

    if (!publicKey || !projectId) {
      return null;
    }

    const pathPrefix = pathSegments.slice(0, -1).join('/');
    const basePath = pathPrefix ? `/${pathPrefix}` : '';
    const query = new URLSearchParams({
      sentry_version: '7',
      sentry_key: publicKey,
      sentry_client: 'giftology-lite/1.0',
    });

    return `${parsed.protocol}//${parsed.host}${basePath}/api/${encodeURIComponent(projectId)}/store/?${query.toString()}`;
  } catch {
    return null;
  }
}

function getMonitoringConfig(): MonitoringConfig {
  if (cachedConfig) {
    return cachedConfig;
  }

  const dsn = readEnvString(import.meta.env.VITE_SENTRY_DSN);
  const environment =
    readEnvString(import.meta.env.VITE_APP_ENV) ??
    (import.meta.env.PROD ? 'production' : 'development');
  const storeEndpoint = dsn ? buildSentryStoreEndpoint(dsn) : null;

  cachedConfig = {
    dsn,
    environment,
    storeEndpoint,
  };

  return cachedConfig;
}

/**
 * Redacts PII, session tokens, Bearer JWTs, Indian phone numbers, emails,
 * and sensitive query/header values before telemetry leaves the client.
 */
export function scrubSensitiveTelemetry(input: string): string {
  if (!input) {
    return input;
  }

  let scrubbed = input;

  // Bearer JWTs or opaque authorization tokens
  scrubbed = scrubbed.replace(
    /\bBearer\s+[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.?[A-Za-z0-9\-_=]*/gi,
    'Bearer [REDACTED]'
  );
  scrubbed = scrubbed.replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [REDACTED]');

  // Standalone JWTs (header.payload.signature)
  scrubbed = scrubbed.replace(
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    '[REDACTED_JWT]'
  );

  // Email addresses
  scrubbed = scrubbed.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    '[REDACTED_EMAIL]'
  );

  // Indian mobile numbers (+91 / 91 / 10-digit starting 6-9)
  scrubbed = scrubbed.replace(
    /(?<![A-Za-z0-9])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?![A-Za-z0-9])/g,
    '[REDACTED_PHONE]'
  );

  // Sensitive query string parameters
  scrubbed = scrubbed.replace(
    /([?&](?:guest_token|token|access_token|refresh_token|apikey|api_key|key|secret|signature|razorpay_signature|auth|code|password|phone|email)=)[^&#\s]+/gi,
    '$1[REDACTED]'
  );

  // Key-value / JSON / header secrets (including guest_token & x-guest-token)
  scrubbed = scrubbed.replace(
    /((?:"|')?(?:guest_token|x-guest-token|authorization|access_token|refresh_token|razorpay_signature|apikey|api_key|secret_key|client_secret|password)(?:"|')?\s*[:=]\s*(?:"|')?)([^\s"',}]+)/gi,
    '$1[REDACTED]'
  );

  return scrubbed;
}

function normalizeError(error: unknown): NormalizedErrorPayload {
  if (error instanceof Error) {
    return {
      name: scrubSensitiveTelemetry(error.name || 'Error'),
      message: scrubSensitiveTelemetry(error.message || 'Unknown error'),
      stack: error.stack ? scrubSensitiveTelemetry(error.stack) : undefined,
    };
  }

  if (typeof error === 'string') {
    return {
      name: 'Error',
      message: scrubSensitiveTelemetry(error),
    };
  }

  try {
    return {
      name: 'Error',
      message: scrubSensitiveTelemetry(JSON.stringify(error) ?? String(error)),
    };
  } catch {
    return {
      name: 'Error',
      message: scrubSensitiveTelemetry(String(error)),
    };
  }
}

function scrubContext(
  context?: Record<string, string>
): Record<string, string> | undefined {
  if (!context) {
    return undefined;
  }

  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(context)) {
    const safeKey = scrubSensitiveTelemetry(key);
    if (/token|secret|password|authorization|signature|phone|email/i.test(safeKey)) {
      sanitized[safeKey] = '[REDACTED]';
    } else {
      sanitized[safeKey] = scrubSensitiveTelemetry(String(value));
    }
  }
  return sanitized;
}

function generateEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.slice(0, 32).padEnd(32, '0');
}

function dispatchToSentry(
  endpoint: string,
  environment: string,
  normalized: NormalizedErrorPayload,
  sanitizedContext?: Record<string, string>
): void {
  const scrubbedUrl =
    typeof window !== 'undefined'
      ? scrubSensitiveTelemetry(window.location.href)
      : undefined;

  const payload = JSON.stringify({
    event_id: generateEventId(),
    timestamp: new Date().toISOString(),
    platform: 'javascript',
    level: 'error',
    environment,
    exception: {
      values: [
        {
          type: normalized.name,
          value: normalized.message,
          ...(normalized.stack ? { stacktrace: { frames: [{ filename: scrubbedUrl ?? 'app', function: 'client', in_app: true }] } } : {}),
        },
      ],
    },
    ...(scrubbedUrl ? { request: { url: scrubbedUrl } } : {}),
    ...(sanitizedContext ? { tags: sanitizedContext } : {}),
    extra: normalized.stack ? { scrubbed_stack: normalized.stack } : undefined,
  });

  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.sendBeacon === 'function'
    ) {
      const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
      const sent = navigator.sendBeacon(endpoint, blob);
      if (sent) {
        return;
      }
    }

    if (typeof fetch === 'function') {
      void fetch(endpoint, {
        method: 'POST',
        body: payload,
        keepalive: true,
        mode: 'cors',
        headers: {
          'Content-Type': 'text/plain;charset=UTF-8',
        },
      }).catch(() => undefined);
    }
  } catch {
    // Telemetry delivery must never throw into storefront UX
  }
}

/**
 * Reports a client-side error after PII and secret scrubbing.
 * Uses Sentry's lightweight HTTP store endpoint when VITE_SENTRY_DSN is set,
 * or falls back to zero-bloat scrubbed console diagnostics in development.
 */
export function reportClientError(
  error: unknown,
  context?: Record<string, string>
): void {
  if (reportedEventCount >= MAX_EVENTS_PER_SESSION) {
    return;
  }
  reportedEventCount += 1;

  const config = getMonitoringConfig();
  const normalized = normalizeError(error);
  const sanitizedContext = scrubContext(context);

  if (config.storeEndpoint) {
    dispatchToSentry(
      config.storeEndpoint,
      config.environment,
      normalized,
      sanitizedContext
    );
    return;
  }

  if (import.meta.env.DEV) {
    console.warn('[Giftology Monitoring]', {
      environment: config.environment,
      ...normalized,
      ...(sanitizedContext ? { context: sanitizedContext } : {}),
    });
  }
}

/**
 * Bootstraps global client error and unhandled promise rejection listeners
 * with zero external SDK bundle overhead.
 */
export function initMonitoring(): void {
  if (isMonitoringInitialized || typeof window === 'undefined') {
    return;
  }
  isMonitoringInitialized = true;

  getMonitoringConfig();

  const previousOnError = window.onerror;
  window.onerror = (message, source, lineno, colno, error) => {
    const targetError =
      error ??
      new Error(
        typeof message === 'string' ? message : 'Uncaught window error'
      );

    reportClientError(targetError, {
      mechanism: 'window.onerror',
      ...(source ? { source: scrubSensitiveTelemetry(source) } : {}),
      ...(typeof lineno === 'number' ? { line: String(lineno) } : {}),
      ...(typeof colno === 'number' ? { col: String(colno) } : {}),
    });

    if (typeof previousOnError === 'function') {
      return previousOnError.call(window, message, source, lineno, colno, error);
    }
    return false;
  };

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    reportClientError(event.reason, {
      mechanism: 'unhandledrejection',
    });
  });
}
