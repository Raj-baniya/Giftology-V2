import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTelegramIncomingPriority,
  constantTimeEqualText,
  formatNonceCallbackData,
  isCanonicalStaffRole,
  parseNonceCallbackData,
  verifyTelegramWebhookSecretWithExpected,
} from '../../supabase/functions/_shared/telegramSecurityRules.ts';
import {
  detectMagicBytesMime,
  parseCaptionShorthand,
  parseInrPriceReply,
} from '../../supabase/functions/_shared/telegramIntakeParsers.ts';
import {
  MAX_ZIP_FILE_COUNT,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  groupZipEntriesIntoProducts,
  isUnsafeZipPath,
  parseZipPricesCsv,
  validateZipArchiveLimits,
} from '../../supabase/functions/_shared/telegramZipRules.ts';
import { advanceRollbackConfirmationState } from '../../supabase/functions/_shared/telegramFormatter.ts';

describe('Phase 5D Webhook Secret & Identity Guard', () => {
  it('validates X-Telegram-Bot-Api-Secret-Token in constant time and rejects missing or tampered headers', () => {
    const secret = 'tg_secret_giftology_2026';
    assert.equal(constantTimeEqualText(secret, secret), true);
    assert.equal(verifyTelegramWebhookSecretWithExpected(secret, secret), true);
    assert.equal(verifyTelegramWebhookSecretWithExpected('wrong_secret', secret), false);
    assert.equal(verifyTelegramWebhookSecretWithExpected(null, secret), false);
    assert.equal(verifyTelegramWebhookSecretWithExpected('', secret), false);
    assert.equal(verifyTelegramWebhookSecretWithExpected(secret, undefined), false);

    assert.equal(isCanonicalStaffRole('super_admin'), true);
    assert.equal(isCanonicalStaffRole('catalog_manager'), true);
    assert.equal(isCanonicalStaffRole('customer'), false);
  });
});

describe('Phase 5D ZIP Sandbox Security & Folder/CSV Grouping', () => {
  it('rejects path traversal, file counts > 50, and uncompressed payloads > 100 MB', () => {
    assert.equal(isUnsafeZipPath('../etc/passwd'), true);
    assert.equal(isUnsafeZipPath('batch/../../secret.txt'), true);
    assert.equal(isUnsafeZipPath('/absolute/path.jpg'), true);
    assert.equal(isUnsafeZipPath('C:\\Windows\\win.ini'), true);
    assert.equal(isUnsafeZipPath('Birthday_Hamper/front.jpg'), false);

    const traversalCheck = validateZipArchiveLimits([
      { path: 'valid/img.jpg', size: 1024 },
      { path: '../evil.jpg', size: 1024 },
    ]);
    assert.equal(traversalCheck.ok, false);

    const tooMany = Array.from({ length: MAX_ZIP_FILE_COUNT + 1 }, (_, i) => ({
      path: `item_${i}.jpg`,
      size: 1000,
    }));
    assert.equal(validateZipArchiveLimits(tooMany).ok, false);

    const oversized = validateZipArchiveLimits([
      { path: 'huge.jpg', size: MAX_ZIP_UNCOMPRESSED_BYTES + 1 },
    ]);
    assert.equal(oversized.ok, false);

    const safeCheck = validateZipArchiveLimits([
      { path: 'Birthday_Hamper/front.jpg', size: 512_000 },
      { path: 'mug.jpg', size: 256_000 },
    ]);
    assert.equal(safeCheck.ok, true);
  });

  it('groups subfolder multi-photo items separately from root items and merges prices.csv without inventing missing prices', () => {
    const jpegStub = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const csvMap = parseZipPricesCsv(
      'target,title,price,sku,weight_grams\nBirthday_Hamper,Luxury Birthday Hamper,1299,GFT-HMP-01,850\n',
    );

    const grouped = groupZipEntriesIntoProducts(
      [
        { path: 'Birthday_Hamper/front.jpg', bytes: jpegStub, sha256: 'hash1' },
        { path: 'Birthday_Hamper/inside.jpg', bytes: jpegStub, sha256: 'hash2' },
        { path: 'Pastel_Mug.jpg', bytes: jpegStub, sha256: 'hash3' },
      ],
      csvMap,
    );

    assert.equal(grouped.length, 2);

    const hamper = grouped.find((g) => g.groupKey === 'Birthday_Hamper');
    assert.ok(hamper);
    assert.equal(hamper.images.length, 2);
    assert.equal(hamper.title, 'Luxury Birthday Hamper');
    assert.equal(hamper.base_price, 1299);
    assert.equal(hamper.sku, 'GFT-HMP-01');
    assert.equal(hamper.weight_grams, 850);

    const mug = grouped.find((g) => g.groupKey === 'Pastel_Mug.jpg');
    assert.ok(mug);
    assert.equal(mug.images.length, 1);
    // Zero-Guessing Price Rule: no entry in prices.csv => stays null
    assert.equal(mug.base_price, null);
    assert.ok(detectMagicBytesMime(jpegStub) === 'image/jpeg');
  });
});

