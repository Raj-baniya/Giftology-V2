import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDGET_BANDS,
  URGENCY_OPTIONS,
  hasGiftFinderCriteria,
  parseGiftFinderSearchParams,
  serializeGiftFinderSearchParams,
} from './giftFinderUrl.ts';

describe('giftFinderUrl — canonical & SearchOverlay URL param sync', () => {
  it('parses canonical snake_case parameters into normalized criteria', () => {
    const parsed = parseGiftFinderSearchParams(
      '?recipient=Partner&occasion=anniversary&interests=foodie,luxury,foodie&min_price=500&max_price=1500&urgency_days=1',
    );

    assert.equal(parsed.recipient, 'partner');
    assert.equal(parsed.occasion, 'anniversary');
    assert.deepEqual(parsed.interests, ['foodie', 'luxury']);
    assert.equal(parsed.minPrice, 500);
    assert.equal(parsed.maxPrice, 1500);
    assert.equal(parsed.urgencyDays, 1);
    assert.equal(hasGiftFinderCriteria(parsed), true);
  });

  it('gracefully reads camelCase params and q arriving from SearchOverlay', () => {
    const parsed = parseGiftFinderSearchParams(
      '?q=birthday+gifts&minPrice=500&maxPrice=1500&occasion=birthday&recipient=colleague',
    );

    assert.equal(parsed.q, 'birthday gifts');
    assert.equal(parsed.minPrice, 500);
    assert.equal(parsed.maxPrice, 1500);
    assert.equal(parsed.occasion, 'birthday');
    assert.equal(parsed.recipient, 'colleague');
    assert.equal(hasGiftFinderCriteria(parsed), true);
  });

  it('normalizes inverted price bounds and round-trips canonical query strings', () => {
    const parsed = parseGiftFinderSearchParams('?min_price=3500&max_price=1500&urgency_days=3');
    assert.equal(parsed.minPrice, 1500);
    assert.equal(parsed.maxPrice, 3500);
    assert.equal(parsed.urgencyDays, 3);

    const serialized = serializeGiftFinderSearchParams(parsed);
    assert.equal(serialized.toString(), 'min_price=1500&max_price=3500&urgency_days=3');
  });

  it('exposes the 4 budget bands and 3 urgency options matching Phase 3 spec', () => {
    assert.equal(BUDGET_BANDS.length, 4);
    assert.equal(URGENCY_OPTIONS.length, 3);
    assert.deepEqual(
      URGENCY_OPTIONS.map((o) => o.urgencyDays),
      [1, 3, null],
    );
  });
});
