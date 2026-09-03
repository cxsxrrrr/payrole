import axios from 'axios';
import { getToken } from '@clerk/react';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(async (config) => {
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
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !error.config?.url?.includes('/login')) {
      localStorage.removeItem('token');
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
