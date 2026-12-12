import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { renderWithProviders } from '@/test/test-utils';
import LoginPage from './LoginPage';

const login = vi.fn();
vi.mock('./queries', () => ({ useLogin: () => ({ mutateAsync: login, isPending: false }) }));

async function submit(from = '/admin/products') {
  const user = userEvent.setup();
  renderWithProviders(
    <Routes>
      <Route path="/admin/login" element={<LoginPage />} />
      <Route path="/admin/products" element={<div>商品管理</div>} />
      <Route path="/admin/dashboard" element={<div>仪表盘</div>} />
    </Routes>,
    { route: '/admin/login?from=' + encodeURIComponent(from) },
  );
  await user.type(screen.getByLabelText('用户名'), 'admin');
  await user.type(screen.getByLabelText('密码'), 'password');
  await user.click(screen.getByRole('button', { name: '登录' }));
}

describe('后台登录流程', () => {
  beforeEach(() => {
    login.mockReset();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('成功后跳回原业务页', async () => {
    await submit();
    expect(login).toHaveBeenCalledWith({ username: 'admin', password: 'password' });
    expect(await screen.findByText('商品管理')).toBeInTheDocument();
  });

  it('忽略站外跳转目标', async () => {
    await submit('//other.example/');
    expect(await screen.findByText('仪表盘')).toBeInTheDocument();
  });

  it('凭据无效时保留用户名、清空密码并允许立即重试', async () => {
    login.mockRejectedValueOnce(Object.assign(new Error('登录失败'), { status: 401 }));
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('用户名或密码错误');
    expect(screen.getByLabelText('用户名')).toHaveValue('admin');
    expect(screen.getByLabelText('密码')).toHaveValue('');
    expect(screen.getByRole('button', { name: '登录' })).toBeEnabled();
  });

  it.each([[423, '账户'], [429, 'IP']] as const)('服务端返回 %i 后显示锁定倒计时', async (status, label) => {
    login.mockRejectedValueOnce(Object.assign(new Error('锁定'), { status }));
    await submit();
    expect(await screen.findByRole('status')).toHaveTextContent(label);
    expect(screen.getByLabelText('密码')).toBeDisabled();
    expect(screen.getByRole('button', { name: /锁定中/ })).toBeDisabled();
  });

  it('临时限流按真实剩余时间倒计时，不提示账户或 IP 锁定', async () => {
    login.mockRejectedValueOnce(Object.assign(new Error('请求过多'), {
      status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 12,
    }));
    await submit();
    expect(await screen.findByRole('status')).toHaveTextContent('请求过于频繁');
    expect(screen.getByRole('button', { name: '请稍候 (0:12)' })).toBeDisabled();
    expect(screen.queryByText(/已被锁定/)).not.toBeInTheDocument();
  });

  it('已有账户锁定时间不重新从 15 分钟计时', async () => {
    login.mockRejectedValueOnce(Object.assign(new Error('账户锁定'), {
      status: 423, code: 'ACCOUNT_LOCKED', retryAfterSeconds: 73,
    }));
    await submit();
    expect(await screen.findByRole('status')).toHaveTextContent('剩余 1 分 13 秒');
  });
});
