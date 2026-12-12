import type { QueryClient } from '@tanstack/react-query';

export function refreshOrders(client: QueryClient) {
  return Promise.all(['order-detail', 'orders', 'dashboard', 'refunds', 'products', 'products-stats'].map(
    (key) => client.invalidateQueries({ queryKey: [key] }),
  ));
}
