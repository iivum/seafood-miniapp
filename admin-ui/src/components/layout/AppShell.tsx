import { useState } from 'react';
import { Toaster, useToast } from '@/components/ui/toaster';
import { NavLink, Outlet, ScrollRestoration, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Package, ShoppingCart, LogOut, Fish, Undo2, Images } from 'lucide-react';
import { useAuthStore } from '@/features/auth/store';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/admin/dashboard', label: '仪表盘', icon: LayoutDashboard },
  { to: '/admin/products', label: '商品', icon: Package },
  { to: '/admin/orders', label: '订单', icon: ShoppingCart },
  { to: '/admin/refunds', label: '退款审核', icon: Undo2 },
  { to: '/admin/banners', label: '轮播图', icon: Images },
] as const;

export function AppShell() {
  const username = useAuthStore((s) => s.username);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  const [leaving, setLeaving] = useState(false);
  const toast = useToast();
  const handleLogout = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await logout();
      navigate('/admin/login', { replace: true });
    } catch {
      toast.error('退出失败，请检查网络后重试');
      setLeaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg md:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-border bg-surface text-fg md:sticky md:top-0 md:h-screen md:w-60 md:border-b-0 md:border-r">
        <div className="flex h-14 items-center gap-2 border-b border-border px-4 md:h-16">
          <Fish className="h-6 w-6 text-accent" />
          <span className="font-display text-lg font-semibold">海鲜后台</span>
          <span
            className="whitespace-nowrap rounded-md bg-accent-soft px-2 py-1 text-xs font-medium text-fg"
            title="付款与退款仅更新订单状态，不会发生真实资金转移"
          >模拟支付</span>
          <Button variant="ghost" size="sm" className="ml-auto md:hidden" onClick={handleLogout} disabled={leaving}>
            <LogOut className="mr-1 h-4 w-4" />退出登录
          </Button>
        </div>
        <nav className="flex overflow-x-auto p-1 md:block md:flex-1 md:space-y-1 md:p-3" aria-label="主导航">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex shrink-0 flex-1 flex-col items-center gap-1 rounded-md px-1 py-2 text-xs transition-colors md:flex-row md:gap-3 md:px-3 md:text-base',
                  isActive
                    ? 'bg-accent-soft text-fg'
                    : 'text-muted hover:bg-soft hover:text-fg',
                )
              }
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="hidden border-t border-border p-3 text-sm text-muted md:block">
          <div className="mb-2 px-3">{username ?? '未登录'}</div>
          <Button
            variant="ghost"
            className="w-full justify-start text-muted hover:bg-soft hover:text-fg"
            onClick={handleLogout}
            disabled={leaving}
          >
            <LogOut className="mr-2 h-4 w-4" /> 退出登录
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-3 sm:p-6">
        <Outlet />
      </main>
      <Toaster />
      <ScrollRestoration />
    </div>
  );
}

export default AppShell;
