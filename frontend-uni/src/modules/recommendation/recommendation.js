import { ProductAPI } from '@/features/product/api'
import { SimpleCache } from '@/utils/cache.js'

const RECOMMENDATION_CACHE_TTL = 5 * 60 * 1000
const MAX_RECOMMENDATIONS = 10
const RecommendationType = {
  CATEGORY: 'category',
  POPULAR: 'popular',
  CO_PURCHASED: 'co_purchased',
  SIMILAR: 'similar',
}
class RecommendationModule {
  constructor() {
    this.orderHistory = []
    this.coPurchaseMatrix = new Map()
    this.popularProductsCache = []
    this.categoryProductsCache = new Map()
    this.cache = new SimpleCache()
    this.loadOrderHistory()
  }
  loadOrderHistory() {
    try {
      const history = uni.getStorageSync('order_history')
      if (history) {
        this.orderHistory = JSON.parse(history)
      }
      const coPurchase = uni.getStorageSync('co_purchase_matrix')
      if (coPurchase) {
        const parsed = JSON.parse(coPurchase)
        this.coPurchaseMatrix = new Map(Object.entries(parsed))
      }
    } catch (e) {
      console.error('Failed to load order history:', e)
      this.orderHistory = []
      this.coPurchaseMatrix = new Map()
    }
  }
  saveOrderHistory() {
    try {
      uni.setStorageSync('order_history', JSON.stringify(this.orderHistory))
      const coPurchaseObj = Object.fromEntries(this.coPurchaseMatrix)
      uni.setStorageSync('co_purchase_matrix', JSON.stringify(coPurchaseObj))
    } catch (e) {
      console.error('Failed to save order history:', e)
    }
  }
  recordPurchase(product) {
    this.orderHistory.push({
      productId: product.id,
      category: product.category,
      timestamp: Date.now(),
    })
    if (this.orderHistory.length > 100) {
      this.orderHistory = this.orderHistory.slice(-100)
    }
    this.updateCoPurchaseMatrix(product)
    this.saveOrderHistory()
  }
  updateCoPurchaseMatrix(purchasedProduct) {
    const thirtyMinutesAgo = Date.now() - 30 * 60 * 1000
    const recentPurchases = this.orderHistory.filter(
      (item) => item.timestamp > thirtyMinutesAgo && item.productId !== purchasedProduct.id,
    )
    for (const recent of recentPurchases) {
      if (!this.coPurchaseMatrix.has(recent.productId)) {
        this.coPurchaseMatrix.set(recent.productId, [])
      }
      const entries = this.coPurchaseMatrix.get(recent.productId)
      const existing = entries.find((e) => e.productId === purchasedProduct.id)
      if (existing) {
        existing.count++
      } else {
        entries.push({ productId: purchasedProduct.id, count: 1 })
      }
    }
  }
  getCoPurchased(productId) {
    const entries = this.coPurchaseMatrix.get(productId)
    if (!entries) return []
    return entries
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((e) => e.productId)
  }
  async getProductRecommendations(product) {
    const recommendations = []
    const categoryRec = await this.getCategoryRecommendations(product.category, product.id)
    if (categoryRec.products.length > 0) {
      recommendations.push(categoryRec)
    }
    const coPurchasedRec = await this.getCoPurchasedRecommendations(product)
    if (coPurchasedRec.products.length > 0) {
      recommendations.push(coPurchasedRec)
    }
    const popularRec = await this.getPopularRecommendations(product.id)
    if (popularRec.products.length > 0) {
      recommendations.push(popularRec)
    }
    return recommendations
  }
  async getCategoryRecommendations(category, excludeId) {
    const cacheKey = SimpleCache.generateKey('category_recs', { category, excludeId })
    const cached = this.cache.get(cacheKey)
    if (cached) {
      return cached
    }
    try {
      const result = await ProductAPI.getProducts({
        page: 0,
        pageSize: MAX_RECOMMENDATIONS,
        category: category,
      })
      const products = result.products
        .filter((p) => p.id !== excludeId)
        .slice(0, MAX_RECOMMENDATIONS)
      const recommendation = {
        type: RecommendationType.CATEGORY,
        products: products,
        reason: `同类商品推荐（${category}）`,
      }
      this.cache.set(cacheKey, recommendation, RECOMMENDATION_CACHE_TTL)
      return recommendation
    } catch (e) {
      console.error('Failed to get category recommendations:', e)
      return {
        type: RecommendationType.CATEGORY,
        products: [],
        reason: `同类商品推荐（${category}）`,
      }
    }
  }
  async getCoPurchasedRecommendations(product) {
    const coPurchasedIds = this.getCoPurchased(product.id)
    if (coPurchasedIds.length === 0) {
      return {
        type: RecommendationType.CO_PURCHASED,
        products: [],
        reason: '常一起购买',
      }
    }
    try {
      const products = []
      for (const id of coPurchasedIds) {
        try {
          const product = await ProductAPI.getById(id)
          if (product) products.push(product)
        } catch (e) {}
      }
      return {
        type: RecommendationType.CO_PURCHASED,
        products: products.slice(0, MAX_RECOMMENDATIONS),
        reason: '常一起购买',
      }
    } catch (e) {
      console.error('Failed to get co-purchased recommendations:', e)
      return {
        type: RecommendationType.CO_PURCHASED,
        products: [],
        reason: '常一起购买',
      }
    }
  }
  async getPopularRecommendations(excludeId) {
    if (this.popularProductsCache.length > 0) {
      const filtered = this.popularProductsCache.filter((p) => p.id !== excludeId)
      return {
        type: RecommendationType.POPULAR,
        products: filtered.slice(0, MAX_RECOMMENDATIONS),
        reason: '热门商品',
      }
    }
    try {
      const result = await ProductAPI.getProducts({
        page: 0,
        pageSize: MAX_RECOMMENDATIONS * 2,
      })
      const products = result.products.filter((p) => p.id !== excludeId)
      this.popularProductsCache = products
      return {
        type: RecommendationType.POPULAR,
        products: products.slice(0, MAX_RECOMMENDATIONS),
        reason: '热门商品',
      }
    } catch (e) {
      console.error('Failed to get popular recommendations:', e)
      return {
        type: RecommendationType.POPULAR,
        products: [],
        reason: '热门商品',
      }
    }
  }
  async getPersonalizedRecommendations() {
    const recommendations = []
    const categoryCounts = new Map()
    for (const item of this.orderHistory) {
      categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1)
    }
    const sortedCategories = Array.from(categoryCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([category]) => category)
    for (const category of sortedCategories.slice(0, 3)) {
      const rec = await this.getCategoryRecommendations(category, '')
      if (rec.products.length > 0) {
        recommendations.push(rec)
      }
    }
    if (recommendations.length < 3) {
      const popularRec = await this.getPopularRecommendations('')
      if (popularRec.products.length > 0) {
        recommendations.push(popularRec)
      }
    }
    return recommendations
  }
  clearCache() {
    this.popularProductsCache = []
    this.categoryProductsCache.clear()
  }
}
const recommendationModule = new RecommendationModule()
export { RecommendationModule, recommendationModule, RecommendationType }
