import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { bannersApi } from './api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import type { BannerRequest, BannerResponse, BannerTone } from '@/types/api';
import { BANNER_TONES } from '@/types/api';

const EMPTY_FORM: BannerRequest = {
  tone: 'ACCENT',
  emoji: '',
  title: '',
  subtitle: '',
  targetProductId: null,
  sortOrder: 0,
  active: true,
};

function toForm(b: BannerResponse): BannerRequest {
  return {
    tone: b.tone,
    emoji: b.emoji,
    title: b.title,
    subtitle: b.subtitle,
    targetProductId: b.targetProductId,
    sortOrder: b.sortOrder,
    active: b.status === 'ACTIVE',
  };
}

export default function BannerListPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [deleting, setDeleting] = useState<BannerResponse | null>(null);
  const [editing, setEditing] = useState<BannerResponse | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<BannerRequest>(EMPTY_FORM);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['banners'],
    queryFn: bannersApi.listAll,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['banners'] });
  };

  const closeDialog = () => {
    setCreating(false);
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const createMutation = useMutation({
    mutationFn: (body: BannerRequest) => bannersApi.create(body),
    onSuccess: () => {
      toast.success('轮播图已创建');
      invalidate();
      closeDialog();
    },
    onError: (error: Error) => toast.error(error.message || '创建失败'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: BannerRequest }) => bannersApi.update(id, body),
    onSuccess: () => {
      toast.success('轮播图已更新');
      invalidate();
      closeDialog();
    },
    onError: (error: Error) => toast.error(error.message || '更新失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => bannersApi.delete(id),
    onSuccess: () => {
      setDeleting(null);
      toast.success('轮播图已删除');
      invalidate();
    },
    onError: (error: Error) => toast.error(error.message || '删除失败'),
  });

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setCreating(true);
  };

  const openEdit = (b: BannerResponse) => {
    setForm(toForm(b));
    setEditing(b);
  };

  const submit = () => {
    if (saving) return;
    if (!Number.isInteger(form.sortOrder) || form.sortOrder < 0) {
      toast.error('排序应为非负整数');
      return;
    }
    const body: BannerRequest = {
      ...form,
      title: form.title.trim(),
      subtitle: form.subtitle.trim(),
      emoji: form.emoji.trim(),
      targetProductId: form.targetProductId?.trim() ? form.targetProductId.trim() : null,
      sortOrder: Number(form.sortOrder) || 0,
    };
    if (editing) {
      updateMutation.mutate({ id: editing.id, body });
    } else {
      createMutation.mutate(body);
    }
  };

  const dialogOpen = creating || editing !== null;
  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">轮播图管理</h1>
        <Button onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" />
          新建轮播图
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>首页轮播图</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : isError ? (
            <p className="text-sm text-error">加载失败 <Button variant="outline" onClick={() => void refetch()}>重试</Button></p>
          ) : !data || data.length === 0 ? (
            <p className="text-sm text-muted">暂无轮播图</p>
          ) : (
            <Table className="admin-records whitespace-nowrap">
              <TableHeader>
                <TableRow>
                  <TableHead>排序</TableHead>
                  <TableHead>标题</TableHead>
                  <TableHead>副标题</TableHead>
                  <TableHead>色调</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="record-meta max-xl:col-start-1 max-xl:row-start-3"><span className="xl:hidden">排序 </span>{b.sortOrder}</TableCell>
                    <TableCell className="record-name max-xl:col-start-1 max-xl:row-start-1">
                      <span className="mr-1">{b.emoji}</span>
                      {b.title}
                    </TableCell>
                    <TableCell className="text-muted max-xl:col-span-2 max-xl:row-start-2">{b.subtitle}</TableCell>
                    <TableCell className="record-meta max-xl:col-start-1 max-xl:row-start-4">{b.tone === 'ACCENT' ? '暖橘' : '柔和'}</TableCell>
                    <TableCell className="max-xl:col-start-2 max-xl:row-start-1 max-xl:text-right">
                      <Badge variant={b.status === 'ACTIVE' ? 'default' : 'secondary'}>
                        {b.status === 'ACTIVE' ? '启用' : '停用'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right max-xl:col-start-2 max-xl:row-span-2 max-xl:row-start-3">
                      <Button variant="ghost" size="sm" aria-label="编辑" onClick={() => openEdit(b)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="删除"
                        onClick={() => setDeleting(b)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={(open) => !open && !saving && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? '编辑轮播图' : '新建轮播图'}</DialogTitle>
            <DialogDescription>目标商品留空时，轮播图仅展示。排序值越小越靠前。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="banner-tone">色调</Label>
                <Select value={form.tone} onValueChange={(v) => setForm({ ...form, tone: v as BannerTone })}>
                  <SelectTrigger id="banner-tone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BANNER_TONES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t === 'ACCENT' ? '暖橘' : '柔和'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="banner-emoji">Emoji</Label>
                <Input
                  id="banner-emoji"
                  value={form.emoji}
                  onChange={(e) => setForm({ ...form, emoji: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="banner-title">标题</Label>
              <Input
                id="banner-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="banner-subtitle">副标题</Label>
              <Input
                id="banner-subtitle"
                value={form.subtitle}
                onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="banner-target">目标商品 ID(可空)</Label>
                <Input
                  id="banner-target"
                  value={form.targetProductId ?? ''}
                  onChange={(e) => setForm({ ...form, targetProductId: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="banner-sort">排序</Label>
                <Input
                  id="banner-sort"
                  type="number" min="0" step="1"
                  value={form.sortOrder}
                  onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="banner-active">状态</Label>
              <Select
                value={form.active ? 'ACTIVE' : 'INACTIVE'}
                onValueChange={(v) => setForm({ ...form, active: v === 'ACTIVE' })}
              >
                <SelectTrigger id="banner-active">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">启用</SelectItem>
                  <SelectItem value="INACTIVE">停用</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={closeDialog}>
              取消
            </Button>
            <Button onClick={submit} disabled={saving || !form.title.trim() || !form.subtitle.trim() || !form.emoji.trim()}>
              {saving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open && !deleteMutation.isPending) setDeleting(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除轮播图</DialogTitle>
            <DialogDescription>确认删除「{deleting?.title}」？删除后无法恢复。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={deleteMutation.isPending} onClick={() => setDeleting(null)}>取消</Button>
            <Button variant="destructive" disabled={deleteMutation.isPending}
              onClick={() => deleting && deleteMutation.mutate(deleting.id)}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
