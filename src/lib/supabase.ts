import { createClient } from '@supabase/supabase-js';

// Standard Vite or Next.js environment access
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
  '';

const supabaseKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  '';

export const APP_SESSION_STORAGE_KEY = 'apni_estate_app_session_token';

export function getAppSessionToken(): string {
  try {
    return localStorage.getItem(APP_SESSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setAppSessionToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(APP_SESSION_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(APP_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isValidUuid(id?: string | null): boolean {
  if (!id || typeof id !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id.trim());
}

export const isSupabaseUrlConfigured = Boolean(
  supabaseUrl &&
  supabaseUrl !== 'https://your-project-id.supabase.co' &&
  supabaseUrl.trim() !== ''
);

export const isSupabaseKeyConfigured = Boolean(
  supabaseKey &&
  supabaseKey !== 'your-anon-key-here' &&
  supabaseKey.trim() !== ''
);

export const isSupabaseConfigured = Boolean(
  isSupabaseUrlConfigured && isSupabaseKeyConfigured
);

export const getSupabaseConfigStatus = (): string => {
  if (!isSupabaseUrlConfigured && !isSupabaseKeyConfigured) {
    return 'URL and KEY missing';
  }
  if (!isSupabaseUrlConfigured) {
    return 'URL missing';
  }
  if (!isSupabaseKeyConfigured) {
    return 'KEY missing';
  }
  return 'configured';
};

// Custom fetch injects x-apni-session header so Postgres RLS & RPCs authenticate
// both license holders and studio owners cleanly across browsers and devices.
const sessionAwareFetch: typeof fetch = (input, init) => {
  const token = getAppSessionToken();
  const headers = new Headers(init?.headers || {});
  if (token) {
    headers.set('x-apni-session', token);
  }
  return fetch(input, {
    ...init,
    headers
  });
};

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    global: {
      fetch: sessionAwareFetch,
    },
  }
);
