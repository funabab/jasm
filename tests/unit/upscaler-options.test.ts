import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_UPSCALER, toUpscalerId, UPSCALER_OPTIONS } from '../../web/src/emulator/picture/upscaler-options.ts';

test('an upscaler from another version becomes the default', () => {
  assert.equal(toUpscalerId('gone'), DEFAULT_UPSCALER);
  assert.equal(toUpscalerId('lcd'), 'lcd');
  assert.equal(new Set(UPSCALER_OPTIONS.map((option) => option.id)).size, UPSCALER_OPTIONS.length);
});
