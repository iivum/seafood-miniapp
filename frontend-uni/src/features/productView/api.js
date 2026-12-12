import { get, post } from '@/shared/api/request'

const ProductViewAPI = {
  record(productId) {
    return post(`/product-views/${encodeURIComponent(productId)}`, undefined, { needAuth: true })
  },
  list() {
    return get('/product-views', { needAuth: true })
  },
}
export { ProductViewAPI }
