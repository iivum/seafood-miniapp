import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { renderWithProviders } from '@/test/test-utils';
import OrderDetailPage from './OrderDetailPage';
import { ordersApi } from './api';
import { useAuthStore } from '../auth/store';

vi.mock('./api', () => ({
  ordersApi: {
    list: vi.fn(),
    detail: vi.fn(),
    ship: vi.fn(),
    batchShip: vi.fn(),
    exportCsv: vi.fn(),
  },
}));

const mockOrdersApi = ordersApi as unknown as {
  detail: ReturnType<typeof vi.fn>;
  ship: ReturnType<typeof vi.fn>;
};

const paidDetail = {
  order: {
    id: 'o1', userId: 'u1', totalAmount: '50.00', status: 'PAID' as const,
    items: [{ productId: 'p1', productName: 'X', unitPrice: '50', quantity: 1 }],
    cancelReason: null, createdAt: '2026-06-13T00:00:00Z', updatedAt: '2026-06-13T00:00:00Z',
  },
  customer: {
    id: 'u1', openId: null, nickname: '张三', avatarUrl: '', role: 'CUSTOMER',
    phone: '13800000000', addresses: [],
    createdAt: '2026-01-01T00:00:00Z',
  },
  items: [
    { productId: 'p1', productName: '三文鱼', unitPrice: '50', quantity: 1,
      product: { id: 'p1', name: '三文鱼', description: '', price: '50', stock: 10, category: '鱼类', imageUrl: '', status: 'ACTIVE' as const, onSale: true, createdAt: '', updatedAt: '' } },
  ],
};

const shippedDetail = {
  ...paidDetail,
  order: {
    ...paidDetail.order, status: 'SHIPPED' as const,
    tracking: { carrier: '顺丰', trackingNumber: 'SF123', events: [
      { at: '2026-06-13T10:00:00Z', status: 'SHIPPED', location: '上海', description: '已发货' },
    ] },
  },
};

/**
 * v2 视觉 4.18 — OrderDetailPage 契约测试。
 *
 * 关键修复(2026-06-14):useParams<{id: string}>() 必须在带 `:id` param
 * 的 Route 上下文才能拿到。早期测试用裸 MemoryRouter + 顶层
 * initialEntries,useParams 返 {},query enabled=false,组件卡 Skeleton。
 * 修复:用 `<Routes><Route path="orders/:id" element={...} /></Routes>` 包装,
 * 让 useParams 拿到 id。
 */
function renderDetailPage(options: { initialEntries: string[] } = { initialEntries: ['/admin/orders/o1'] }) {
  return renderWithProviders(
    <Routes>
      <Route path="admin/orders/:id" element={<OrderDetailPage />} />
    </Routes>,
    {
      authenticated: true,
      ...options,
    }
  );
}

