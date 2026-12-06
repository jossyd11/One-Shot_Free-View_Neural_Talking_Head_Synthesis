import { describe, expect, it } from 'vitest';
import { isNoise } from '../../src/ui/resilience';

describe('unexpected-error reporting', () => {
  it('ignores expected noise and reports real failures', () => {
    expect(isNoise(new DOMException('Aborted', 'AbortError'))).toBe(true);
    expect(isNoise(new Error('ResizeObserver loop completed with undelivered notifications.'))).toBe(true);
    expect(isNoise(new DOMException('The play() request was interrupted by a call to pause().', 'AbortError'))).toBe(true);
    expect(isNoise('Script error.')).toBe(true);
    expect(isNoise(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isNoise(new Error('Could not download the avatar.'))).toBe(false);
  });
});
