import { describe, expect, it } from 'vitest';
import { isCode, isShort } from './shares';

describe('share codes', () => {
  it('recognises short codes, typed or scanned, in any case', () => {
    expect(isShort('CDC2.K7M4PQ2X')).toBe(true);
    expect(isShort(' cdc2.k7m4pq2x ')).toBe(true);
  });
  it('rejects wrong lengths and look-alike characters', () => {
    expect(isShort('CDC2.K7M4PQ2')).toBe(false);
    expect(isShort('CDC2.K7M4PQ2XY')).toBe(false);
    expect(isShort('CDC2.K7M4PQ2O')).toBe(false);
    expect(isShort('CDC2.K7M4PQ21')).toBe(false);
  });
  it('still accepts the long offline code', () => {
    expect(isCode('CDC1.abc')).toBe(true);
    expect(isCode('hello')).toBe(false);
  });
});
