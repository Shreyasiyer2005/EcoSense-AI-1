// Works on localhost, through a tunnel/phone, and when deployed (GitHub Pages).
const isLocal =
  typeof window === 'undefined' ||
  ['localhost', '127.0.0.1'].includes(window.location.hostname);

const pick = (envVal: string | undefined, local: string) => {
  const v = (envVal || '').trim();
  // A real (non-localhost) address, e.g. the Render link: always use it.
  if (v && !/localhost|127\.0\.0\.1/.test(v)) return v.replace(/\/$/, '');
  // Opened on this laptop: use the local server.
  if (isLocal) return v || local;
  // Opened through a tunnel/phone: same-origin (dev server proxies).
  return '';
};

export const mlBase = (): string => pick(import.meta.env.VITE_ML_SERVICE_URL, 'http://localhost:8011');
export const backendBase = (): string => pick(import.meta.env.VITE_API_BASE_URL, 'http://localhost:5001');
