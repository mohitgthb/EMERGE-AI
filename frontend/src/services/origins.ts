export const hostedDemo = window.location.hostname === 'emerge-ai.onrender.com';

const defaultOrigin = hostedDemo
  ? 'https://emerge-ai-backend.onrender.com'
  : 'http://localhost:5000';

function resolveOrigin(value?: string) {
  const origin = value?.trim().replace(/\/$/, '');
  if (!origin || (hostedDemo && /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/i.test(origin))) {
    return defaultOrigin;
  }
  return origin;
}

export const apiOrigin = resolveOrigin(import.meta.env.VITE_API_URL);
export const socketOrigin = resolveOrigin(import.meta.env.VITE_SOCKET_URL || apiOrigin);
