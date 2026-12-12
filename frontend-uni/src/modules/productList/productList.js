import { ProductAPI } from '@/features/product/api'

class ProductListModule {
  constructor(options = {}) {
    this.revision = 0
    this.pageSize = options.pageSize || 20
    this.state = {
      products: [],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        currentPage: 0,
        totalPages: 0,
        totalProducts: 0,
      },
      filters: {
        category: undefined,
        keyword: undefined,
      },
      hasNext: false,
      hasPrev: false,
    }
  }
  async loadProducts(params = {}) {
    const revision = ++this.revision
    const loadParams = {
      page: params.page !== undefined ? params.page : 0,
      pageSize: this.pageSize,
      category: params.category !== undefined ? params.category : this.state.filters.category,
      keyword: params.keyword !== undefined ? params.keyword : this.state.filters.keyword,
    }
    if (params.category !== undefined) {
      this.state.filters.category = params.category
    }
    if (params.keyword !== undefined) {
      this.state.filters.keyword = params.keyword
    }
    this.state.isLoading = true
    this.state.isError = false
    this.state.error = null
    try {
      const response = await ProductAPI.getProducts(loadParams)
      if (revision !== this.revision) return
      this.state.products = response.products
      this.state.pagination = {
        currentPage: response.page,
        totalPages: response.totalPages,
        totalProducts: response.totalProducts,
      }
      this.state.hasNext = response.hasNext
      this.state.hasPrev = response.hasPrev
    } catch (error) {
      if (revision !== this.revision) return
      this.state.isError = true
      this.state.error = error instanceof Error ? error : new Error('Unknown error occurred')
      this.state.products = []
      this.state.hasNext = false
      this.state.hasPrev = false
    } finally {
      if (revision === this.revision) this.state.isLoading = false
    }
  }
  async loadNextPage() {
    if (!this.state.hasNext || this.state.isLoading) {
      return
    }
    const revision = this.revision
    const nextPage = this.state.pagination.currentPage + 1
    this.state.isLoading = true
    try {
      const response = await ProductAPI.getProducts({
        page: nextPage,
        pageSize: this.pageSize,
        category: this.state.filters.category,
        keyword: this.state.filters.keyword,
      })
      if (revision !== this.revision) return
      this.state.products = [...this.state.products, ...response.products]
      this.state.pagination = {
        currentPage: response.page,
        totalPages: response.totalPages,
        totalProducts: response.totalProducts,
      }
      this.state.hasNext = response.hasNext
      this.state.hasPrev = response.hasPrev
    } catch (error) {
      if (revision !== this.revision) return
      this.state.isError = true
      this.state.error = error instanceof Error ? error : new Error('Unknown error occurred')
    } finally {
      if (revision === this.revision) this.state.isLoading = false
    }
  }
  async refreshProducts() {
    this.state.products = []
    await this.loadProducts({ page: 0 })
  }
  clearError() {
    this.state.isError = false
    this.state.error = null
  }
  getProductBadgeText(product) {
    return product.onSale ? '促销' : null
  }
  getEmptyStateMessage() {
    if (this.state.filters.keyword) {
      return '未找到相关商品'
    }
    if (this.state.filters.category) {
      return '该分类下暂无商品'
    }
    return '暂无商品'
  }
  getErrorMessage() {
    if (!this.state.error) {
      return ''
    }
    const message = this.state.error.message
    if (message.includes('Network')) {
      return '网络连接失败，请检查网络设置'
    }
    if (message.includes('Internal server')) {
      return '服务器错误，请稍后重试'
    }
    return `加载失败: ${message}`
  }
  get isEmpty() {
    return this.state.products.length === 0
  }
  get isLoading() {
    return this.state.isLoading
  }
  get isError() {
    return this.state.isError
  }
  get hasNext() {
    return this.state.hasNext
  }
  get hasPrev() {
    return this.state.pagination.currentPage > 0
  }
  get isLoadingMore() {
    return this.state.isLoading && this.state.pagination.currentPage > 0
  }
}
export { ProductListModule }
