import { get, post } from '@/shared/api/request'

const OrderAPI = {
  async list() {
    const orders = []
    let page = 0
    let result
    do {
      result = await get('/orders?page=' + page + '&size=50&sort=createdAt,desc', {
        needAuth: true,
      })
      if (Array.isArray(result)) return result
      orders.push(...result.content)
      page++
    } while (page < result.totalPages)
    return orders
  },
  getById(id) {
    return get(`/orders/${encodeURIComponent(id)}`, { needAuth: true })
  },
  create(body) {
    return post('/orders', body, { needAuth: true })
  },
  cancel(id, reason) {
    return post(
      `/orders/${encodeURIComponent(id)}/cancel?reason=${encodeURIComponent(reason)}`,
      undefined,
      { needAuth: true },
    )
  },
  ship(id) {
    return post(`/orders/${encodeURIComponent(id)}/ship`, undefined, { needAuth: true })
  },
  pay(id, paymentMethod = 'wechat') {
    return post(`/orders/${encodeURIComponent(id)}/pay`, { paymentMethod }, { needAuth: true })
  },
  remindShip(id) {
    return post(`/orders/${encodeURIComponent(id)}/remind-ship`, undefined, { needAuth: true })
  },
  confirmReceive(id) {
    return post(`/orders/${encodeURIComponent(id)}/confirm-receive`, undefined, { needAuth: true })
  },
  rebuy(id) {
    return post(`/orders/${encodeURIComponent(id)}/rebuy`, undefined, { needAuth: true })
  },
  requestRefund(id, body) {
    return post(`/orders/${encodeURIComponent(id)}/refund`, body, { needAuth: true })
  },
}
export { OrderAPI }
