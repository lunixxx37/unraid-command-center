// REST client: session cookie (HttpOnly) plus CSRF header for write requests.
import { create } from 'zustand';
import { t, setLocale, type Locale } from '@/i18n';

interface AuthState {
  checked: boolean;
  setup: boolean;
  user: string | null;
  csrf: string | null;
  server: string | null;
  version: string | null;
  set: (p: Partial<AuthState>) => void;
}
export const useAuth = create<AuthState>((set) => ({ checked: false, setup: false, user: null, csrf: null, server: null, version: null, set: (p) => set(p) }));

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') {
    const csrf = useAuth.getState().csrf;
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  let r: Response;
  try {
    r = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, t('Server unreachable'));
  }
  if (r.status === 401 && !path.startsWith('/auth/')) {
    useAuth.getState().set({ user: null, csrf: null });
    throw new ApiError(401, t('Session expired. Please sign in again.'));
  }
  const ct = r.headers.get('content-type') ?? '';
  const data = ct.includes('application/json') ? await r.json().catch(() => null) : await r.text();
  if (!r.ok) throw new ApiError(r.status, (data && typeof data === 'object' && 'error' in data ? (data as any).error : null) ?? `HTTP ${r.status}`);
  return data as T;
}

export const api = {
  get: <T>(p: string, signal?: AbortSignal) => request<T>('GET', p, undefined, signal),
  post: <T>(p: string, body: unknown = {}) => request<T>('POST', p, body),
  put: <T>(p: string, body: unknown) => request<T>('PUT', p, body),
  del: <T>(p: string) => request<T>('DELETE', p),
};

export async function loadAuth() {
  try {
    const s = await api.get<{ setup: boolean; user: string | null; csrf: string | null; server: string | null; version: string | null; language?: Locale }>('/auth/state');
    if (s.language === 'en' || s.language === 'de') setLocale(s.language);
    useAuth.getState().set({ checked: true, setup: s.setup, user: s.user, csrf: s.csrf, server: s.server, version: s.version });
  } catch {
    useAuth.getState().set({ checked: true });
  }
}