describe('OrderDetailPage 4.18 — 3 列布局契约', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ username: 'admin', role: 'ADMIN', hydrated: true });
  });

  it('renders 返回订单列表 link on loaded PAID order', async () => {
    mockOrdersApi.detail.mockResolvedValue(paidDetail);
    renderDetailPage();
    // 返回列表是 <Link>→ <a> (role: link),不是 button
    expect(await screen.findByRole('link', { name: /返回.*列表/ })).toBeInTheDocument();
  });

  it('使用收货和商品快照，账户与商品已删除时仍能核对订单及金额', async () => {
    mockOrdersApi.detail.mockResolvedValue({
      customer: null,
      items: [{ ...paidDetail.items[0], product: null }],
      order: {
        ...paidDetail.order,
        shippingAddress: { name: '小林', phone: '13800000001', city: '厦门市', detail: '海滨路1号' },
        shippingMethod: 'SF', remark: '请轻放 <到门口联系>',
        subtotal: 50, shippingFee: 5, discount: 3, totalAmount: 52,
      },
    });
    renderDetailPage();
    expect(await screen.findByText('小林 13800000001')).toBeInTheDocument();
    expect(screen.getByText('模拟付款金额')).toBeInTheDocument();
    expect(screen.getByText(/不会实际扣款或到账/)).toBeInTheDocument();
    for (const value of ['厦门市 海滨路1号', '账户已不可用', '三文鱼', '请轻放 <到门口联系>', '¥5.00', '−¥3.00', '¥52.00']) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
  });

  it.each([
    ['REFUNDING', 'REQUESTED', '申请退款金额'],
    ['REFUNDED', 'APPROVED', '模拟退款金额'],
  ])('订单 %s 区分订单金额和部分退款金额', async (status, refundStatus, label) => {
    mockOrdersApi.detail.mockResolvedValue({
      ...paidDetail,
      order: { ...paidDetail.order, status, latestRefund: { status: refundStatus, amount: '12.30' } },
    });
    renderDetailPage();
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.getByText('¥12.30')).toBeInTheDocument();
    expect(screen.getByText(status === 'REFUNDED' ? '原订单金额' : '模拟付款金额')).toBeInTheDocument();
  });

  it('顾客催发货和上次退款拒绝原因可同时查看', async () => {
    mockOrdersApi.detail.mockResolvedValue({
      ...paidDetail,
      order: {
        ...paidDetail.order,
        shipReminderAt: '2026-06-13T10:00:00Z',
        latestRefund: { status: 'REJECTED', rejectReason: '请核对配送安排' },
      },
    });
    renderDetailPage();
    expect(await screen.findByText(/顾客已于.*18:00.*提醒发货/)).toBeInTheDocument();
    expect(screen.getByText(/请核对配送安排/)).toBeInTheDocument();
    expect(screen.queryByText('模拟退款金额')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看退款记录' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '发货' })).toBeEnabled();
  });

  it('历史待付款订单提示核实地址且无法执行发货', async () => {
    mockOrdersApi.detail.mockResolvedValue({ ...paidDetail, order: { ...paidDetail.order, status: 'PENDING' } });
    renderDetailPage();
    expect(await screen.findByText(/未保存收货地址/)).toBeInTheDocument();
    expect(screen.getByText('应付金额')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消订单' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '发货' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '打印拣货单' })).not.toBeInTheDocument();
  });

  it('PAID order: shows 发货 button, calls ship', async () => {
    const user = userEvent.setup();
    mockOrdersApi.ship.mockResolvedValue({ ...paidDetail.order, status: 'SHIPPED' });
    mockOrdersApi.detail.mockResolvedValue(paidDetail);
    renderDetailPage();
    const shipBtn = await screen.findByRole('button', { name: /发货/ });
    await user.click(shipBtn);
    expect(mockOrdersApi.ship).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: '确认发货' }));
    await waitFor(() => {
      expect(mockOrdersApi.ship).toHaveBeenCalledWith('o1');
    });
  });

  it('SHIPPED order: shows 已发货 timeline, hides PAID-only 发货 button', async () => {
    mockOrdersApi.detail.mockResolvedValue(shippedDetail);
    renderDetailPage();
    // 多处出现"已发货"(badge + timeline 节点),用 findAllByText
    expect((await screen.findAllByText('已发货')).length).toBeGreaterThan(0);
    // SHIPPED 已发过,PAID-only 发货按钮不显示
    expect(screen.queryByRole('button', { name: /^\s*发货\s*$/ })).not.toBeInTheDocument();
  });

  it('打印拣货单 button opens new window to /api/admin/orders/{id}/print-picklist', async () => {
    mockOrdersApi.detail.mockResolvedValue(paidDetail);
    renderDetailPage();
    const link = await screen.findByRole('link', { name: /打印拣货单/ });
    expect(link).toHaveAttribute('href', '/api/admin/orders/o1/print-picklist');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('REFUNDING order: shows 前往退款管理 button (navigates to /admin/refunds)', async () => {
    const refundingDetail = {
      ...paidDetail,
      order: { ...paidDetail.order, status: 'REFUNDING' as const },
    };
    mockOrdersApi.detail.mockResolvedValue(refundingDetail);
    renderDetailPage();
    // REFUNDING 显示退款审核中区域 + 前往退款管理按钮
    expect(await screen.findByRole('button', { name: /前往退款管理/ })).toBeInTheDocument();
  });

  it('OD ad-06: header 显示"订单号："标签前缀', async () => {
    mockOrdersApi.detail.mockResolvedValue(paidDetail);
    renderDetailPage();
    expect(await screen.findByText(/订单号：/)).toBeInTheDocument();
  });

  it('OD ad-06: REFUNDING 操作区显示退款审核提示区域', async () => {
    const refundingDetail = {
      ...paidDetail,
      order: { ...paidDetail.order, status: 'REFUNDING' as const },
    };
    mockOrdersApi.detail.mockResolvedValue(refundingDetail);
    renderDetailPage();
    expect(await screen.findByText('退款审核中')).toBeInTheDocument();
    expect(screen.getByText('用户已申请退款，请前往退款管理审核')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /前往退款管理/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^查看退款$/ })).not.toBeInTheDocument();
  });

  it('OD ad-06: REFUNDED 操作区显示"查看退款记录"按钮', async () => {
    const refundedDetail = {
      ...paidDetail,
      order: { ...paidDetail.order, status: 'REFUNDED' as const },
    };
    mockOrdersApi.detail.mockResolvedValue(refundedDetail);
    renderDetailPage();
    expect(await screen.findByRole('button', { name: /查看退款记录/ })).toBeInTheDocument();
  });

  it('OD ad-06: 操作区无 CardTitle "操作"', async () => {
    mockOrdersApi.detail.mockResolvedValue(paidDetail);
    renderDetailPage();
    await screen.findByRole('link', { name: /返回.*列表/ });
    expect(screen.queryByRole('heading', { name: /^操作$/ })).not.toBeInTheDocument();
  });
});
