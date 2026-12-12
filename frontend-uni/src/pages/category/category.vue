<template>
  <view class="cat-container">
    <view class="cat-topbar safe-area-top">
      <text class="cat-topbar__title">分类</text>
      <view
        class="cat-topbar__search"
        @tap="onSearchTap"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text
          class="van-icon van-icon-search cat-topbar__search-icon"
          style="font-size: 18px"
        ></text>
      </view>
    </view>

    <view class="cat-body">
      <scroll-view class="cat-sidebar" scroll-y="true" enhanced="true" :show-scrollbar="false">
        <view
          v-for="(item, index) in categories"
          :key="item.id"
          :class="
            'cat-sidebar__item ' + (selectedCategory === item.id ? 'cat-sidebar__item--active' : '')
          "
          @tap="onCategoryTap"
          :data-id="item.id"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <text class="cat-sidebar__name">{{ item.name }}</text>
        </view>
      </scroll-view>

      <view class="cat-main">
        <view class="cat-header">
          <text class="cat-header__title">{{ selectedCategoryName }}</text>
          <text class="cat-header__subtitle">{{ selectedCategoryDesc || '每日新鲜直送' }}</text>
        </view>

        <view class="cat-state" v-if="isLoading && products.length === 0">
          <shared-loading message="加载中..."></shared-loading>
        </view>

        <view class="cat-state" v-else-if="isError">
          <shared-empty
            icon="warning-o"
            :message="errorMessage || '加载失败'"
            :retryable="true"
            retry-text="重新加载"
            @retry="onRetry"
          ></shared-empty>
        </view>

        <view class="cat-state" v-else-if="isEmpty">
          <shared-empty icon="search" message="该分类暂无商品"></shared-empty>
        </view>

        <view class="cat-grid" v-else>
          <view v-for="(item, index) in products" :key="item.id" class="cat-grid__cell">
            <navigator
              class="cat-grid__nav"
              :url="'/pages-sub/product/product-detail/product-detail?id=' + item.id"
              open-type="navigate"
            >
              <image
                class="cat-grid__img"
                :src="item.imageUrl"
                mode="aspectFill"
                lazy-load="true"
              ></image>
              <view class="cat-grid__body">
                <text class="cat-grid__name">{{ item.name }}</text>
                <view class="cat-grid__foot">
                  <text class="cat-grid__price">¥ {{ item.price }}</text>
                  <view
                    class="cat-grid__add"
                    @tap.stop="onAddToCart"
                    :data-product="item"
                    hover-class="cat-grid__add--hover"
                    hover-stay-time="100"
                  >
                    <text>+</text>
                  </view>
                </view>
              </view>
            </navigator>
          </view>
        </view>

        <view class="cat-loadmore" v-if="isLoadingMore">
          <shared-loading message="加载更多..." variant="inline"></shared-loading>
        </view>
        <view class="cat-nomore" v-else-if="!hasMore && products.length > 0">
          <text>— 没有更多了 —</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
import { ProductListModule } from '@/modules/productList/productList.js'
import { CartAPI } from '@/features/cart/api'

const productListModule = new ProductListModule({ pageSize: 20 })
const CATEGORIES = [
  { id: '鱼类', name: '鱼类', icon: '🐟', description: '新鲜海鱼' },
  { id: '虾蟹', name: '虾蟹', icon: '🦐', description: '鲜活虾蟹' },
  { id: '贝类', name: '贝类', icon: '🐚', description: '各类贝壳' },
  { id: '软体', name: '软体', icon: '🦑', description: '鱿鱼章鱼' },
  { id: '海藻', name: '海藻', icon: '🌿', description: '海带紫菜' },
]
export default {
  data() {
    return {
      categories: CATEGORIES,
      selectedCategory: null,
      selectedCategoryName: '',
      selectedCategoryDesc: '',
      products: [],
      isLoading: false,
      isLoadingMore: false,
      isError: false,
      isEmpty: false,
      errorMessage: '',
      emptyMessage: '',
      hasMore: true,
    }
  },
  onLoad: function () {
    this.initCategories()
  },

  async onPullDownRefresh() {
    const categoryId = this.selectedCategory
    if (!categoryId) {
      uni.stopPullDownRefresh()
      return
    }
    try {
      await productListModule.refreshProducts()
      this.updateViewFromModule()
      if (!this.isError) uni.showToast({ title: '刷新成功', icon: 'success', duration: 1500 })
    } catch (err) {
      console.error('Refresh failed', err)
      this.handleError(err)
    } finally {
      uni.stopPullDownRefresh()
    }
  },
  async onReachBottom() {
    if (!this.selectedCategory || !productListModule.hasNext || productListModule.isLoading) {
      return
    }
    Object.assign(this, { isLoadingMore: true })
    try {
      await productListModule.loadNextPage()
      this.updateViewFromModule()
    } catch (err) {
      console.error('Load more failed', err)
      uni.showToast({ title: '加载更多失败', icon: 'none' })
    } finally {
      Object.assign(this, { isLoadingMore: false })
    }
  },
  methods: {
    async initCategories() {
      const first = CATEGORIES[0]
      Object.assign(this, {
        selectedCategory: first.id,
        selectedCategoryName: first.name,
        selectedCategoryDesc: first.description,
      })
      await this.loadCategoryProducts(first.id)
    },
    onCategoryTap: function (e) {
      const categoryId = e.currentTarget.dataset.id
      const category = CATEGORIES.find((c) => c.id === categoryId)
      Object.assign(this, {
        selectedCategory: categoryId,
        selectedCategoryName: category ? category.name : '',
        selectedCategoryDesc: category ? category.description : '',
      })
      this.loadCategoryProducts(categoryId)
    },
    async loadCategoryProducts(categoryId) {
      uni.showLoading({ title: '加载中...' })
      try {
        await productListModule.loadProducts({ page: 0, category: categoryId })
        this.updateViewFromModule()
      } catch (err) {
        console.error('Failed to load category products', err)
        this.handleError(err)
      } finally {
        uni.hideLoading()
      }
    },
    updateViewFromModule() {
      Object.assign(this, {
        products: productListModule.state.products,
        isLoading: productListModule.state.isLoading,
        isError: productListModule.state.isError,
        isEmpty: productListModule.isEmpty,
        hasMore: productListModule.hasNext,
        errorMessage: productListModule.getErrorMessage(),
        emptyMessage: productListModule.getEmptyStateMessage(),
      })
    },
    handleError(err) {
      Object.assign(this, {
        isError: true,
        errorMessage: productListModule.getErrorMessage(),
      })
    },
    onAddToCart(e) {
      const product = e.currentTarget.dataset.product
      const productId = product && product.id
      const token = uni.getStorageSync('accessToken')
      if (!token) {
        uni.navigateTo({
          url: '/pages-sub/user/login/login?redirect=/pages/category/category',
        })
        uni.showToast({ title: '请先登录', icon: 'none' })
        return
      }
      CartAPI.addItem({ productId, quantity: 1 })
        .then(() => {
          uni.showToast({ title: '已加入购物车', icon: 'success' })
        })
        .catch((err) => {
          console.error('onAddToCart 失败', err)
          uni.showToast({ title: '加入失败', icon: 'none' })
        })
    },
    onRetry: function () {
      const categoryId = this.selectedCategory
      if (categoryId) {
        this.loadCategoryProducts(categoryId)
      }
    },
    onBackToCategories: function () {
      Object.assign(this, {
        selectedCategory: null,
        selectedCategoryName: '',
        products: [],
        isEmpty: false,
        isError: false,
      })
    },
    onSearchTap: function () {
      uni.switchTab({ url: '/pages/index/index', success: () => uni.$emit('focusSearch') })
    },
  },
}
</script>

