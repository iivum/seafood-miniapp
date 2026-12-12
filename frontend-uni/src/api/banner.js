import { request } from '@/shared/api/request'

class BannerAPI {
  static get BASE_ENDPOINT() {
    return '/banners'
  }
  static async getBanners() {
    try {
      const response = await request({
        url: BannerAPI.BASE_ENDPOINT,
        method: 'GET',
      })
      return Array.isArray(response) ? response : []
    } catch (error) {
      console.warn('[BannerAPI] 拉取 banner 失败,降级空列表:', error && error.message)
      return []
    }
  }
}
export { BannerAPI }
