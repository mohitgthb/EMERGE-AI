export function shouldRetry(method: string | undefined, status?: number, attempts = 0, cancelled = false) {
  return method === 'get' && !cancelled && attempts < 2 &&
    (status === undefined || [502, 503, 504].includes(status));
}
