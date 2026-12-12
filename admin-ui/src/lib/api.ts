import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';
import type { ApiError } from '@/types/api';
import { useAuthStore } from '@/features/auth/store';

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 15_000,
});

// 会话凭证只由浏览器携带。共享并发写请求对同一会话的 CSRF 查询。
let csrf: Promise<string> | null = null;
export function resetCsrf() {
  csrf = null;
}

function getCsrf() {
  if (!csrf) {
    const request = api.get<{ csrfToken: string }>('/admin/auth/csrf').then(({ data }) => {
      if (!data.csrfToken) throw new Error('未取得操作凭证，请重试');
      return data.csrfToken;
    });
    csrf = request;
    request.catch(() => { if (csrf === request) resetCsrf(); });
  }
  return csrf;
}

api.interceptors.request.use(async (config) => {
  if (!['get', 'head', 'options'].includes(config.method ?? 'get')
      && config.url !== '/admin/auth/cookie-login') {
    config.headers.set('X-CSRF-Token', await getCsrf());
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiError>) => {
    const original = error.config as (typeof error.config & { _csrfRetry?: boolean });
    const status = error.response?.status;
    const body = error.response?.data;
    if (status === 403 && body?.code === 'CSRF_TOKEN_MISMATCH') {
      // 服务端在执行业务前拒绝了该请求，最多重取凭证一次。
      if (original && !original._csrfRetry) {
        original._csrfRetry = true;
        resetCsrf();
        return api.request(original);
      }
    } else if ((status === 401 || status === 403) && original?.url !== '/admin/auth/cookie-login') {
      useAuthStore.getState().clear();
    }
    if (body?.message) error.message = body.message;
    else if (!status && axios.isAxiosError(error)) error.message = '连接失败，请检查网络后重试';
    throw error;
  },
);

export type RequestConfig = AxiosRequestConfig;
