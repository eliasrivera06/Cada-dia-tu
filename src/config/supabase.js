import { createClient } from '@supabase/supabase-js';

let cachedClient = null;
let cachedSignature = '';

function readEnv() {
  const testEnv = globalThis.__CDT_TEST_ENV__ || null;
  if (testEnv) {
    return {
      url: String(testEnv.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      publishableKey: String(testEnv.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
    };
  }
  const metaEnv = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
  return {
    url: String(metaEnv.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    publishableKey: String(metaEnv.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
  };
}

export function getSupabaseConfig() {
  return readEnv();
}

export function isSupabaseConfigured() {
  const { url, publishableKey } = readEnv();
  if (!url || !publishableKey) return false;
  if (url.includes('YOUR_') || publishableKey.includes('YOUR_')) return false;
  return /^https?:\/\/.+/.test(url);
}

export function getSupabaseClient() {
  if (!isSupabaseConfigured()) return null;
  const { url, publishableKey } = readEnv();
  const sig = `${url}|${publishableKey}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = createClient(url, publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
    cachedSignature = sig;
  }
  return cachedClient;
}

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Invoca la Edge Function `calendar-api` enviando la credencial pública
 * en Authorization/apikey y, cuando corresponde, el token privado en X-Editor-Token
 * (nunca en query params ni logs).
 */
export async function callCalendarApi(payload, editToken = '', fetchImpl = globalThis.fetch) {
  const { url, publishableKey } = readEnv();
  if (!isSupabaseConfigured()) {
    throw new ApiError(
      'Falta configurar las credenciales de Supabase (VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY).',
      { status: 503, code: 'SUPABASE_NOT_CONFIGURED' }
    );
  }

  // Asegura la inicialización del SDK oficial de Supabase
  getSupabaseClient();

  const headers = {
    'Content-Type': 'application/json',
    apikey: publishableKey,
    Authorization: `Bearer ${publishableKey}`
  };
  if (editToken) {
    headers['X-Editor-Token'] = editToken;
  }

  let res;
  try {
    res = await fetchImpl(`${url}/functions/v1/calendar-api`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
  } catch {
    throw new ApiError(
      'No hay conexión con el servidor de Supabase. Verifica tu internet e inténtalo de nuevo.',
      { status: 0, code: 'NETWORK_ERROR' }
    );
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (res.status === 401
        ? 'El enlace privado no es válido o no tienes permiso para editar este calendario.'
        : 'Ocurrió un problema al comunicarnos con la nube.');
    throw new ApiError(message, {
      status: res.status,
      code: (data && data.code) || (res.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR'),
      details: data
    });
  }

  return data;
}
