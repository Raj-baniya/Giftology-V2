import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatCountdown, formatINR } from './formatters.ts';
import { computePincodeSla, isValidIndianPincode } from './pincodeSla.ts';
import { buildGiftFinderUrl, parseSearchIntent } from './searchParser.ts';

describe('searchParser — Indian budget & intent extraction', () => {
  it('extracts maxPrice in INR rupees from "gifts under 1000"', () => {
    const res = parseSearchIntent('gifts under 1000');
    assert.equal(res.maxPrice, 1000);
    assert.equal(res.minPrice, null);
    assert.equal(res.cleanedQuery, 'gifts');
  });

  it('extracts currency symbols, commas, and k suffix cleanly', () => {
    const a = parseSearchIntent('birthday gifts under ₹1,500 for mom');
    assert.equal(a.maxPrice, 1500);
    assert.equal(a.detectedOccasion, 'birthday');
    assert.equal(a.detectedRecipient, 'parents');
    assert.equal(a.cleanedQuery, 'birthday gifts for mom');

    const b = parseSearchIntent('anniversary keepsake below Rs. 2.5k for partner');
    assert.equal(b.maxPrice, 2500);
    assert.equal(b.detectedOccasion, 'anniversary');
    assert.equal(b.detectedRecipient, 'partner');
  });

  it('extracts bounded ranges ("between 500 and 1500" / "₹500-₹1,500")', () => {
    const a = parseSearchIntent('candle between 500 and 1500');
    assert.equal(a.minPrice, 500);
    assert.equal(a.maxPrice, 1500);
    assert.equal(a.cleanedQuery, 'candle');

    const b = parseSearchIntent('₹500-₹1,500 desk gifts');
    assert.equal(b.minPrice, 500);
    assert.equal(b.maxPrice, 1500);
    assert.equal(b.cleanedQuery, 'desk gifts');
  });

  it('builds /gift-finder recovery URL with extracted clues', () => {
    const parsed = parseSearchIntent('birthday gifts under 999 for colleague');
    const url = buildGiftFinderUrl(parsed);
    assert.equal(
      url,
      '/gift-finder?q=birthday+gifts+for+colleague&maxPrice=999&occasion=birthday&recipient=colleague',
    );
  });
});

describe('pincodeSla — Indian pincode validation & IST cutoff countdown', () => {
  it('validates 6-digit Indian pincodes rejecting leading zero or bad length', () => {
    assert.equal(isValidIndianPincode('400063'), true);
    assert.equal(isValidIndianPincode('560001'), true);
    assert.equal(isValidIndianPincode('012345'), false);
    assert.equal(isValidIndianPincode('40006'), false);
    assert.equal(isValidIndianPincode('40006A'), false);
  });

  it('returns same_day before 14:00 IST and next_day after 14:00 IST for Mumbai 400063', () => {
    // 11:46:00 IST = 06:16:00 UTC -> 2h 14m before 14:00 IST
    const beforeCutoff = new Date('2026-12-13T06:16:00Z');
    const resBefore = computePincodeSla('400063', beforeCutoff);
    assert.equal(resBefore.isValid, true);
    assert.equal(resBefore.tier, 'same_day');
    assert.equal(resBefore.cityHint, 'Mumbai');
    assert.equal(resBefore.secondsRemaining, 2 * 3600 + 14 * 60);
    assert.match(resBefore.cutoffHeadline, /2h 14m/);

    // 15:30:00 IST = 10:00:00 UTC -> after 14:00 IST, 2h 30m before 18:00 IST next-day batch
    const afterCutoff = new Date('2026-12-13T10:00:00Z');
    const resAfter = computePincodeSla('400063', afterCutoff);
    assert.equal(resAfter.tier, 'next_day');
    assert.equal(resAfter.secondsRemaining, 2 * 3600 + 30 * 60);
  });

  it('returns standard_express for non-metro pincodes and formats INR cleanly', () => {
    const nonMetro = computePincodeSla('492001', new Date('2026-12-13T06:00:00Z'));
    assert.equal(nonMetro.isValid, true);
    assert.equal(nonMetro.tier, 'standard_express');
    assert.equal(formatINR(1450), '₹1,450');
    assert.equal(formatCountdown(8040), '2h 14m');
  });
});
