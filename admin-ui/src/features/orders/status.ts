import type { OrderStatusCode } from '@/types/api';

export const STATUS_VARIANT: Record<OrderStatusCode, 'warning' | 'info' | 'success' | 'secondary' | 'destructive' | 'outline'> = {
  PENDING: 'warning',
  PAID: 'info',
  SHIPPED: 'success',
  COMPLETED: 'secondary',
  CANCELLED: 'destructive',
  REFUNDING: 'outline',
  REFUNDED: 'secondary',
};

export const STATUS_LABEL: Record<OrderStatusCode, string> = {
  PENDING: '待付款',
  PAID: '待发货',
  SHIPPED: '已发货',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDING: '退款中',
  REFUNDED: '已退款',
};
