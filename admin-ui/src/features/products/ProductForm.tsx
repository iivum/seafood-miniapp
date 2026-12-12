import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { PRODUCT_CATEGORIES, PRODUCT_STATUSES } from '@/types/api';

const statusLabels = { ACTIVE: '在售', OUT_OF_STOCK: '缺货', DISCONTINUED: '已下架' };

const productSchema = z.object({
  name: z.string().trim().min(1, '请输入商品名称').max(100, '名称不超过 100 字符'),
  description: z.string().max(2000, '描述不超过 2000 字符').default(''),
  price: z.coerce.number().positive('价格必须大于 0'),
  stock: z.coerce.number().int('库存必须为整数').min(0, '库存不能为负数'),
  category: z.string().min(1, '请选择分类'),
  status: z.enum(PRODUCT_STATUSES).default('ACTIVE'),
  imageUrl: z.string().default(''),
  images: z
    .array(
      z.object({
        url: z.string().min(1, '图片 URL 不能为空'),
        isPrimary: z.boolean().default(false),
      }),
    )
    .max(9, '最多 9 张图片')
    .default([]),
  skus: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().trim().min(1, 'SKU 名称必填').max(100, 'SKU 名称不超过 100 字符'),
        specs: z.record(z.string()).default({}),
        price: z.coerce.number().positive('SKU 价格必须大于 0'),
        stock: z.coerce.number().int().min(0, 'SKU 库存不能为负'),
        sortOrder: z.coerce.number().int().min(0).max(99).default(0),
      }),
    )
    .max(50, 'SKU 最多 50 个')
    .default([]),
});

export type ProductFormValues = z.infer<typeof productSchema>;

interface ProductFormProps {
  defaultValues?: Partial<ProductFormValues>;
  onSubmit: (values: ProductFormValues) => Promise<void> | void;
  onCancel: () => void;
  submitting: boolean;
  submitLabel?: string;
}

