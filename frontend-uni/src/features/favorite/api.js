import { get, post, del } from '@/shared/api/request'

const FavoriteAPI = {
  add(productId) {
    return post(`/favorites/${encodeURIComponent(productId)}`, undefined, { needAuth: true })
  },
  remove(productId) {
    return del(`/favorites/${encodeURIComponent(productId)}`, { needAuth: true })
  },
  list() {
    return get('/favorites', { needAuth: true })
  },
}
export { FavoriteAPI }
