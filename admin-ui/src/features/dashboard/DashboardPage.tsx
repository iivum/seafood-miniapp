import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatPrice } from '@/lib/utils';
import { Link } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { dashboardApi } from './api';
import type { OrderResponse } from '@/types/api';
import { STATUS_LABEL, STATUS_VARIANT } from '../orders/status';

/* ---- OD ad-02 KPI StatCard ---- */
function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | string;
  hint?: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl text-accent">{value}</CardTitle>
      </CardHeader>
      {hint ? (
        <CardContent>
          <p className="text-sm text-muted">{hint}</p>
        </CardContent>
      ) : null}
    </Card>
  );
}

/* ---- 2.20 7 天趋势折线(Recharts)---- */
function TrendChart({ data }: { data: { date: string; count: number }[] }) {
  if (data.length === 0) {
    return <p className="text-sm text-muted">暂无趋势数据</p>;
  }
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border, oklch(91% 0.008 40))" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: 'var(--muted, oklch(50% 0.015 40))' }}
            tickFormatter={(d: string) => d.slice(5)} // MM-DD
          />
          <YAxis
            tick={{ fontSize: 11, fill: 'var(--muted, oklch(50% 0.015 40))' }}
            allowDecimals={false}
          />
          <Tooltip
            contentStyle={{
              background: 'var(--surface, oklch(100% 0 0))',
              border: '1px solid var(--border, oklch(91% 0.008 40))',
              borderRadius: 8,
              fontSize: 12,
            }}
            labelFormatter={(d: string) => `日期: ${d}`}
            formatter={(v: number) => [`${v} 单`, '订单数']}
          />
          <Line
            isAnimationActive={false}
            type="monotone"
            dataKey="count"
            stroke="var(--accent, oklch(64% 0.16 38))"
            strokeWidth={2}
            dot={{ r: 3 }}
            activeDot={{ r: 5 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ---- 2.21 近期订单流(最近 10 单)---- */
function RecentOrdersList({ orders }: { orders: OrderResponse[] }) {
  if (orders.length === 0) {
    return <p className="text-sm text-muted">暂无近期订单</p>;
  }
  return (
    <ul className="divide-y divide-app-divider">
      {orders.map((o) => {
        const first = o.items[0];
        const summary = first
          ? first.productName + ` · 共 ${o.items.reduce((count, item) => count + item.quantity, 0)} 件`
          : '订单详情不可用';
        return (
          <li key={o.id} className="flex items-center justify-between py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link className="break-all font-medium text-fg hover:underline"
                  to={`/admin/orders/${encodeURIComponent(o.id)}`}>{o.id}</Link>
                <Badge variant={STATUS_VARIANT[o.status]}>{STATUS_LABEL[o.status]}</Badge>
              </div>
              <p className="truncate text-sm text-muted">{summary}</p>
            </div>
            <div className="text-right">
              <p className="font-medium text-fg">{formatPrice(o.totalAmount)}</p>
              <p className="text-sm text-muted">
                {new Date(o.createdAt).toLocaleString('zh-CN', {
                  timeZone: 'Asia/Shanghai',
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---- 2.21 库存预警(stock < 10,Top 10)---- */
function LowStockList({
  items,
}: {
  items: { id: string; name: string; stock: number; category: string; imageUrl?: string | null }[];
}) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-50">
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        </div>
        <p className="text-sm font-medium text-fg">库存健康</p>
        <p className="text-xs text-muted">所有商品库存充足，无需补货</p>
      </div>
    );
  }

  function stockColorClass(stock: number): string {
    if (stock === 0) return '';
    if (stock < 5) return 'text-orange-600 font-semibold';
    return 'text-yellow-600 font-medium';
  }

  return (
    <Table className="max-sm:[&_th]:whitespace-nowrap max-sm:[&_th]:px-2 max-sm:[&_td]:px-2 max-sm:[&_td]:text-sm">
      <TableHeader>
        <TableRow>
          <TableHead>商品</TableHead>
          <TableHead className="max-sm:hidden">分类</TableHead>
          <TableHead className="whitespace-nowrap text-right">剩余库存</TableHead>
          <TableHead className="text-right">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((p) => (
          <TableRow key={p.id}>
            <TableCell>
              <div className="flex items-center gap-2">
                {p.imageUrl ? (
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    loading="lazy"
                    className="h-8 w-8 rounded object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                      (e.currentTarget.nextSibling as HTMLElement | null)?.removeAttribute('hidden');
                    }}
                  />
                ) : null}
                {!p.imageUrl ? (
                  <div className="h-8 w-8 rounded bg-muted" />
                ) : null}
                <span className="font-medium">{p.name}</span>
              </div>
            </TableCell>
            <TableCell className="text-muted max-sm:hidden">{p.category}</TableCell>
            <TableCell className="text-right">
              {p.stock === 0 ? (
                <span className="inline-flex items-center rounded-sm border border-destructive/20 bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
                  已售罄
                </span>
              ) : (
                <span className={stockColorClass(p.stock)}>{p.stock}</span>
              )}
            </TableCell>
            <TableCell className="text-right">
              <Link
                to={`/admin/products?highlight=${encodeURIComponent(p.id)}`}
                className="whitespace-nowrap text-sm text-accent hover:underline"
              >
                去补货
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

export function DashboardPage() {
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['dashboard'],
    queryFn: dashboardApi.get,
  });

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  if (isError || !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>无法加载仪表盘</CardTitle>
          <CardDescription>请检查网络后重试</CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={() => void refetch()} disabled={isRefetching}>
            {isRefetching ? '重试中…' : '重试'}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">仪表盘</h1>
          <p className="text-sm text-muted">订单、商品、销量概览</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link to="/admin/orders?status=PAID">
              待发货{data.orderStats.awaitingShipment != null ? ` ${data.orderStats.awaitingShipment} 单` : ''}
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isRefetching}>
            {isRefetching ? '刷新中…' : '刷新数据'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="今日成交额" value={formatPrice(data.orderStats.gmvToday)} hint="今日下单且已付款，不含退款中和已退款" />
        <StatCard label="今日新订单" value={data.orderStats.today} hint="UTC+8 当日 0 点至今" />
        <StatCard label="今日客单价" value={formatPrice(data.orderStats.avgOrderToday)} hint="今日成交金额 ÷ 有效成交单数" />
        <Link to="/admin/products?status=OUT_OF_STOCK" className="rounded-lg hover:[&>div]:border-accent [&>div]:h-full">
          <StatCard label="缺货商品" value={`${data.productStats.outOfStock} 款`} hint="查看缺货商品并补货 →" />
        </Link>
      </div>

      {/* 2.20 7 天趋势折线 */}
      <Card>
        <CardHeader>
          <CardTitle>7 天订单趋势</CardTitle>
          <CardDescription>按北京时间统计每日新增订单数</CardDescription>
        </CardHeader>
        <CardContent>
          <TrendChart data={data.trend7d} />
        </CardContent>
      </Card>

      {/* 2.21 近期订单流 */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>近期订单</CardTitle>
            <CardDescription>按下单时间从新到旧显示，最多 10 单</CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/orders">查看全部</Link>
          </Button>
        </CardHeader>
        <CardContent>
          <RecentOrdersList orders={data.recentOrders} />
        </CardContent>
      </Card>

      {/* 2.21 库存预警 + 分类分布 + 销量 Top 10 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>库存预警</CardTitle>
            <CardDescription>库存少于 10 件，按余量从低到高显示，最多 10 款</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <LowStockList items={data.lowStock} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>分类分布</CardTitle>
            <CardDescription>各分类商品总数，含缺货和已下架商品</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.productStats.byCategory).map(([cat, count]) => (
                <Link
                  key={cat}
                  to={'/admin/products?category=' + encodeURIComponent(cat)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border bg-bg px-3 text-sm text-fg hover:border-accent hover:bg-accent-soft"
                >
                  <span className="font-medium">{cat}</span>
                  <span className="tabular-nums text-muted">{count} 款</span>
                </Link>
              ))}
              {Object.keys(data.productStats.byCategory).length === 0 ? (
                <span className="text-sm text-muted">暂无数据</span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>销量 Top 10</CardTitle>
          <CardDescription>最近 500 单中的有效成交件数</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table className="max-sm:[&_th]:whitespace-nowrap max-sm:[&_th]:px-2 max-sm:[&_td]:px-2 max-sm:[&_td]:text-sm">
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                <TableHead>商品</TableHead>
                <TableHead className="max-sm:hidden">分类</TableHead>
                <TableHead className="text-right">价格</TableHead>
                <TableHead className="text-right">销量</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.topProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted">
                    暂无数据
                  </TableCell>
                </TableRow>
              ) : (
                data.topProducts.map((row, idx) => (
                  <TableRow key={row.product?.id ?? idx}>
                    <TableCell className="text-muted">{idx + 1}</TableCell>
                    <TableCell className="font-medium">
                      {row.product?.name ?? '—'}
                    </TableCell>
                    <TableCell className="text-muted max-sm:hidden">
                      {row.product?.category ?? '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.product ? formatPrice(row.product.price) : '—'}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {row.totalQuantitySold}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

export default DashboardPage;
