const DEFAULT_TTL = 5 * 60 * 1000
class SimpleCache {
  constructor() {
    this.store = new Map()
  }
  get(key) {
    const item = this.store.get(key)
    if (!item) return null
    const now = Date.now()
    if (now > item.expiry) {
      this.store.delete(key)
      return null
    }
    return item.value
  }
  set(key, value, ttl = DEFAULT_TTL) {
    const expiry = Date.now() + ttl
    this.store.set(key, { value, expiry })
  }
  remove(key) {
    this.store.delete(key)
  }
  clear() {
    this.store.clear()
  }
  static generateKey(base, params) {
    return `${base}:${JSON.stringify(params || {})}`
  }
}
const cache = new SimpleCache()
export { SimpleCache, cache, DEFAULT_TTL }
