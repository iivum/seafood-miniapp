import { api } from '@/lib/api';
import type {
  BatchShipRequest, BatchShipResponse, OrderDetailResponse, OrderResponse, OrderStatusCode,
  PageResponse, Shipment,
} from '@/types/api';

interface ListParams {
  page?: number;
  size?: number;
  orderId?: string;
  status?: OrderStatusCode;
}

export const ordersApi = {
  list: async (params: ListParams = {}): Promise<PageResponse<OrderResponse>> => {
    const res = await api.get<PageResponse<OrderResponse>>('/admin/orders', { params });
    return res.data;
  },
  detail: async (id: string): Promise<OrderDetailResponse> => {
    const res = await api.get<OrderDetailResponse>(`/admin/orders/${encodeURIComponent(id)}/detail`);
    return res.data;
  },
  ship: async (id: string, tracking?: Shipment): Promise<OrderResponse> => {
    const res = await api.post<OrderResponse>(`/admin/orders/${encodeURIComponent(id)}/ship`, tracking);
    return res.data;
  },
  addTracking: async (id: string, tracking: Shipment): Promise<OrderResponse> => {
    const res = await api.post<OrderResponse>(`/admin/orders/${encodeURIComponent(id)}/tracking`, tracking);
    return res.data;
  },
  cancel: async (id: string): Promise<OrderResponse> => {
    const res = await api.post<OrderResponse>(`/admin/orders/${encodeURIComponent(id)}/cancel`);
    return res.data;
  },
  batchShip: async (body: BatchShipRequest): Promise<BatchShipResponse> => {
    const res = await api.post<BatchShipResponse>('/admin/orders/batch-ship', body);
    return res.data;
  },
  exportCsv: async (params: Pick<ListParams, 'status' | 'orderId'> = {}): Promise<Blob> => {
    const res = await api.get<Blob>('/admin/orders/export', { params, responseType: 'blob' });
    return res.data;
  },
};
