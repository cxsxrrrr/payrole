import axios from 'axios';
import { getToken } from '@clerk/react';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

/* ── Caché ligera para GET: deduplica peticiones en vuelo y evita refetch redundante ── */
const DEFAULT_TTL = 15000;
const responseCache = new Map(); // key -> { data, expires }
const inflight = new Map(); // key -> Promise<{ data }>
let cacheEpoch = 0;

export function clearApiCache() {
  responseCache.clear();
  inflight.clear();
  cacheEpoch += 1;
}

function serializeParams(params) {
  if (!params) return '';
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

function withSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new axios.CanceledError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new axios.CanceledError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

/**
 * GET con caché en memoria (TTL por defecto 15 s, configurable por llamada).
 * - Peticiones idénticas concurrentes comparten una sola llamada de red.
 * - Cualquier mutación (POST/PATCH/PUT/DELETE) invalida toda la caché.
 * - `force: true` ignora la caché y vuelve a pedir al servidor.
 */
export function getCached(url, config = {}, options = {}) {
  const { ttl = DEFAULT_TTL, force = false } = options;
  const { signal, ...rest } = config;
  const key = `${url}?${serializeParams(rest.params)}`;

  if (!force) {
    const hit = responseCache.get(key);
    if (hit && hit.expires > Date.now()) {
      return withSignal(Promise.resolve({ data: hit.data }), signal);
    }
    const pending = inflight.get(key);
    if (pending) return withSignal(pending, signal);
  }

  const epoch = cacheEpoch;
  const request = api
    .get(url, rest)
    .then((res) => {
      if (epoch === cacheEpoch) {
        responseCache.set(key, { data: res.data, expires: Date.now() + ttl });
      }
      return { data: res.data };
    })
    .finally(() => {
      if (inflight.get(key) === request) inflight.delete(key);
    });

  inflight.set(key, request);
  return withSignal(request, signal);
}

/**
 * Devuelve todos los elementos de un endpoint paginado (page_size=100, hasta 20 páginas),
 * reutilizando `getCached` por página. Útil para selects/catálogos que deben estar completos.
 */
export async function getAllCached(url, params = {}, options = {}) {
  const { ttl = 60000, force = false, pageSize = 100 } = options;
  const first = await getCached(
    url,
    { params: { ...params, page_size: pageSize, page: 1 } },
    { ttl, force }
  );
  const data = first.data;
  if (Array.isArray(data)) return data;

  const results = [...(data?.results || [])];
  let page = 2;
  let hasNext = Boolean(data?.next);
  while (hasNext && page <= 20) {
    const nextRes = await getCached(
      url,
      { params: { ...params, page_size: pageSize, page } },
      { ttl, force }
    );
    const nextData = nextRes.data;
    const chunk = nextData?.results || [];
    if (!chunk.length) break;
    results.push(...chunk);
    hasNext = Boolean(nextData?.next);
    page += 1;
  }
  return results;
}

export function isCanceled(error) {
  return (
    axios.isCancel(error) ||
    error?.code === 'ERR_CANCELED' ||
    error?.name === 'CanceledError'
  );
}

api.interceptors.request.use(async (config) => {
  const method = (config.method || 'get').toLowerCase();
  if (method !== 'get' && method !== 'head' && method !== 'options') {
    clearApiCache();
  }
  try {
    const sessionToken = await getToken();
    if (sessionToken) {
      config.headers.Authorization = `Bearer ${sessionToken}`;
      return config;
    }
  } catch {
    /* Clerk no disponible o sesión ausente: se prueba el fallback de token */
  }
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Token ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || 'get').toLowerCase();
    if (method !== 'get' && method !== 'head' && method !== 'options') {
      clearApiCache();
    }
    return response;
  },
  (error) => {
    if (error.response?.status === 401 && !error.config?.url?.includes('/login')) {
      localStorage.removeItem('token');
      clearApiCache();
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export function errorMessage(error, fallback = 'Ha ocurrido un problema.') {
  const data = error?.response?.data;
  if (typeof data === 'string') return data;
  if (data && typeof data === 'object') {
    const first = Array.isArray(data) ? data[0] : Object.values(data)[0];
    if (first) return String(first);
  }
  if (data?.detail) return data.detail;
  if (data?.error) return data.error;
  return fallback;
}

export default api;
