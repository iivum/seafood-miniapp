import { get, request } from '@/shared/api/request'

export const ProductAPI = {
  getById(id) {
    return get('/products/' + encodeURIComponent(id))
  },
  async getProducts({ page = 0, pageSize = 20, category, keyword }) {
    // Spring 只支持分类和分页。搜索按页读取在售商品，不能只过滤首屏。
    const term = keyword?.trim().toLowerCase()
    const products = []
    let result
    do {
      result = await request({
        url: '/products',
        data: { page, size: term ? 100 : pageSize, category },
      })
      const rows = result.content ?? result.products
      if (!Array.isArray(rows)) throw new Error('商品列表格式错误')
      if (!term) {
        if (!result.content) return result
        return {
          products: rows,
          page,
          totalPages: result.totalPages,
          totalProducts: result.totalElements ?? rows.length,
          hasNext: page + 1 < result.totalPages,
          hasPrev: page > 0,
        }
      }
      products.push(...rows.filter((p) => p.name?.toLowerCase().includes(term)))
      page++
    } while (page < result.totalPages)
    return {
      products,
      page: 0,
      totalPages: 1,
      totalProducts: products.length,
      hasNext: false,
      hasPrev: false,
    }
  },
}
