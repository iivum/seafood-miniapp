import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { useAuthStore } from './store';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  resetCsrf: vi.fn(),
}));

describe('管理员会话', () => {
  const store = () => useAuthStore.getState();
  beforeEach(() => {
    vi.resetAllMocks();
    store().clear();
  });

  it('登录后从服务端读取用户，不在本地存放身份令牌', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { username: 'manager', role: 'ADMIN' } });
    const input = { username: 'admin', password: 'test-password' };
    await store().login(input);
    expect(api.post).toHaveBeenCalledWith('/admin/auth/cookie-login', input);
    expect(api.get).toHaveBeenCalledWith('/admin/auth/session');
    expect(store().isAuthenticated()).toBe(true);
    expect(store().username).toBe('manager');
    expect(localStorage.getItem('seafood-admin-auth')).toBeNull();
  });

  it('登录请求成功后仍须有有效会话', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('cookie rejected'));
    await expect(store().login({ username: 'admin', password: 'password' })).rejects.toThrow();
    expect(store().isAuthenticated()).toBe(false);
  });

  it('登出清除含订单地址的缓存和本地登录态', async () => {
    useAuthStore.setState({ username: 'admin', role: 'ADMIN', hydrated: true });
    queryClient.setQueryData(['order', 'id'], { address: 'test' });
    await store().logout();
    expect(api.post).toHaveBeenCalledWith('/admin/auth/logout');
    expect(store().isAuthenticated()).toBe(false);
    expect(queryClient.getQueryData(['order', 'id'])).toBeUndefined();
  });

  it('登出请求断网时提示失败并保留重试能力', async () => {
    useAuthStore.setState({ username: 'admin', role: 'ADMIN', hydrated: true });
    vi.mocked(api.post).mockRejectedValue(new Error('offline'));
    await expect(store().logout()).rejects.toThrow('offline');
    expect(store().isAuthenticated()).toBe(true);
  });
});
