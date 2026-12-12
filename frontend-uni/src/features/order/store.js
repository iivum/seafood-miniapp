import { OrderAPI } from './api'

class OrderStore {
  constructor() {
    this.state = {
      orders: [],
      current: null,
      isLoading: false,
      isError: false,
      errorMessage: null,
    }
    this.listeners = new Set()
  }
  getState() {
    return this.state
  }
  subscribe(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  _setState(patch) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l(this.state))
  }
  async refresh() {
    this._setState({ isLoading: true, isError: false, errorMessage: null })
    try {
      const orders = await OrderAPI.list()
      this._setState({ orders, isLoading: false })
      return orders
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to load orders'
      this._setState({ isLoading: false, isError: true, errorMessage: message })
      throw err
    }
  }
  async loadById(id) {
    const order = await OrderAPI.getById(id)
    this._setState({ current: order })
    return order
  }
  async placeOrder(body) {
    if (!body.items?.length) throw new Error('请选择商品')
    return this.create({ ...body, fromCart: true })
  }
  async placeDirectBuyOrder(body) {
    if (!body.items?.length) throw new Error('请选择商品')
    return this.create({ ...body, fromCart: false })
  }
  async create(body) {
    const order = await OrderAPI.create(body)
    this._setState({
      orders: [order, ...this.state.orders],
      current: order,
    })
    return order
  }
  async cancel(id, reason) {
    const order = await OrderAPI.cancel(id, reason)
    this._setState({
      orders: this.state.orders.map((o) => (o.id === id ? order : o)),
      current: this.state.current && this.state.current.id === id ? order : this.state.current,
    })
    return order
  }
  async requestRefund(id, amount, reason) {
    const prevOrders = this.state.orders
    const prevCurrent = this.state.current
    this._setState({
      orders: this.state.orders.map((o) => (o.id === id ? { ...o, status: 'REFUNDING' } : o)),
      current:
        this.state.current && this.state.current.id === id
          ? { ...this.state.current, status: 'REFUNDING' }
          : this.state.current,
    })
    try {
      const refund = await OrderAPI.requestRefund(id, { amount, reason })
      return { orderStatus: 'REFUNDING', updatedAt: refund.updatedAt }
    } catch (err) {
      this._setState({ orders: prevOrders, current: prevCurrent })
      throw err
    }
  }
  filter(status) {
    return status ? this.state.orders.filter((o) => o.status === status) : this.state.orders
  }
}
const orderStore = new OrderStore()
export { orderStore, OrderStore }
