import { Check, Circle, Truck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/utils';
import type { OrderResponse } from '@/types/api';
import { computeTimelineStages, shouldShowTimeline } from './timeline';

const NODE_LABEL: Record<'shipped' | 'inTransit' | 'delivered', string> = {
  shipped: '已发货',
  inTransit: '运输中',
  delivered: '已签收',
};

/** 仅展示已记录的物流事件。发货和补录单号由订单详情页统一处理。 */
export function OrderTrackingTimeline({ order }: { order: OrderResponse }) {
  if (!shouldShowTimeline(order)) return null;

  const stages = computeTimelineStages(order);
  const events = order.tracking?.events ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 break-all">
          <CardTitle className="flex items-center gap-2">
            <Truck className="h-4 w-4" />
            物流时间线
          </CardTitle>
          {order.tracking ? (
            <span className="text-sm text-muted">
              {order.tracking.carrier} · 单号 {order.tracking.trackingNumber}
            </span>
          ) : <span className="text-sm text-muted">未录入物流单号</span>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-3">
          {(['shipped', 'inTransit', 'delivered'] as const).map((k) => {
            const stage = stages[k];
            return (
              <li key={k} className="flex items-start gap-3">
                {stage.done ? (
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success">
                    <Check className="h-3 w-3 text-white" />
                  </span>
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted/40" />
                )}
                <div className="flex-1">
                  <div className="text-sm font-medium">
                    {k === 'inTransit' && !stage.done && stages.delivered.done ? '未记录运输轨迹' : NODE_LABEL[k]}
                    {stage.at ? (
                      <span className="ml-2 text-xs text-muted">
                        {formatDateTime(stage.at)}
                      </span>
                    ) : null}
                  </div>
                  {k === 'delivered' && !stage.done ? (
                    <p className="text-xs text-muted">等待签收</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        {events.length > 0 ? (
          <details className="rounded-md border border-border bg-bg px-3 py-2 text-sm">
            <summary className="cursor-pointer text-muted">
              完整轨迹({events.length} 条)
            </summary>
            <ul className="mt-2 space-y-1 text-xs">
              {events.map((e, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-muted">{formatDateTime(e.at)}</span>
                  <span className="font-mono">{e.location}</span>
                  <span>{e.description}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
