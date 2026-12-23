import { afterEach, expect, it, vi } from 'vitest';
import api from './api';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function unauthorized(path: string, token?: string, nextToken?: string) {
  const replace = vi.fn();
  vi.stubGlobal('window', { location: { pathname: path, replace } });
  if (token) localStorage.setItem('emerge-ai-token', token);
  const adapter = vi.fn(async (config) => {
    if (nextToken) localStorage.setItem('emerge-ai-token', nextToken);
    throw { config, response: { status: 401 } };
  });
  await expect(api.get('/accidents', { adapter })).rejects.toMatchObject({ response: { status: 401 } });
  expect(adapter).toHaveBeenCalledTimes(1);
  return replace;
}

it('leaves guests on the login page', async () => {
  expect(await unauthorized('/login')).not.toHaveBeenCalled();
});

it('clears expired credentials without reloading login', async () => {
  expect(await unauthorized('/login/', 'expired')).not.toHaveBeenCalled();
  expect(localStorage.getItem('emerge-ai-token')).toBeNull();
});

it('redirects an expired dashboard session', async () => {
  expect(await unauthorized('/dashboard', 'expired')).toHaveBeenCalledWith('/login');
  expect(localStorage.getItem('emerge-ai-token')).toBeNull();
});

it('ignores a delayed 401 after a new login', async () => {
  expect(await unauthorized('/dashboard', 'old', 'new')).not.toHaveBeenCalled();
  expect(localStorage.getItem('emerge-ai-token')).toBe('new');
});
