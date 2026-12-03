import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

interface RetryableAxiosRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

function getConfiguredApiOrigin(): string {
  const raw = (
    import.meta.env.VITE_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    ''
  ).trim();

  if (!raw || !/^https?:\/\//i.test(raw)) {
    return '';
  }

  return raw.replace(/\/api\/?$/, '').replace(/\/+$/, '');
}

export function resolveApiBaseUrl(): string {
  const origin = getConfiguredApiOrigin();
  if (origin) {
    return `${origin}/api`;
  }

  const rawBase = (import.meta.env.VITE_API_BASE_URL || '').trim();
  if (rawBase && rawBase.startsWith('/')) {
    return rawBase.replace(/\/+$/, '') || '/api';
  }

  return '/api';
}

export function resolveBackendUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getConfiguredApiOrigin();
  return origin ? `${origin}${normalizedPath}` : normalizedPath;
}

export function resolveSocketOrigin(): string {
  const origin = getConfiguredApiOrigin();
  if (origin) {
    return origin;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let refreshPromise: Promise<void> | null = null;

const NON_RETRYABLE_AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/verify-email',
  '/auth/resend-verification',
  '/auth/forgot-password',
  '/auth/reset-password',
];

function isNonRetryableAuthEndpoint(url?: string): boolean {
  if (!url) {
    return false;
  }
  return NON_RETRYABLE_AUTH_PATHS.some((path) => url.includes(path));
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as
      | RetryableAxiosRequestConfig
      | undefined;

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isNonRetryableAuthEndpoint(originalRequest.url)
    ) {
      originalRequest._retry = true;

      try {
        if (!refreshPromise) {
          refreshPromise = apiClient
            .post('/auth/refresh')
            .then(() => undefined)
            .finally(() => {
              refreshPromise = null;
            });
        }

        await refreshPromise;
        return await apiClient(originalRequest);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);
