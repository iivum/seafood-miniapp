import type { OrderResponse } from '@/types/api';

export interface TimelineStage {
  at: string | null;
  done: boolean;
}

export interface TimelineStages {
  shipped: TimelineStage;
  inTransit: TimelineStage;
  delivered: TimelineStage;
}

// 轨迹可以缺失或乱序，只采纳明确的事件时间。
export function computeTimelineStages(order: OrderResponse): TimelineStages {
  const events = order.tracking?.events ?? [];
  const shipped = events.find((event) => event.status === 'SHIPPED');
  const transit = events.find((event) => event.status === 'IN_TRANSIT');
  const delivered = events.find((event) => event.status === 'DELIVERED');
  return {
    shipped: {
      at: shipped?.at ?? null,
      done: Boolean(shipped || transit || delivered) || ['SHIPPED', 'COMPLETED'].includes(order.status),
    },
    inTransit: { at: transit?.at ?? null, done: Boolean(transit) },
    delivered: { at: delivered?.at ?? null, done: Boolean(delivered) || order.status === 'COMPLETED' },
  };
}

export function shouldShowTimeline(order: OrderResponse): boolean {
  return ['SHIPPED', 'COMPLETED'].includes(order.status)
    || (['REFUNDING', 'REFUNDED'].includes(order.status) && Boolean(order.tracking));
}
