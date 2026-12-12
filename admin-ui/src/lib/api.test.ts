import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { api, resetCsrf } from './api';
import { useAuthStore } from '@/features/auth/store';

const originalAdapter = api.defaults.adapter;

function response(config: InternalAxiosRequestConfig, data: unknown, status = 200) {
  return { config, status, statusText: String(status), headers: {}, data };
}

describe('后台请求鉴权', () => {
  beforeEach(() => {
    useAuthStore.setState({ username: 'admin', role: 'ADMIN', hydrated: true });
    resetCsrf();
  });
  afterEach(() => { api.defaults.adapter = originalAdapter; });

  it('登录和读取无需 CSRF，写操作共享校验值，不带可读的令牌', async () => {
    const calls: InternalAxiosRequestConfig[] = [];
    api.defaults.adapter = async (config) => {
      calls.push(config);
      return response(config, { csrfToken: 'csrf' });
    };
    await api.post('/admin/auth/cookie-login', {});
    await api.get('/admin/orders');
    await Promise.all([api.post('/admin/orders/a/ship'), api.post('/admin/orders/b/ship')]);
    expect(calls.map(({ url }) => url)).toEqual([
      '/admin/auth/cookie-login', '/admin/orders', '/admin/auth/csrf',
      '/admin/orders/a/ship', '/admin/orders/b/ship',
    ]);
    expect(calls.map(({ headers }) => headers.get('X-CSRF-Token')))
      .toEqual([undefined, undefined, undefined, 'csrf', 'csrf']);
    expect(calls.every((c) => c.withCredentials && !c.headers.has('Authorization'))).toBe(true);
  });

  it('明确拒绝的 CSRF 请求只重试一次', async () => {
    const headers: unknown[] = [];
    let csrfCalls = 0;
    api.defaults.adapter = async (config) => {
      if (config.method === 'get') return response(config, { csrfToken: String(++csrfCalls) });
      headers.push(config.headers.get('X-CSRF-Token'));
      throw new AxiosError('csrf', 'ERR', config, null, response(config, { code: 'CSRF_TOKEN_MISMATCH' }, 403));
    };
    await expect(api.post('/admin/orders/a/ship')).rejects.toThrow();
    expect(headers).toEqual(['1', '2']);
  });

  it('身份过期时退出，禁止重放业务写操作', async () => {
    const write = vi.fn();
    api.defaults.adapter = async (config) => {
      if (config.method === 'get') return response(config, { csrfToken: 'csrf' });
      write();
      throw new AxiosError('auth', 'ERR', config, null, response(config, { message: '会话过期' }, 401));
    };
    await expect(api.post('/admin/orders/a/ship')).rejects.toThrow('会话过期');
    expect(write).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated()).toBe(false);
  });
});
