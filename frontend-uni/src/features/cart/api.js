import { get, post, put, del } from '@/shared/api/request'

const CartAPI = {
  get() {
    return get('/cart', { needAuth: true })
  },
  addItem(body) {
    return post('/cart/items', body, { needAuth: true })
  },
  updateItem(productId, body) {
    return put(`/cart/items/${encodeURIComponent(productId)}`, body, { needAuth: true })
  },
  removeItem(productId) {
    return del(`/cart/items/${encodeURIComponent(productId)}`, { needAuth: true })
  },
  clear() {
    return del('/cart', { needAuth: true })
  },
}
export { CartAPI }
