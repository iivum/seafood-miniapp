import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, Link } from 'react-router-dom';
import { Truck, Printer, Undo2 } from 'lucide-react';
import { ordersApi } from './api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { formatDateTime, formatPrice } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Shipment } from '@/types/api';
import { ShipmentDialog } from './ShipmentDialog';
import { refreshOrders } from './cache';
import { STATUS_LABEL, STATUS_VARIANT } from './status';
import { OrderTrackingTimeline } from './OrderTrackingTimeline';

const shippingMethods: Record<string, string> = { FREE: '免运费', SF: '顺丰速运', ZTO: '中通快递' };
type Action = 'ship' | 'tracking' | 'cancel';

export function OrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const listPath = '/admin/orders' + useLocation().search;
  const [action, setAction] = useState<Action | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['order-detail', id],
    queryFn: () => ordersApi.detail(id),
    enabled: Boolean(id),
    staleTime: 0,
  });

  const mutation = useMutation({
    mutationFn: async ({ kind, tracking }: { kind: Action; tracking?: Shipment }) => {
      if (kind === 'cancel') return ordersApi.cancel(id);
      if (kind === 'tracking') {
        if (!tracking) throw new Error('请填写物流信息');
        return ordersApi.addTracking(id, tracking);
      }
      return tracking ? ordersApi.ship(id, tracking) : ordersApi.ship(id);
    },
    onSuccess: (_, { kind }) => {
      toast.success({ cancel: '订单已取消', tracking: '物流已补录', ship: '订单已发货' }[kind]);
      setAction(null);
      return refreshOrders(queryClient);
    },
    onError: (err: Error) => {
      toast.error(err.message || '操作失败，请核对最新状态');
      setAction(null);
      void refreshOrders(queryClient);
    },
  });

  if (isLoading) {
    return (
      <div className="min-w-0 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>加载失败</CardTitle>
          <CardDescription>无法加载订单详情</CardDescription>
        </CardHeader>
        <CardContent className="flex gap-2">
          <Button onClick={() => void refetch()}>重试</Button>
          <Button variant="outline" onClick={() => navigate(listPath)}>
            返回列表
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { order, customer, items } = data;
  const address = order.shippingAddress;
  const refundsPath = '/admin/refunds?orderId=' + encodeURIComponent(id) + '&status='
    + (order.status === 'REFUNDING' ? 'REQUESTED' : order.status === 'REFUNDED' ? 'APPROVED' : 'REJECTED');
  const busy = mutation.isPending;
  const amountLabel = order.status === 'PENDING' ? '应付金额'
    : order.status === 'CANCELLED' || order.status === 'REFUNDED' ? '原订单金额' : '模拟付款金额';
  const refund = order.latestRefund;

  return (
    <div className="space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to={listPath} className="text-sm text-muted hover:underline">
            ← 返回订单列表
          </Link>
          <h1 className="text-2xl font-semibold">订单详情</h1>
          <p className="text-sm text-muted">
            订单号：<span className="break-all font-mono">{order.id}</span>
          </p>
        </div>
        <Badge variant={STATUS_VARIANT[order.status]}>{STATUS_LABEL[order.status]}</Badge>
      </div>

      {/* 3 列布局 — 桌面 lg:grid-cols-3,移动端堆叠 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[1.2fr_1.1fr_1fr]">
        {/* 左:订单商品 + 金额明细 */}
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>订单商品</CardTitle>
              <CardDescription>共 {items.reduce((sum, item) => sum + item.quantity, 0)} 件</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <li key={item.productId} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <p className="break-all font-medium">{item.productName}</p>
                      <p className="text-sm text-muted">{formatPrice(item.unitPrice)} × {item.quantity}</p>
                    </div>
                    <span className="shrink-0 font-medium tabular-nums" aria-label="小计">
                      {formatPrice(Number(item.unitPrice) * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>金额明细</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted">商品总额</span>
                <span>{formatPrice(order.subtotal ?? items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">配送费</span>
                <span>{formatPrice(order.shippingFee)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">优惠</span>
                <span>{Number(order.discount) > 0 ? '−' : ''}{formatPrice(order.discount)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1 font-semibold">
                <span>{amountLabel}</span>
                <span>{formatPrice(order.totalAmount)}</span>
              </div>
              {refund && refund.status !== 'REJECTED' && (
                <div className="flex justify-between">
                  <span>{refund.status === 'APPROVED' ? '模拟退款金额' : '申请退款金额'}</span>
                  <span>{formatPrice(refund.amount)}</span>
                </div>
              )}
              <p className="text-sm text-muted">付款和退款均为模拟，不会实际扣款或到账。</p>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>收货地址</CardTitle>
              <CardDescription>下单时保存的收货信息</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 break-words text-sm">
              {address ? (
                <div>
                  <p className="mb-1 font-medium">{address.name} {address.phone}</p>
                  <p>{[address.province, address.city, address.district, address.detail].filter(Boolean).join(' ')}</p>
                </div>
              ) : <p className="text-warning">此订单未保存收货地址，发货前请联系顾客核实。</p>}
              <p>配送方式 {shippingMethods[order.shippingMethod ?? ''] ?? order.shippingMethod ?? '未记录'}</p>
              <div className="space-y-1 border-t border-border pt-3">
                <h3 className="text-muted">订单备注</h3>
                <p className="whitespace-pre-wrap break-all">{order.remark || '无备注'}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>下单账户</CardTitle></CardHeader>
            <CardContent className="space-y-1 break-all text-sm">
              <p>{customer ? customer.nickname || '未设置昵称' : '账户已不可用'}</p>
              <p className="font-mono text-muted">{order.userId}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>订单时间</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>
                <span className="text-muted">创建:</span> {formatDateTime(order.createdAt)}
              </div>
              <div>
                <span className="text-muted">更新:</span> {formatDateTime(order.updatedAt)}
              </div>
              {order.cancelReason ? (
                <div>
                  <span className="text-muted">取消原因:</span> {order.cancelReason === 'admin' ? '管理员取消' : order.cancelReason === 'user' ? '顾客取消' : order.cancelReason}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <OrderTrackingTimeline order={order} />
          <Card>
            <CardContent className="space-y-3 pt-6">
              {order.status === 'PAID' && order.shipReminderAt && (
                <p className="text-sm text-warning">顾客已于 {formatDateTime(order.shipReminderAt)} 提醒发货</p>
              )}
              {order.status === 'PAID' && (
                <Button disabled={busy} className="w-full" onClick={() => setAction('ship')}>
                  <Truck className="mr-2 h-4 w-4" />发货
                </Button>
              )}
              {order.status === 'SHIPPED' && !order.tracking && (
                <Button disabled={busy} className="w-full" onClick={() => setAction('tracking')}>补录物流</Button>
              )}
              {order.status === 'PENDING' && (
                <Button disabled={busy} variant="outline" className="w-full" onClick={() => setAction('cancel')}>
                  取消订单
                </Button>
              )}
              {['PAID', 'SHIPPED', 'COMPLETED'].includes(order.status) && (
                <Button variant="outline" className="w-full" asChild>
                  <a href={`/api/admin/orders/${encodeURIComponent(id)}/print-picklist`} target="_blank" rel="noopener noreferrer">
                    <Printer className="mr-2 h-4 w-4" />打印拣货单
                  </a>
                </Button>
              )}
              {order.status === 'REFUNDING' && (
                <div className="space-y-1">
                  <h3 className="font-semibold">退款审核中</h3>
                  <p className="text-sm text-muted">用户已申请退款，请前往退款管理审核</p>
                </div>
              )}
              {order.latestRefund?.status === 'REJECTED' && (
                <p className="break-all text-sm text-muted">上次退款已拒绝，{order.latestRefund.rejectReason || '未填写原因'}</p>
              )}
              {(order.latestRefund || order.refundId || order.status === 'REFUNDING' || order.status === 'REFUNDED') && (
                <Button variant="outline" className="w-full" onClick={() => navigate(refundsPath)}>
                  <Undo2 className="mr-2 h-4 w-4" />
                  {order.status === 'REFUNDING' ? '前往退款管理' : '查看退款记录'}
                </Button>
              )}
              {order.status === 'CANCELLED' && <p className="text-sm text-muted">订单已取消，无需发货。</p>}
            </CardContent>
          </Card>
        </div>
      </div>
      {(action === 'ship' || action === 'tracking') && (
        <ShipmentDialog ids={[id]} mode={action} busy={busy} onClose={() => setAction(null)}
          onConfirm={(tracking) => mutation.mutate({ kind: action, tracking })} />
      )}
      <Dialog open={action === 'cancel'} onOpenChange={(open) => { if (!open && !busy) setAction(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>取消待付款订单</DialogTitle>
            <DialogDescription className="break-all">
              订单 {id} 将关闭，库存将退回。取消后顾客需要重新下单。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setAction(null)}>保留订单</Button>
            <Button disabled={busy} variant="destructive" onClick={() => mutation.mutate({ kind: 'cancel' })}>
              确认取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default OrderDetailPage;
