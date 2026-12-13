import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PERSONALIZATION_FILE_BYTES,
  checkPhotoResolution,
  parsePersonalizationSchema,
  personalizationDraftSchema,
  validatePersonalizationFile,
} from './personalizationSchema.ts';

describe('personalizationSchema — schema parsing & upload validation', () => {
  it('parses valid product personalization_schema JSONB cleanly', () => {
    const config = parsePersonalizationSchema(
      {
        enabled: true,
        supports_text: true,
        max_text_characters: 24,
        supports_photo: true,
        photo_aspect_ratio: '4:5',
      },
      true,
    );
    assert.equal(config.enabled, true);
    assert.equal(config.supports_text, true);
    assert.equal(config.max_text_characters, 24);
    assert.equal(config.photo_aspect_ratio, '4:5');
  });

  it('falls back gracefully when raw personalization_schema is malformed', () => {
    const config = parsePersonalizationSchema({ max_text_characters: -10 }, true);
    assert.equal(config.enabled, true);
    assert.equal(config.supports_text, true);
    assert.equal(config.max_text_characters, 24);
  });

  it('validates MIME type and 5 MB max file limit', () => {
    const ok = validatePersonalizationFile(new Blob(['abc'], { type: 'image/webp' }));
    assert.equal(ok.valid, true);

    const badMime = validatePersonalizationFile(new Blob(['abc'], { type: 'application/pdf' }));
    assert.equal(badMime.valid, false);

    const oversized = new Blob([new Uint8Array(MAX_PERSONALIZATION_FILE_BYTES + 1)], {
      type: 'image/jpeg',
    });
    const tooBig = validatePersonalizationFile(oversized);
    assert.equal(tooBig.valid, false);
  });

  it('flags low-resolution photos and validates personalization draft', () => {
    assert.equal(checkPhotoResolution(600, 600).isLowResolution, true);
    assert.equal(checkPhotoResolution(1200, 1500).isLowResolution, false);

    const draft = personalizationDraftSchema.parse({
      recipient_name: 'Aarav',
      gift_message: 'Happy Anniversary!',
      addon_ids: ['addon-1'],
    });
    assert.equal(draft.recipient_name, 'Aarav');
    assert.deepEqual(draft.addon_ids, ['addon-1']);
  });
});
