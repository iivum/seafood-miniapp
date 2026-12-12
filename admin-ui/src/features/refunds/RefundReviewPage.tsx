import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { refreshOrders } from '../orders/cache';
import { STATUS_LABEL as ORDER_STATUS } from '../orders/status';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { refundsApi } from './api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toaster';
import { formatDateTime, formatPrice } from '@/lib/utils';
import type { RefundResponse, RefundStatusCode } from '@/types/api';

const STATUS_VARIANT: Record<RefundStatusCode, 'warning' | 'success' | 'destructive'> = {
  REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'destructive',
};

const STATUS_LABEL: Record<RefundStatusCode, string> = {
  REQUESTED: '待审核',
  APPROVED: '已通过',
  REJECTED: '已拒绝',
};

type TabValue = 'REQUESTED' | 'APPROVED' | 'REJECTED';
const TABS: { value: TabValue; label: string }[] = [
  { value: 'REQUESTED', label: '待审核' },
  { value: 'APPROVED', label: '已通过' },
  { value: 'REJECTED', label: '已拒绝' },
];

export function RefundReviewPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(({ value }) => value === params.get('status'))?.value ?? 'REQUESTED';
  const orderId = params.get('orderId')?.trim() || undefined;
  const page = Math.max(0, Number.parseInt(params.get('page') ?? '', 10) || 0);
  const [review, setReview] = useState<{ refund: RefundResponse; approve: boolean } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['refunds', tab, orderId, page],
    queryFn: () => refundsApi.list({ status: tab, page, size: 20, orderId }),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  function update(status: string, index: number, reset = false) {
    const next = new URLSearchParams({ status });
    if (orderId && !reset) next.set('orderId', orderId);
    if (index > 0) next.set('page', String(index));
    setParams(next);
  }

  useEffect(() => {
    if (data && page > 0 && page >= data.totalPages) {
      const next = new URLSearchParams(params);
      next.set('page', String(Math.max(0, data.totalPages - 1)));
      setParams(next, { replace: true });
    }
  }, [data, page, params, setParams]);

  const mutation = useMutation({
    mutationFn: ({ id, approve, reason }: { id: string; approve: boolean; reason: string }) =>
      approve ? refundsApi.approve(id) : refundsApi.reject(id, reason),
    onSuccess: (_, { approve }) => {
      toast.success(approve ? '已同意退款' : '已拒绝退款');
      setReview(null);
      setRejectReason('');
      return refreshOrders(queryClient);
    },
    onError: (err: Error) => {
      toast.error(err.message || '操作失败，请核对最新状态');
      void refetch();
    },
  });

  function reviewRefund(refund: RefundResponse, approve: boolean) {
    setRejectReason('');
    setReview({ refund, approve });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">退款审核</h1>
        <p className="text-sm text-muted">审核顾客申请，拒绝时请说明原因。模拟退款不会产生真实资金变动。</p>
      </div>

      {orderId && <div className="flex flex-wrap items-center gap-2 break-all text-sm">
        订单号 {orderId}
        <Button size="sm" variant="outline" onClick={() => update(tab, 0, true)}>清空订单筛选</Button>
      </div>}
      <Tabs
        value={tab}
        onValueChange={(v) => update(v, 0)}
      >
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle>{STATUS_LABEL[tab]}列表</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : isError || !data ? (
            <div className="p-6 text-center text-muted">加载失败 <Button variant="outline" onClick={() => void refetch()}>重试</Button></div>
          ) : data.content.length === 0 ? (
            <div className="p-6 text-center text-muted">暂无{STATUS_LABEL[tab]}的退款单</div>
          ) : (
            <Table className="admin-records whitespace-nowrap">
              <TableHeader>
                <TableRow>
                  <TableHead>退款单号</TableHead>
                  <TableHead>关联订单</TableHead>
                  <TableHead>用户</TableHead>
                  <TableHead className="text-right">金额</TableHead>
                  <TableHead>原因</TableHead>
                  <TableHead>提交时间</TableHead>
                  <TableHead className="w-44">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.content.map((r) => (
                  <RefundRow
                    key={r.id}
                    refund={r}
                    onApprove={() => reviewRefund(r, true)}
                    onReject={() => reviewRefund(r, false)}
                    approving={mutation.isPending && mutation.variables.approve}
                    rejecting={mutation.isPending && !mutation.variables.approve}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => update(tab, page - 1)}>上一页</Button>
          第 {page + 1} / {data.totalPages} 页
          <Button size="sm" variant="outline" disabled={page + 1 >= data.totalPages} onClick={() => update(tab, page + 1)}>下一页</Button>
        </div>
      )}
      {review && (
        <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) setReview(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{review.approve ? '确认同意退款' : '拒绝退款'}</DialogTitle>
              <DialogDescription className="break-all">
                订单 {review.refund.orderId} · {formatPrice(review.refund.amount)}
                {review.refund.originalOrderStatus && ' · 申请前' + ORDER_STATUS[review.refund.originalOrderStatus]}
              </DialogDescription>
            </DialogHeader>
            <p className="break-all text-sm">申请原因 {review.refund.reason}</p>
            {review.approve ? <p className="text-sm text-muted">
              同意后订单将变为已退款。发货前整单退款会自动回补库存，已发出或部分退款请另行核对库存。
            </p> : (
              <div>
                <label htmlFor="reject-reason" className="text-sm text-muted">拒绝原因（必填）</label>
                <textarea id="reject-reason" className="mt-1 min-h-24 w-full rounded-md border border-border bg-surface p-2 text-sm"
                  value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} maxLength={200}
                  disabled={mutation.isPending} placeholder="请说明拒绝退款的具体原因" />
                <div className="text-right text-xs text-muted">{rejectReason.length} / 200</div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setReview(null)} disabled={mutation.isPending}>取消</Button>
              <Button variant={review.approve ? 'default' : 'destructive'}
                onClick={() => mutation.mutate({ id: review.refund.id, approve: review.approve, reason: rejectReason.trim() })}
                disabled={mutation.isPending || (!review.approve && !rejectReason.trim())}>
                {mutation.isPending ? '提交中…' : review.approve ? '确认同意' : '确认拒绝'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function RefundRow({
  refund,
  onApprove,
  onReject,
  approving,
  rejecting,
}: {
  refund: RefundResponse;
  onApprove: () => void;
  onReject: () => void;
  approving: boolean;
  rejecting: boolean;
}) {
  return (
    <TableRow>
      <TableCell className="record-meta font-mono text-sm max-xl:col-span-2 max-xl:row-start-2">
        <span className="xl:hidden">退款单 </span>{refund.id}
      </TableCell>
      <TableCell className="record-name font-mono text-sm max-xl:col-span-2 max-xl:row-start-1">
        <span className="xl:hidden">订单 </span>
        <Link className="underline" to={`/admin/orders/${encodeURIComponent(refund.orderId)}`}>{refund.orderId}</Link>
      </TableCell>
      <TableCell className="text-muted max-xl:hidden">{refund.userId}</TableCell>
      <TableCell className="record-amount text-right max-xl:col-start-2 max-xl:row-start-3">{formatPrice(refund.amount)}</TableCell>
      <TableCell className="min-w-40 max-w-xs whitespace-pre-wrap break-words max-xl:col-span-2 max-xl:row-start-4">
        <p>{refund.reason}</p>
        {refund.rejectReason && <p className="mt-1 text-error">拒绝原因 {refund.rejectReason}</p>}
      </TableCell>
      <TableCell className="record-meta text-muted max-xl:col-start-1 max-xl:row-start-3">{formatDateTime(refund.createdAt)}</TableCell>
      <TableCell className="max-xl:col-span-2 max-xl:row-start-5 max-xl:justify-self-end">
        {refund.status === 'REQUESTED' ? (
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="default"
              onClick={onApprove}
              disabled={approving || rejecting}
            >
              <Check className="mr-1 h-3.5 w-3.5" />
              {approving ? '同意中' : '同意'}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={onReject}
              disabled={approving || rejecting}
            >
              <X className="mr-1 h-3.5 w-3.5" />
              拒绝
            </Button>
          </div>
        ) : (
          <Badge variant={STATUS_VARIANT[refund.status]}>{STATUS_LABEL[refund.status]}</Badge>
        )}
      </TableCell>
    </TableRow>
  );
}

export default RefundReviewPage;