describe('Phase 5D Caption Shorthand & Conversational INR Price Parser', () => {
  it('parses caption shorthand and free-text INR replies cleanly with zero stock prompt', () => {
    assert.deepEqual(parseCaptionShorthand('Heart Mug | 499 | SKU-MUG-01'), {
      title: 'Heart Mug',
      price: 499,
      sku: 'SKU-MUG-01',
    });
    assert.deepEqual(parseCaptionShorthand('Pastel Ceramic Mug'), {
      title: 'Pastel Ceramic Mug',
      price: null,
      sku: null,
    });

    assert.equal(parseInrPriceReply('Rs 499'), 499);
    assert.equal(parseInrPriceReply('499/-'), 499);
    assert.equal(parseInrPriceReply('₹1,299.50'), 1299.5);
    assert.equal(parseInrPriceReply('INR 850'), 850);
    assert.equal(parseInrPriceReply('-200'), null);
    assert.equal(parseInrPriceReply('0'), null);
    assert.equal(parseInrPriceReply('not a price'), null);
    assert.equal(parseInrPriceReply('100 or 200'), null);
  });
});

describe('Phase 5D Unified Router Priority, Nonces & 2-Step Rollback', () => {
  it('routes updates down the strict priority hierarchy', () => {
    // Priority 0: callbacks
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: true,
        isReplyToEscalation: true,
        hasActiveIntakeReply: true,
        hasActiveAgentReply: true,
        hasMediaOrZip: true,
        text: '/status',
      }),
      'callback',
    );

    // Priority 1: support escalation reply beats media/agent/commands
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: false,
        isReplyToEscalation: true,
        hasActiveIntakeReply: true,
        hasActiveAgentReply: true,
        hasMediaOrZip: true,
        text: 'Customer can get a free replacement',
      }),
      'escalation_reply',
    );

    // Escape hatch: /cancel beats active intake/agent prompts
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: false,
        isReplyToEscalation: false,
        hasActiveIntakeReply: true,
        hasActiveAgentReply: true,
        hasMediaOrZip: false,
        text: '/cancel',
      }),
      'slash_command',
    );

    // Priority 2: active intake price reply beats generic text
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: false,
        isReplyToEscalation: false,
        hasActiveIntakeReply: true,
        hasActiveAgentReply: true,
        hasMediaOrZip: false,
        text: '499',
      }),
      'active_intake_reply',
    );

    // Priority 3: media/zip upload
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: false,
        isReplyToEscalation: false,
        hasActiveIntakeReply: false,
        hasActiveAgentReply: false,
        hasMediaOrZip: true,
        text: '',
      }),
      'intake_media',
    );

    // Priority 4: slash command vs natural language agent
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: false,
        isReplyToEscalation: false,
        hasActiveIntakeReply: false,
        hasActiveAgentReply: false,
        hasMediaOrZip: false,
        text: '/approvals',
      }),
      'slash_command',
    );
    assert.equal(
      classifyTelegramIncomingPriority({
        hasCallbackQuery: false,
        isReplyToEscalation: false,
        hasActiveIntakeReply: false,
        hasActiveAgentReply: false,
        hasMediaOrZip: false,
        text: 'Pause seasonal mugs every Friday at 8 PM',
      }),
      'natural_language_agent',
    );
  });

  it('validates n:<uuid> callback nonces and 2-step rollback confirmation transitions', () => {
    const sampleUuid = 'a4e1b9a2-5c4d-4f0b-9e77-8a6b5c4d3e2f';
    const encoded = formatNonceCallbackData(sampleUuid);
    assert.equal(encoded, `n:${sampleUuid}`);
    assert.equal(parseNonceCallbackData(encoded), sampleUuid);
    assert.equal(parseNonceCallbackData('not-a-nonce'), null);

    const step1 = advanceRollbackConfirmationState('initial');
    assert.equal(step1.step, 'confirming');
    assert.equal(step1.shouldExecute, false);
    assert.equal(step1.nextAction, 'run_rb_confirm');
    assert.ok(step1.buttonLabel && /Confirm Rollback/i.test(step1.buttonLabel));

    const step2 = advanceRollbackConfirmationState('confirming');
    assert.equal(step2.step, 'executed');
    assert.equal(step2.shouldExecute, true);
    assert.equal(step2.nextAction, null);
  });
});