export function ProductForm({ defaultValues, onSubmit, onCancel, submitting, submitLabel = '创建' }: ProductFormProps) {
  const { register, handleSubmit, formState, setValue, watch, getValues, control } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: '',
      description: '',
      price: 0,
      stock: 0,
      category: '',
      status: 'ACTIVE',
      imageUrl: '',
      images: [],
      skus: [],
      ...defaultValues,
    },
  });
  const { fields: imageFields, append: appendImage, remove: removeImage } = useFieldArray({ control, name: 'images' });
  const { fields: skuFields, append: appendSku, remove: removeSku } = useFieldArray({ control, name: 'skus' });
  const category = watch('category');
  const status = watch('status');
  const price = watch('price');
  const stock = watch('stock');
  const hasDefaultSku = skuFields.length > 0;

  // 库存决定在售或缺货，只有手动下架才与库存无关。
  const saleStatus = stock > 0 ? 'ACTIVE' : 'OUT_OF_STOCK';
  useEffect(() => {
    if (status !== 'DISCONTINUED' && status !== saleStatus) setValue('status', saleStatus);
  }, [saleStatus, status, setValue]);

  // 小程序下单使用第一项规格，价格及库存始终由上方的商品字段维护。
  useEffect(() => {
    if (hasDefaultSku) {
      setValue('skus.0.price', price);
      setValue('skus.0.stock', stock);
    }
  }, [hasDefaultSku, price, stock, setValue]);

  function deleteSku(index: number) {
    const nextDefault = getValues('skus.1');
    if (index === 0 && nextDefault) {
      setValue('price', nextDefault.price);
      setValue('stock', nextDefault.stock);
    }
    removeSku(index);
  }

  // 3.10 上传中状态 + 错误
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length || uploading) return;
    if (imageFields.length + files.length > 9) {
      setUploadError('最多 9 张图片，请重新选择');
      return;
    }
    if (files.some((f) => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
      || !f.size || f.size > 5 * 1024 * 1024)) {
      setUploadError('仅支持 5 MB 以内的 JPG、PNG 和 WebP 图片');
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      for (const file of files) fd.append('files', file);
      const { data } = await api.post<{ files: { url: string }[] }>('/admin/uploads', fd);
      appendImage(data.files.map(({ url }, i) => ({ url, isPrimary: !getValues('images').length && i === 0 })));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '上传失败');
    } finally {
      setUploading(false);
      // 重置 input,允许重复选同一文件
      e.target.value = '';
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={handleSubmit(async (values) => {
        // 第一张主图同步到 imageUrl(向后兼容)
        const primary = values.images.find((i) => i.isPrimary) ?? values.images[0];
        await onSubmit({ ...values, imageUrl: primary?.url ?? '' });
      })}
      noValidate
    >
      <div className="space-y-2">
        <Label htmlFor="product-name">商品名称</Label>
        <Input id="product-name" {...register('name')} aria-invalid={Boolean(formState.errors.name)} />
        {formState.errors.name ? (
          <p className="text-sm text-error">{formState.errors.name.message}</p>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-description">描述</Label>
        {/* 3.9 简易版富文本:textarea,1d 预算不引 tiptap,Sprint 4 升级 */}
        <textarea
          id="product-description"
          {...register('description')}
          className="flex min-h-[100px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
          placeholder="商品描述(最多 2000 字符)"
        />
        {formState.errors.description ? (
          <p className="text-sm text-error">{formState.errors.description.message}</p>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="product-price">价格(元)</Label>
          <Input
            id="product-price"
            type="number"
            step="0.01"
            min="0"
            {...register('price', { valueAsNumber: true })}
            aria-invalid={Boolean(formState.errors.price)}
          />
          {formState.errors.price ? (
            <p className="text-sm text-error">{formState.errors.price.message}</p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="product-stock">默认库存</Label>
          <Input
            id="product-stock"
            type="number"
            min="0"
            {...register('stock', { valueAsNumber: true })}
            aria-invalid={Boolean(formState.errors.stock)}
          />
          {formState.errors.stock ? (
            <p className="text-sm text-error">{formState.errors.stock.message}</p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="product-status">状态</Label>
          <Select value={status} onValueChange={(v) => setValue('status', v as ProductFormValues['status'], { shouldValidate: true })}>
            <SelectTrigger id="product-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRODUCT_STATUSES.filter((s) => s === 'DISCONTINUED' || s === saleStatus).map((s) => (
                <SelectItem key={s} value={s}>
                  {statusLabels[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        {status !== 'DISCONTINUED' && (
          <p className="text-xs text-muted">库存为零时自动标记缺货，补货后恢复在售。手动下架的商品需重新上架。</p>
        )}
        <Label htmlFor="product-category">分类</Label>
        <Select value={category} onValueChange={(v) => setValue('category', v, { shouldValidate: true })}>
          <SelectTrigger id="product-category" aria-invalid={Boolean(formState.errors.category)}>
            <SelectValue placeholder="选择分类" />
          </SelectTrigger>
          <SelectContent>
            {PRODUCT_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {formState.errors.category ? (
          <p className="text-sm text-error">{formState.errors.category.message}</p>
        ) : null}
      </div>

      {/* 3.10 多图上传 */}
      <div className="space-y-2">
        <Label htmlFor="product-images">商品图片（最多 9 张，单张不超过 5 MB）</Label>
        <div className="grid grid-cols-3 gap-2">
          {imageFields.map((field, idx) => {
            const isPrimary = watch(`images.${idx}.isPrimary`);
            return (
              <div key={field.id} className="relative aspect-square rounded-md border border-border overflow-hidden">
                <img src={watch(`images.${idx}.url`)} alt="" className="w-full h-full object-cover" />
                <div className="absolute bottom-1 left-1">
                  {isPrimary ? (
                    <Badge className="bg-accent text-surface">★ 主图</Badge>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        // 重置所有 isPrimary = false,设当前为 true
                        imageFields.forEach((_, i) => setValue(`images.${i}.isPrimary`, i === idx, { shouldValidate: false }));
                      }}
                    >设为主图</Button>
                  )}
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="absolute top-1 right-1 h-6 px-2"
                  aria-label={`移除第 ${idx + 1} 张图片`}
                  onClick={() => {
                    removeImage(idx);
                    if (isPrimary && imageFields.length > 1) setValue('images.0.isPrimary', true);
                    setUploadError(null);
                  }}
                >×</Button>
              </div>
            );
          })}
        </div>
        <Input
          id="product-images"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={handleFileSelect}
          disabled={uploading || imageFields.length >= 9}
        />
        {uploadError ? <p className="text-sm text-error">{uploadError}</p> : null}
        {uploading ? <p className="text-sm text-muted">上传中…</p> : null}
        {formState.errors.images ? (
          <p className="text-sm text-error">{(formState.errors.images as { message?: string })?.message ?? '图片列表错误'}</p>
        ) : null}
      </div>

      {/* 3.11 SKU 行内编辑 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>SKU 规格（可选）</Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => appendSku({
              name: '',
              specs: {},
              price: skuFields.length ? 0 : price,
              stock: skuFields.length ? 0 : stock,
              sortOrder: skuFields.length,
            })}
            disabled={skuFields.length >= 50}
          >+ 添加 SKU</Button>
        </div>
        {hasDefaultSku && <p className="text-xs text-muted">
          小程序当前按第一项规格下单，价格和库存请在上方修改。其他规格仅保存到商品资料。
        </p>}
        {skuFields.map((field, idx) => (
          <div key={field.id} className="grid grid-cols-2 gap-2 items-end p-3 rounded-md border border-border">
            <div className="col-span-2 space-y-1">
              <Label htmlFor={`sku-name-${idx}`} className="text-xs">名称</Label>
              <Input id={`sku-name-${idx}`} {...register(`skus.${idx}.name`)} placeholder="如 200g 装" />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`sku-price-${idx}`} className="text-xs">价格</Label>
              <Input id={`sku-price-${idx}`} readOnly={idx === 0} type="number" step="0.01" {...register(`skus.${idx}.price`, { valueAsNumber: true })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`sku-stock-${idx}`} className="text-xs">库存</Label>
              <Input id={`sku-stock-${idx}`} readOnly={idx === 0} type="number" {...register(`skus.${idx}.stock`, { valueAsNumber: true })} />
            </div>
            <div className="col-span-2 space-y-1">
              <Label htmlFor={`sku-specs-${idx}`} className="text-xs">规格(逗号分隔)</Label>
              <Input
                id={`sku-specs-${idx}`}
                defaultValue={Object.entries(field.specs ?? {}).map(([k, v]) => `${k}=${v}`).join(',')}
                placeholder="净含量=200g,产地=青岛"
                onChange={(e) => {
                  const map: Record<string, string> = {};
                  e.target.value.split(/[,，]/).forEach((p) => {
                    const [k, v] = p.split('=').map((s) => s?.trim());
                    if (k && v) map[k] = v;
                  });
                  setValue(`skus.${idx}.specs`, map, { shouldValidate: false });
                }}
              />
            </div>
            <div className="col-span-2 flex items-center justify-between">
              <span className="text-sm text-error">
                {formState.errors.skus?.[idx]?.name?.message || formState.errors.skus?.[idx]?.price?.message
                  || formState.errors.skus?.[idx]?.stock?.message}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => deleteSku(idx)}>移除规格</Button>
            </div>
          </div>
        ))}
        {formState.errors.skus ? (
          <p className="text-sm text-error">{(formState.errors.skus as { message?: string })?.message ?? 'SKU 列表错误'}</p>
        ) : null}
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          取消
        </Button>
        <Button type="submit" disabled={submitting || formState.isSubmitting || uploading}>
          {submitting ? '提交中…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export default ProductForm;
