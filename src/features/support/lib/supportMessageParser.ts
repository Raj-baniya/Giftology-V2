export interface SupportProductCardPayload {
  product_id: string;
  name: string;
  price: number;
  image_url: string | null;
  deep_link: string;
}

export type ParsedSupportMessageSegment =
  | { type: 'text'; text: string }
  | { type: 'product_card'; props: SupportProductCardPayload };

export const CUSTOMER_VISIBLE_SENDER_TYPES: ReadonlySet<string> = new Set([
  'customer',
  'ai',
  'owner_direct',
  'system',
]);

/**
 * Returns true only for sender types that may be displayed in the customer-facing
 * support thread. Strictly excludes `owner_instruction` and `internal_note`.
 */
export function isCustomerVisibleSenderType(senderType: string): boolean {
  return CUSTOMER_VISIBLE_SENDER_TYPES.has(senderType);
}

/**
 * Defensively filters support message rows so only customer-visible sender types
 * (`customer`, `ai`, `owner_direct`, `system`) remain, and strips `raw_owner_instruction`.
 */
export function filterCustomerSafeMessages<
  T extends { sender_type?: string | null; raw_owner_instruction?: unknown },
>(rows: T[]): Array<Omit<T, 'raw_owner_instruction'>> {
  if (!Array.isArray(rows)) {
    return [];
  }

  const safeRows: Array<Omit<T, 'raw_owner_instruction'>> = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    if (
      typeof row.sender_type !== 'string' ||
      !CUSTOMER_VISIBLE_SENDER_TYPES.has(row.sender_type)
    ) {
      continue;
    }
    const clone = { ...row };
    delete clone.raw_owner_instruction;
    safeRows.push(clone as Omit<T, 'raw_owner_instruction'>);
  }

  return safeRows;
}

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  const lower = trimmed.toLowerCase();
  return lower.startsWith('https://') || lower.startsWith('http://');
}

function sanitizeSupportText(rawText: string): string {
  if (!rawText) {
    return '';
  }

  return rawText
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-zA-Z!][^>]*>/g, '')
    .replace(
      /\[([^\]]+)\]\(\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^)]*\)/gi,
      '$1',
    )
    .replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toValidProductCard(candidate: unknown): SupportProductCardPayload | null {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  if (record.type !== 'component_payload' || record.component !== 'ProductCard') {
    return null;
  }

  const props = record.props;
  if (!props || typeof props !== 'object' || Array.isArray(props)) {
    return null;
  }

  const p = props as Record<string, unknown>;
  if (typeof p.product_id !== 'string' || p.product_id.trim().length === 0) {
    return null;
  }
  if (typeof p.name !== 'string' || p.name.trim().length === 0) {
    return null;
  }
  if (typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0) {
    return null;
  }
  if (typeof p.deep_link !== 'string' || !isSafeUrl(p.deep_link)) {
    return null;
  }

  const safeImageUrl =
    typeof p.image_url === 'string' && isSafeUrl(p.image_url)
      ? p.image_url.trim()
      : null;

  return {
    product_id: p.product_id.trim(),
    name: p.name.trim(),
    price: p.price,
    image_url: safeImageUrl,
    deep_link: p.deep_link.trim(),
  };
}

function extractCardsFromParsedJson(parsed: unknown): SupportProductCardPayload[] {
  if (Array.isArray(parsed)) {
    const cards: SupportProductCardPayload[] = [];
    for (const item of parsed) {
      const card = toValidProductCard(item);
      if (!card) {
        return [];
      }
      cards.push(card);
    }
    return cards;
  }

  const single = toValidProductCard(parsed);
  return single ? [single] : [];
}

/**
 * Finds the end index (inclusive of closing `}`) of a balanced JSON object
 * starting at `startIndex`, respecting quoted JSON strings and escape sequences.
 */