<style>
.cat-container {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--bg, #fffbf8);
}

.cat-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 32rpx 20rpx;
  background: var(--bg, #fffbf8);
}

.cat-topbar__title {
  font-family: var(--font-display, serif);
  font-size: 40rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.cat-topbar__search {
  width: 64rpx;
  height: 64rpx;
  border-radius: var(--radius-pill, 9999px);
  background: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2rpx 8rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cat-topbar__search-icon {
  font-size: 30rpx;
}

.cat-body {
  display: flex;
  flex: 1;
}

.cat-sidebar {
  width: 200rpx;
  flex-shrink: 0;
  background: var(--surface, #fff);
  border-right: 1rpx solid var(--border, #eae3e1);
}

.cat-sidebar__item {
  display: flex;
  align-items: center;
  padding: 26rpx 24rpx 26rpx 32rpx;
  font-size: 27rpx;
  color: var(--muted, #5a5451);
  position: relative;
  transition:
    background 0.18s ease,
    color 0.18s ease;
}

.cat-sidebar__item--active {
  background: var(--bg, #fffbf8);
  color: var(--accent-strong, #b83300);
  font-weight: 600;
}

.cat-sidebar__item--active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 24rpx;
  bottom: 24rpx;
  width: 6rpx;
  background: var(--accent, #db633c);
  border-radius: 0 6rpx 6rpx 0;
}

.cat-sidebar__name {
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cat-main {
  flex: 1;
  min-width: 0;
  padding: 0 16rpx 32rpx;
}

.cat-header {
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--bg, #fffbf8);
  padding: 32rpx 16rpx 16rpx;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.cat-header__title {
  font-family: var(--font-display, serif);
  font-size: 36rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.cat-header__subtitle {
  font-size: 22rpx;
  color: var(--muted, #5a5451);
}

.cat-state {
  padding: 64rpx 16rpx;
}

.cat-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 0 0;
}

.cat-grid__cell {
  width: calc(50% - 8rpx);
  margin-bottom: 16rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  overflow: hidden;
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease;
}

.cat-grid__cell:active {
  transform: scale(0.99);
  box-shadow: 0 1rpx 4rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cat-grid__nav {
  display: flex;
  flex-direction: column;
}

.cat-grid__img {
  width: 100%;
  height: 280rpx;
  background: var(--bg, #fffbf8);
  object-fit: cover;
  display: block;
}

.cat-grid__body {
  padding: 14rpx 18rpx 18rpx;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.cat-grid__name {
  font-size: 26rpx;
  color: var(--fg, #231814);
  line-height: 1.35;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  min-height: 70rpx;
}

.cat-grid__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6rpx;
}

.cat-grid__price {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.cat-grid__add {
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32rpx;
  line-height: 1;
  font-weight: 300;
  box-shadow: 0 4rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cat-grid__add--hover {
  background: var(--accent-strong, #b83300);
  transform: scale(0.95);
}

.cat-loadmore,
.cat-nomore {
  padding: 24rpx 0;
  text-align: center;
  color: var(--muted, #5a5451);
  font-size: 24rpx;
}
</style>
