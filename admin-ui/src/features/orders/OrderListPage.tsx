import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Download, Loader2, Package, Truck } from 'lucide-react';
import { ordersApi } from './api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDateTime, formatPrice } from '@/lib/utils';
import type { BatchShipFailedItem, OrderStatusCode } from '@/types/api';
import { useToast } from '@/components/ui/toaster';

import { STATUS_LABEL, STATUS_VARIANT } from './status';
import { ShipmentDialog } from './ShipmentDialog';
import { refreshOrders } from './cache';
import { Input } from '@/components/ui/input';

type StatusTab = 'ALL' | OrderStatusCode;
const STATUS_TABS: { value: StatusTab; label: string }[] = [
  { value: 'ALL', label: '全部' },
  ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value: value as OrderStatusCode, label })),
];

export function OrderListPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const page = Math.max(0, Number.parseInt(params.get('page') ?? '', 10) || 0);
  const statusTab = STATUS_TABS.find(({ value }) => value === params.get('status'))?.value ?? 'ALL';
  const orderId = params.get('orderId')?.trim() ?? '';
  const filters = { status: statusTab === 'ALL' ? undefined : statusTab, orderId: orderId || undefined };
  const [search, setSearch] = useState(orderId);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [failures, setFailures] = useState<BatchShipFailedItem[]>([]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  useEffect(() => {
    setSearch(orderId);
    setSelectedIds(new Set());
    setConfirming(false);
    setFailures([]);
  }, [page, statusTab, orderId]);

  function update(nextPage: number, status: StatusTab = statusTab, id = orderId) {
    const next = new URLSearchParams();
    if (nextPage > 0) next.set('page', String(nextPage));
    if (status !== 'ALL') next.set('status', status);
    if (id.trim()) next.set('orderId', id.trim());
    setParams(next);
  }

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['orders', page, statusTab, orderId],
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: () => ordersApi.list({
      page, size: 20, ...filters,
    }),
  });

  useEffect(() => {
    if (data && page > 0 && page >= data.totalPages) {
      const next = new URLSearchParams(params);
      next.set('page', String(Math.max(0, data.totalPages - 1)));
      setParams(next, { replace: true });
    }
  }, [data, page, params, setParams]);

  const filteredContent = data?.content ?? [];
  const selectableIds = filteredContent.filter((o) => o.status === 'PAID').map((o) => o.id);
  const selected = selectableIds.filter((id) => selectedIds.has(id));
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));
  const someSelected = selectableIds.some((id) => selectedIds.has(id)) && !allSelected;

  const batchShip = useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.batchShip({ orderIds }),
    onSuccess: (res) => {
      if (res.successCount > 0) toast.success(`已发货 ${res.successCount} 单`);
      setFailures(res.failed ?? []);
      setSelectedIds(new Set());
      setConfirming(false);
      return refreshOrders(queryClient);
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : '批量发货失败';
      toast.error(msg);
      setConfirming(false);
      void refetch();
    },
  });

  // 4.15:导出 CSV(浏览器直接下载,Content-Disposition 由后端带)
  const exportCsv = useMutation({
    mutationFn: () => ordersApi.exportCsv(filters),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('CSV 已开始下载');
    },
    onError: () => toast.error('导出失败'),
  });

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableIds));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">订单管理</h1>
          <p className="text-sm text-muted">点击订单查看收货信息和明细。按当前筛选条件导出最近 500 单。</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => exportCsv.mutate()}
            disabled={exportCsv.isPending}
          >
            {exportCsv.isPending ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-4 w-4" />
            )}
            导出 CSV
          </Button>
        </div>
      </div>

      <form className="flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        update(0, statusTab, search);
      }}>
        <Input className="min-w-0 max-w-sm flex-1" value={search} aria-label="订单号"
          onChange={(e) => setSearch(e.target.value)} placeholder="输入完整订单号" />
        <Button type="submit">查询</Button>
        {(orderId || statusTab !== 'ALL') && <Button type="button" variant="outline"
          onClick={() => update(0, 'ALL', '')}>清空筛选</Button>}
      </form>
      <Tabs value={statusTab} onValueChange={(v) => update(0, v as StatusTab)}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          {STATUS_TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {confirming && selected.length > 0 && <ShipmentDialog ids={selected} mode="batch"
        busy={batchShip.isPending} onClose={() => setConfirming(false)}
        onConfirm={() => batchShip.mutate(selected)} />}
      {failures.length > 0 && (
        <div role="alert" className="space-y-2 rounded-lg border border-error/40 p-4 text-sm">
          <p className="font-semibold">{failures.length} 单未发货，请核对</p>
          {failures.map((item) => <p key={item.orderId} className="break-all">
            <Link className="underline" to={`/admin/orders/${encodeURIComponent(item.orderId)}`}>{item.orderId}</Link> · {item.reason}
          </p>)}
          <Button variant="outline" size="sm" onClick={() => setFailures([])}>知道了</Button>
        </div>
      )}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>订单列表{data && <span className="ml-2 text-sm font-normal text-muted">共 {data.totalElements} 单</span>}</CardTitle>
            {selected.length > 0 ? (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted">已选 {selected.length} 单</span>
                <Button
                  size="sm"
                  onClick={() => setConfirming(true)}
                  disabled={batchShip.isPending}
                >
                  {batchShip.isPending ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Truck className="mr-1.5 h-4 w-4" />
                  )}
                  {batchShip.isPending ? '发货中' : '批量发货'}
                </Button>
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : isError || !data ? (
            <div className="p-6 text-center text-muted">加载失败 <Button variant="outline" onClick={() => void refetch()}>重试</Button></div>
          ) : (
            <Table className="admin-records selectable whitespace-nowrap">
              <TableHeader>
                <TableRow>
                  <TableHead className="selection-column w-10">
                    <Checkbox
                      checked={allSelected}
                      ref={(el: HTMLInputElement | null) => {
                        if (el) el.indeterminate = someSelected;
                      }}
                      onCheckedChange={toggleAll}
                      disabled={selectableIds.length === 0}
                      aria-label="全选本页已付款订单"
                    />
                    <span className="xl:hidden">全选本页待发货订单</span>
                  </TableHead>
                  <TableHead>订单号</TableHead>
                  <TableHead>用户</TableHead>
                  <TableHead className="text-right">金额</TableHead>
                  <TableHead className="text-right">数量</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>创建时间</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredContent.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8}>
                      <div className="flex flex-col items-center gap-2 py-12 text-muted">
                        <Package className="h-10 w-10 opacity-40" />
                        <p className="font-medium">暂无订单</p>
                        <p className="text-xs">当前筛选条件下没有订单</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredContent.map((o) => {
                    const selectable = o.status === 'PAID';
                    const checked = selectedIds.has(o.id);
                    return (
                      <TableRow
                        key={o.id}
                        className="cursor-pointer"
                        onClick={() => navigate(`/admin/orders/${encodeURIComponent(o.id)}${location.search}`)}
                      >
                        <TableCell className="max-xl:col-start-1 max-xl:row-start-1" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleOne(o.id)}
                            disabled={!selectable}
                            aria-label={`选择订单 ${o.id}`}
                          />
                        </TableCell>
                        <TableCell className="record-name font-mono text-sm max-xl:col-span-2 max-xl:col-start-2 max-xl:row-start-1">
                          <Link className="hover:underline" onClick={(e) => e.stopPropagation()}
                            to={`/admin/orders/${encodeURIComponent(o.id)}${location.search}`}>{o.id}</Link>
                        </TableCell>
                        <TableCell className="text-muted max-xl:hidden">{o.userId}</TableCell>
                        <TableCell className="record-amount text-right max-xl:col-start-3 max-xl:row-start-2">{formatPrice(o.totalAmount)}</TableCell>
                        <TableCell className="text-right max-xl:col-start-2 max-xl:row-start-2 max-xl:text-left">
                          <span className="xl:hidden">{o.items[0]?.productName} · </span>
                          {o.items.reduce((sum, it) => sum + it.quantity, 0)}
                          <span className="xl:hidden"> 件</span>
                        </TableCell>
                        <TableCell className="max-xl:col-start-3 max-xl:row-start-3 max-xl:text-right">
                          <Badge variant={STATUS_VARIANT[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                          {o.status === 'PAID' && o.shipReminderAt && (
                            <span className="text-xs text-warning max-xl:mt-1 max-xl:block xl:ml-2" title={formatDateTime(o.shipReminderAt)}>顾客已催发货</span>
                          )}
                        </TableCell>
                        <TableCell className="record-meta text-muted max-xl:col-start-2 max-xl:row-start-3">{formatDateTime(o.createdAt)}</TableCell>
                        <TableCell className="text-right max-xl:hidden">
                          <ChevronRight className="h-4 w-4 text-muted" />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {data && data.totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2 text-sm text-muted">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => update(page - 1)}>
            上一页
          </Button>
          <span>
            第 {page + 1} / {data.totalPages} 页
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= data.totalPages}
            onClick={() => update(page + 1)}
          >
            下一页
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export default OrderListPage;
