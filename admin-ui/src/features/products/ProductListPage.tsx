import { useSearchParams } from 'react-router-dom';
import { useState, useMemo, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, Copy, Download, Power, PowerOff, CheckSquare, Square } from 'lucide-react';
import { productsApi } from './api';
import { ProductForm, type ProductFormValues } from './ProductForm';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { formatPrice, formatDateTime } from '@/lib/utils';
import type { ProductRequest, ProductResponse, ProductStatus } from '@/types/api';
import { PRODUCT_CATEGORIES, PRODUCT_STATUSES } from '@/types/api';

const STATUS_VARIANT: Record<ProductResponse['status'], 'success' | 'warning' | 'secondary'> = {
  ACTIVE: 'success',
  OUT_OF_STOCK: 'warning',
  DISCONTINUED: 'secondary',
};

const STATUS_LABEL: Record<ProductResponse['status'], string> = {
  ACTIVE: '在售',
  OUT_OF_STOCK: '缺货',
  DISCONTINUED: '已下架',
};

function buildProduct({ images, ...values }: ProductFormValues, expectedUpdatedAt?: string): ProductRequest {
  const gallery = [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  return {
    ...values,
    imageUrls: gallery.map((image) => image.url),
    imageUrl: gallery[0]?.url ?? '',
    skus: values.skus.map((sku, index) => ({ ...sku, sortOrder: index })),
    expectedUpdatedAt,
  };
}

function editValues(product: ProductResponse): ProductFormValues {
  const gallery = product.imageUrls?.length ? product.imageUrls : product.imageUrl ? [product.imageUrl] : [];
  return {
    name: product.name,
    description: product.description ?? '',
    price: Number(product.price),
    stock: product.stock,
    category: product.category,
    status: product.status,
    imageUrl: product.imageUrl ?? '',
    images: gallery.map((url, i) => ({ url, isPrimary: i === 0 })),
    skus: (product.skus ?? []).map((sku) => ({ ...sku, price: Number(sku.price) })),
  };
}

export function ProductListPage() {
  const [search, setSearch] = useSearchParams();
  const rawPage = Number(search.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 0 && rawPage < 2147483647 ? rawPage : 0;
  const categoryTab = PRODUCT_CATEGORIES.find((value) => value === search.get('category')) ?? 'ALL';
  const statusFilter = PRODUCT_STATUSES.find((value) => value === search.get('status')) ?? 'ALL';
  const [editing, setEditing] = useState<ProductResponse | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<ProductResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const pageSize = 20;
  const queryClient = useQueryClient();
  const toast = useToast();

  const highlight = search.get('highlight');
  function update(nextPage: number, status: string = statusFilter, category: string = categoryTab) {
    const next = new URLSearchParams();
    if (nextPage > 0) next.set('page', String(nextPage));
    if (status !== 'ALL') next.set('status', status);
    if (category !== 'ALL') next.set('category', category);
    setSearch(next);
  }
  const filters = {
    category: categoryTab === 'ALL' ? undefined : categoryTab,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
  };
  const exportQuery = new URLSearchParams();
  if (filters.category) exportQuery.set('category', filters.category);
  if (filters.status) exportQuery.set('status', filters.status);
  const target = useQuery({
    queryKey: ['products', 'highlight', highlight],
    enabled: Boolean(highlight),
    queryFn: () => productsApi.get(highlight ?? ''),
    staleTime: 0,
  });
  useEffect(() => {
    if (!highlight || target.isFetching) return;
    if (target.isError) toast.error('该商品已不存在或加载失败');
    else if (target.data) setEditing(target.data);
    else return;
    const next = new URLSearchParams(search);
    next.delete('highlight');
    setSearch(next, { replace: true });
  }, [highlight, target.data, target.isError, target.isFetching, search, setSearch, toast]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['products', page, pageSize, categoryTab, statusFilter],
    queryFn: () => productsApi.list({
      page,
      size: pageSize,
      ...filters,
    }),
  });

  useEffect(() => {
    if (data && page > 0 && page >= data.totalPages) {
      const next = new URLSearchParams(search);
      if (data.totalPages > 1) next.set('page', String(data.totalPages - 1));
      else next.delete('page');
      setSearch(next, { replace: true });
    }
  }, [data, page, search, setSearch]);

  const { data: stats, isError: statsError } = useQuery({
    queryKey: ['products-stats'],
    queryFn: productsApi.stats,
  });

  // 切换 tab / filter 时清空选中集(防跨页勾选状态泄漏)
  useEffect(() => {
    setSelectedIds(new Set());
  }, [categoryTab, statusFilter, page]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    void queryClient.invalidateQueries({ queryKey: ['products-stats'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: (body: ProductFormValues) => productsApi.create(buildProduct(body)),
    onSuccess: () => {
      toast.success('商品已创建');
      setCreating(false);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message ?? '创建失败'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ product, body }: { product: ProductResponse; body: ProductFormValues }) =>
      productsApi.update(product.id, buildProduct(body, product.updatedAt)),
    onSuccess: () => {
      toast.success('商品已更新');
      setEditing(null);
      invalidate();
    },
    onError: (err: Error) => {
      toast.error(err.message || '更新失败');
      invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => productsApi.delete(id),
    onSuccess: () => {
      toast.success('商品已删除');
      setDeleting(null);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message ?? '删除失败'),
  });

  // 3.3 批量状态变更
  const batchStatusMutation = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: ProductStatus }) =>
      productsApi.batchStatus({ ids, status }),
    onSuccess: (res) => {
      if (res.failedCount) {
        toast.warning(`已变更 ${res.successCount} 项，${res.failedCount} 项失败，${res.failed[0]?.reason || '请核对商品状态'}`);
      } else toast.success(`已变更 ${res.successCount} 个商品状态`);
      setSelectedIds(new Set());
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message ?? '批量变更失败'),
  });

  // 3.3 单行复制
  const duplicateMutation = useMutation({
    mutationFn: (id: string) => productsApi.duplicate(id),
    onSuccess: (created) => {
      toast.success('已创建缺货副本，补充库存后即可上架');
      setEditing(created);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message ?? '复制失败'),
  });

  // 选中行 toggle / 全选 toggle
  const allIds = useMemo(() => (data?.content ?? []).map((p) => p.id), [data]);
  const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.has(id));
  const someSelected = allIds.some((id) => selectedIds.has(id));

  function toggleRow(id: string) {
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
      setSelectedIds(new Set(allIds));
    }
  }

  function handleBatchStatus(status: ProductStatus) {
    const ids = allIds.filter((id) => selectedIds.has(id));
    if (ids.length === 0) {
      toast.error('请先勾选要变更的商品');
      return;
    }
    batchStatusMutation.mutate({ ids, status });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">商品管理</h1>
          <p className="text-sm text-muted">
            {stats ? `共 ${stats.total} 款,在售 ${stats.onSale},缺货 ${stats.outOfStock}` : statsError ? '统计暂不可用' : '加载中…'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <a href={'/api/admin/products/export' + (exportQuery.size ? '?' + exportQuery : '')} download title="按筛选条件导出商品">
              <Download className="mr-1 h-4 w-4" /> 导出 CSV
            </a>
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus className="mr-1 h-4 w-4" /> 新增商品
          </Button>
        </div>
      </div>

      {/* 3.3 5 分类 tab + 3 状态过滤 */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <CardTitle>商品列表</CardTitle>
            <Tabs value={statusFilter} onValueChange={(v) => update(0, v)}>
              <TabsList className="h-auto max-w-full flex-wrap justify-start">
                <TabsTrigger value="ALL">全部</TabsTrigger>
                {PRODUCT_STATUSES.map((s) => (
                  <TabsTrigger key={s} value={s}>{STATUS_LABEL[s]}</TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        </CardHeader>
        <CardContent className="max-xl:px-0 max-xl:pb-0">
          {/* 5 分类 tab(全部 + 鱼类/虾蟹/贝类/软体/海藻) */}
          <Tabs className="max-xl:px-4" value={categoryTab} onValueChange={(v) => update(0, statusFilter, v)}>
            <TabsList className="h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="ALL">全部分类</TabsTrigger>
              {PRODUCT_CATEGORIES.map((c) => (
                <TabsTrigger key={c} value={c}>{c}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {/* 批量操作栏(选中 > 0 时显示) */}
          {someSelected && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-soft p-2 text-sm">
              <span className="text-muted">已选 {allIds.filter((id) => selectedIds.has(id)).length} 项</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleBatchStatus('ACTIVE')}
                disabled={batchStatusMutation.isPending}
              >
                <Power className="mr-1 h-3 w-3" /> 批量上架
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleBatchStatus('DISCONTINUED')}
                disabled={batchStatusMutation.isPending}
              >
                <PowerOff className="mr-1 h-3 w-3" /> 批量下架
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelectedIds(new Set())}
                disabled={batchStatusMutation.isPending}
              >
                取消选择
              </Button>
            </div>
          )}

          <div className="mt-3">
            {isLoading ? (
              <div className="space-y-2">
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
                      <button
                        type="button"
                        aria-label={allSelected ? '取消全选' : '全选当前页'}
                        onClick={toggleAll}
                        className="inline-flex h-4 w-4 items-center justify-center text-muted hover:text-fg max-xl:h-10 max-xl:w-auto max-xl:gap-2"
                      >
                        {allSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                        <span className="xl:hidden">{allSelected ? '取消全选' : '全选当前页'}</span>
                      </button>
                    </TableHead>
                    <TableHead>名称</TableHead>
                    <TableHead>分类</TableHead>
                    <TableHead className="text-right">价格</TableHead>
                    <TableHead className="text-right">库存</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>更新时间</TableHead>
                    <TableHead className="w-48 text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.content.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted">
                        暂无数据
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.content.map((p) => (
                      <TableRow key={p.id} data-state={selectedIds.has(p.id) ? 'selected' : undefined}>
                        <TableCell className="max-xl:col-start-1 max-xl:row-start-1">
                          <Checkbox
                            checked={selectedIds.has(p.id)}
                            onCheckedChange={() => toggleRow(p.id)}
                            aria-label={`选择 ${p.name}`}
                          />
                        </TableCell>
                        <TableCell className="record-name font-medium max-xl:col-start-2 max-xl:row-start-1">{p.name}</TableCell>
                        <TableCell className="text-muted max-xl:hidden">{p.category}</TableCell>
                        <TableCell className="record-amount xl:text-right max-xl:col-start-3 max-xl:row-start-2">{formatPrice(p.price)}</TableCell>
                        <TableCell className="xl:text-right max-xl:col-start-2 max-xl:row-start-2">
                          <span className="xl:hidden">{p.category} · 库存 </span>{p.stock}
                        </TableCell>
                        <TableCell className="max-xl:col-start-3 max-xl:row-start-1 max-xl:text-right">
                          <Badge variant={STATUS_VARIANT[p.status]}>{STATUS_LABEL[p.status]}</Badge>
                        </TableCell>
                        <TableCell className="record-meta text-muted max-xl:col-span-2 max-xl:row-start-3">
                          {formatDateTime(p.updatedAt)}
                        </TableCell>
                        <TableCell className="text-right max-xl:col-start-3 max-xl:row-start-3">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon" disabled={duplicateMutation.isPending} onClick={() => duplicateMutation.mutate(p.id)} aria-label={`复制 ${p.name}`} title="复制">
                              <Copy className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => setEditing(p)} aria-label={`编辑 ${p.name}`} title="编辑">
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeleting(p)}
                              aria-label={`删除 ${p.name}`}
                              className="text-error hover:text-error"
                              title="删除"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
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

      <Dialog open={creating} onOpenChange={(open) => !open && setCreating(false)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>新增商品</DialogTitle>
            <DialogDescription>填写商品信息后点击保存</DialogDescription>
          </DialogHeader>
          <ProductForm
            submitLabel="创建"
            submitting={createMutation.isPending}
            onCancel={() => setCreating(false)}
            onSubmit={(values) => createMutation.mutate(values)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && !updateMutation.isPending && setEditing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑商品</DialogTitle>
            <DialogDescription>{editing?.name}</DialogDescription>
          </DialogHeader>
          {editing ? (
            <ProductForm
              submitLabel="保存"
              submitting={updateMutation.isPending}
              onCancel={() => setEditing(null)}
              key={editing.id}
              defaultValues={editValues(editing)}
              onSubmit={(values) => updateMutation.mutate({ product: editing, body: values })}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={(open) => !open && !deleteMutation.isPending && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除商品</DialogTitle>
            <DialogDescription>确认删除「{deleting?.name}」？删除后无法恢复。若仅暂停销售，请选择下架。</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleting(null)} disabled={deleteMutation.isPending}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleting && deleteMutation.mutate(deleting.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? '删除中…' : '确认删除'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default ProductListPage;
