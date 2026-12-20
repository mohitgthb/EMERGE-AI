import { expect, it } from 'vitest';
import { shouldRetry } from '../services/retry';

it.each(['post', 'patch', 'put', 'delete'])('never replays a %s after a timeout', method => {
  expect(shouldRetry(method)).toBe(false);
  expect(shouldRetry(method, 503)).toBe(false);
});

it('retries only transient read failures, at most twice', () => {
  expect(shouldRetry('get')).toBe(true);
  expect(shouldRetry('get', 503, 1)).toBe(true);
  expect(shouldRetry('get', 503, 2)).toBe(false);
  expect(shouldRetry('get', 401)).toBe(false);
  expect(shouldRetry('get', 429)).toBe(false);
  expect(shouldRetry('get', undefined, 0, true)).toBe(false);
});
