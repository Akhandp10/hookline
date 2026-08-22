import { isRetryable, retryDelayMs } from './backoff';

describe('retryDelayMs', () => {
  const noJitter = () => 0.5;

  it('doubles the delay on each attempt', () => {
    expect([1, 2, 3, 4].map((a) => retryDelayMs(a, noJitter))).toEqual([
      10_000, 20_000, 40_000, 80_000,
    ]);
  });

  it('caps the delay at one hour', () => {
    expect(retryDelayMs(30, noJitter)).toBe(3_600_000);
  });

  it('keeps jitter within ±20%', () => {
    expect(retryDelayMs(1, () => 0)).toBe(8_000);
    expect(retryDelayMs(1, () => 1)).toBe(12_000);
  });
});

describe('isRetryable', () => {
  it.each([
    [null, true],
    [500, true],
    [503, true],
    [429, true],
    [408, true],
    [400, false],
    [404, false],
    [410, false],
  ])('status %p -> %p', (status, expected) => {
    expect(isRetryable(status)).toBe(expected);
  });
});
