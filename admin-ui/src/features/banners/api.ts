import { api } from '@/lib/api';
import type { BannerRequest, BannerResponse } from '@/types/api';

/**
 * Banner 管理 API(对齐 productsApi)。
 * 公共读 `/admin/banners`(active);admin 全量 `/admin/banners/all`(含 INACTIVE);
 * 写操作 `/admin/banners`(@PreAuthorize ADMIN)。携带 admin JWT + CSRF 由 lib/api 拦截器统一处理。
 */
export const bannersApi = {
  /** admin 全量列表(含停用),按 sortOrder 升序。 */
  listAll: async (): Promise<BannerResponse[]> => {
    const res = await api.get<BannerResponse[]>('/admin/banners/all');
    return res.data;
  },
  get: async (id: string): Promise<BannerResponse> => {
    const res = await api.get<BannerResponse>(`/admin/banners/${encodeURIComponent(id)}`);
    return res.data;
  },
  create: async (body: BannerRequest): Promise<BannerResponse> => {
    const res = await api.post<BannerResponse>('/admin/banners', body);
    return res.data;
  },
  update: async (id: string, body: BannerRequest): Promise<BannerResponse> => {
    const res = await api.put<BannerResponse>(`/admin/banners/${encodeURIComponent(id)}`, body);
    return res.data;
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/admin/banners/${encodeURIComponent(id)}`);
  },
};
