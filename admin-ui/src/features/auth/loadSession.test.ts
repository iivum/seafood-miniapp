import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useAuthStore } from './store';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() }, resetCsrf: vi.fn() }));

describe('刷新后台页面', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ username: null, role: null, hydrated: false });
  });

  it('等待服务端核验后才展示受保护页面', async () => {
    const data = { username: 'admin', role: 'ADMIN' };
    vi.mocked(api.get).mockResolvedValue({ data });
    expect(useAuthStore.getState().isAuthenticated()).toBe(false);
    expect(await useAuthStore.getState().loadSession()).toEqual(data);
    expect(api.get).toHaveBeenCalledWith('/admin/auth/session');
    expect(useAuthStore.getState().isAuthenticated()).toBe(true);
  });

  it('过期时忽略以前版本缓存的管理员身份', async () => {
    localStorage.setItem('seafood-admin-auth', '{"state":{"username":"old","role":"ADMIN"}}');
    vi.mocked(api.get).mockRejectedValue(new Error('expired'));
    expect(await useAuthStore.getState().loadSession()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ hydrated: true, username: null, role: null });
    localStorage.removeItem('seafood-admin-auth');
  });

  it('普通顾客身份无权进入', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { username: 'buyer', role: 'CUSTOMER' } });
    expect(await useAuthStore.getState().loadSession()).toBeNull();
    expect(useAuthStore.getState().isAuthenticated()).toBe(false);
  });
});