function findBalancedObjectEnd(input: string, startIndex: number): number {
  let depth = 0;
  let inString = false;
  let isEscaped = false;

  for (let i = startIndex; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === undefined) break;

    if (inString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (ch === '\\') {
        isEscaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

/**
 * Extracts inline JSON `component_payload` blocks (bare JSON or fenced inside ```json ... ```)
 * into ordered `product_card` segments while preserving sanitized surrounding prose as `text`.
 */
export function parseSupportMessageContent(
  rawContent: string,
): ParsedSupportMessageSegment[] {
  if (!rawContent || typeof rawContent !== 'string') {
    return [];
  }

  const segments: ParsedSupportMessageSegment[] = [];
  let textBuffer: string[] = [];
  let cursor = 0;

  const flushText = () => {
    if (textBuffer.length === 0) {
      return;
    }
    const sanitized = sanitizeSupportText(textBuffer.join(''));
    textBuffer = [];
    if (sanitized.length > 0) {
      segments.push({ type: 'text', text: sanitized });
    }
  };

  while (cursor < rawContent.length) {
    // 1. Check for fenced code block ```json ... ``` or ``` ... ```
    if (rawContent.startsWith('```', cursor)) {
      const closeIndex = rawContent.indexOf('```', cursor + 3);
      if (closeIndex !== -1) {
        const innerRaw = rawContent.slice(cursor + 3, closeIndex);
        const fenceContent = innerRaw.replace(/^(?:json)?\s*\r?\n?/i, '').trim();
        if (fenceContent.startsWith('{') || fenceContent.startsWith('[')) {
          try {
            const parsed = JSON.parse(fenceContent) as unknown;
            const extracted = extractCardsFromParsedJson(parsed);
            if (extracted.length > 0) {
              flushText();
              for (const card of extracted) {
                segments.push({ type: 'product_card', props: card });
              }
              cursor = closeIndex + 3;
              continue;
            }
          } catch {
            // Not valid ProductCard JSON payload; preserve original fenced text
          }
        }
      }
      textBuffer.push('```');
      cursor += 3;
      continue;
    }

    // 2. Check for bare inline JSON object
    if (rawContent[cursor] === '{') {
      const endIndex = findBalancedObjectEnd(rawContent, cursor);
      if (endIndex !== -1) {
        const candidateJson = rawContent.slice(cursor, endIndex + 1);
        try {
          const parsed = JSON.parse(candidateJson) as unknown;
          const card = toValidProductCard(parsed);
          if (card) {
            flushText();
            segments.push({ type: 'product_card', props: card });
            cursor = endIndex + 1;
            continue;
          }
        } catch {
          // Malformed JSON at this `{`; fall through to emit `{`
        }
      }
    }

    textBuffer.push(rawContent[cursor] ?? '');
    cursor += 1;
  }

  flushText();

  return segments;
}

function toProductCardFromBackendProductPayload(
  candidate: unknown,
): SupportProductCardPayload | null {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return null;
  }
  const record = candidate as Record<string, unknown>;
  if (record.type !== 'ProductCard') {
    return null;
  }
  const prod = record.product;
  if (!prod || typeof prod !== 'object' || Array.isArray(prod)) {
    return null;
  }
  const p = prod as Record<string, unknown>;
  const id = typeof p.id === 'string' ? p.id.trim() : '';
  const title = typeof p.title === 'string' ? p.title.trim() : '';
  const slug = typeof p.slug === 'string' ? p.slug.trim() : '';
  const price =
    typeof p.price === 'number' && Number.isFinite(p.price) && p.price >= 0
      ? p.price
      : 0;
  if (!id || !title) {
    return null;
  }

  const deepLink = slug ? `/products/${slug}` : `/products/${id}`;
  const imageUrl =
    typeof p.primary_image_url === 'string' && isSafeUrl(p.primary_image_url)
      ? p.primary_image_url.trim()
      : null;

  return {
    product_id: id,
    name: title,
    price,
    image_url: imageUrl,
    deep_link: deepLink,
  };
}

/**
 * Extracts validated `ProductCard` payloads attached via `message.metadata.component_payload`.
 */
export function extractProductCardsFromMetadata(
  metadata: unknown,
): SupportProductCardPayload[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return [];
  }
  const record = metadata as Record<string, unknown>;
  const payload = record.component_payload;
  if (!payload) {
    return [];
  }

  const fromComponentPayload = extractCardsFromParsedJson(payload);
  if (fromComponentPayload.length > 0) {
    return fromComponentPayload;
  }

  const fromBackendShape = toProductCardFromBackendProductPayload(payload);
  return fromBackendShape ? [fromBackendShape] : [];
}
