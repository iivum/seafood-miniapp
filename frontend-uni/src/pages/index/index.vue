<template>
  <view class="home-container">
    <view class="home-header safe-area-top">
      <view class="home-location-row">
        <view class="home-location">
          <text
            class="van-icon van-icon-location-o home-location__icon"
            style="font-size: 18px"
          ></text>
          <text class="home-location__text">厦门·高崎码头</text>
        </view>
        <view class="home-bell" @tap="onBellTap" hover-class="is-clicked" hover-stay-time="100">
          <text class="van-icon van-icon-orders-o home-bell__icon" style="font-size: 18px"></text>
        </view>
      </view>
      <view class="home-search">
        <text class="van-icon van-icon-search home-search__icon" style="font-size: 18px"></text>
        <input
          class="home-search__input"
          :focus="searchFocused"
          @blur="searchFocused = false"
          placeholder="试试「波龙」「黄花鱼」"
          :value="searchKeyword"
          confirm-type="search"
          @input="onSearchInput"
          @confirm="onSearch"
        />
        <text
          class="home-search__btn"
          @tap="onSearch"
          hover-class="is-clicked"
          hover-stay-time="100"
          >搜索</text
        >
      </view>
    </view>

    <swiper
      class="home-banner"
      v-if="banners.length"
      indicator-dots="true"
      indicator-color="rgba(255, 255, 255, 0.4)"
      indicator-active-color="var(--accent, #db633c)"
      autoplay="true"
      interval="3500"
      duration="500"
      circular="true"
    >
      <swiper-item
        v-for="(item, index) in banners"
        :key="item.id"
        @tap="onBannerTap"
        :data-banner-id="item.id"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <view :class="'home-banner__item home-banner__item--' + item.tone">
          <text class="home-banner__emoji">{{ item.emoji }}</text>
          <view class="home-banner__copy">
            <text class="home-banner__title">{{ item.title }}</text>
            <text class="home-banner__subtitle">{{ item.subtitle }}</text>
          </view>
        </view>
      </swiper-item>
    </swiper>

    <scroll-view scroll-x="true" class="home-category-row" enhanced="true" :show-scrollbar="false">
      <view
        v-for="(item, index) in categories"
        :key="item.id"
        :class="['home-category', { 'home-category-active': activeCategory === item.id }]"
        @tap="onCategoryTap"
        :data-category="item.id"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <view class="home-category__icon">
          <text>{{ item.icon }}</text>
        </view>
        <text class="home-category__label">{{ item.name }}</text>
      </view>
    </scroll-view>

    <view class="home-section-header">
      <text class="home-section-title"
        >{{ searchKeyword ? '搜索结果' : '今日' }}
        <text class="home-section-title__count">{{ totalProducts }}</text> 款商品</text
      >
      <text
        class="home-section-link"
        @tap="onClearFilter"
        hover-class="is-clicked"
        hover-stay-time="100"
        >查看全部→</text
      >
    </view>

    <view class="home-state" v-if="isLoading && products.length === 0">
      <shared-loading message="加载中..."></shared-loading>
    </view>

    <view class="home-state" v-else-if="isError">
      <shared-empty
        icon="warning-o"
        :message="errorMessage || '加载失败'"
        :retryable="true"
        retry-text="重新加载"
        @retry="onRetry"
      ></shared-empty>
    </view>

    <view class="home-state" v-else-if="isEmpty">
      <shared-empty
        icon="search"
        :message="emptyMessage"
        :retryable="true"
        retry-text="查看全部"
        @retry="onClearFilter"
      ></shared-empty>
    </view>

    <view class="home-grid" v-else>
      <view v-for="(item, index) in products" :key="item.id" class="home-grid__cell">
        <navigator
          class="home-grid__nav"
          :url="'/pages-sub/product/product-detail/product-detail?id=' + item.id"
          open-type="navigate"
        >
          <image
            class="home-grid__img"
            :src="item.imageUrl"
            mode="aspectFill"
            lazy-load="true"
          ></image>
          <view class="home-grid__body">
            <text class="home-grid__name">{{ item.name }}</text>
            <view class="home-grid__foot">
              <text class="home-grid__price">¥ {{ item.price }}</text>
              <view
                class="home-grid__add"
                @tap.stop="onAddToCart"
                :data-product="item"
                hover-class="home-grid__add--hover"
                hover-stay-time="100"
              >
                <text>+</text>
              </view>
            </view>
          </view>
        </navigator>
      </view>
    </view>

    <view class="home-loadmore" v-if="isLoadingMore">
      <shared-loading message="加载更多..." variant="inline"></shared-loading>
    </view>
    <view class="home-nomore" v-else-if="!hasMore && products.length > 0">
      <text>— 没有更多了 —</text>
    </view>
  </view>
</template>

<script>
import { ProductListModule } from '@/modules/productList/productList.js'
import { BannerAPI } from '@/api/banner.js'
import { CartAPI } from '@/features/cart/api'

const productListModule = new ProductListModule({ pageSize: 20 })
const CATEGORIES = [
  { id: '鱼类', name: '鱼类', icon: '🐟' },
  { id: '虾蟹', name: '虾蟹', icon: '🦐' },
  { id: '贝类', name: '贝类', icon: '🐚' },
  { id: '软体', name: '软体', icon: '🦑' },
  { id: '海藻', name: '海藻', icon: '🌿' },
]
export default {
  data() {
    return {
      categories: CATEGORIES,
      activeCategory: '',
      products: [],
      totalProducts: 0,
      banners: [],
      isLoading: false,
      isLoadingMore: false,
      isError: false,
      isEmpty: false,
      errorMessage: '',
      emptyMessage: '',
      hasMore: true,
      searchKeyword: '',
      searchFocused: false,
    }
  },
  onUnload() {
    uni.$off('focusSearch', this.focusSearch)
  },
  onLoad: function () {
    uni.$on('focusSearch', this.focusSearch)
    this.initProductList()
    this.loadBanners()
  },

  async onPullDownRefresh() {
    productListModule.clearError()
    try {
      await productListModule.refreshProducts()
      this.updateViewFromModule()
      if (!this.isError) uni.showToast({ title: '刷新成功', icon: 'success', duration: 1500 })
    } catch (err) {
      console.error('Pull to refresh failed', err)
      this.handleError(err)
    } finally {
      uni.stopPullDownRefresh()
    }
  },
  async onReachBottom() {
    if (!productListModule.hasNext || productListModule.isLoading) {
      return
    }
    Object.assign(this, { isLoadingMore: true })
    try {
      await productListModule.loadNextPage()
      this.updateViewFromModule()
    } catch (err) {
      console.error('Load more failed', err)
      uni.showToast({
        title: '加载更多失败',
        icon: 'none',
      })
    } finally {
      Object.assign(this, { isLoadingMore: false })
    }
  },
  methods: {
    focusSearch() {
      this.searchFocused = true
    },
    async loadBanners() {
      try {
        const banners = await BannerAPI.getBanners()
        Object.assign(this, { banners })
      } catch (err) {
        console.warn('Failed to load banners', err)
        Object.assign(this, { banners: [] })
      }
    },
    onBannerTap(e) {
      const bannerId = e.currentTarget.dataset.bannerId
      const banner = (this.banners || []).find((b) => b.id === bannerId)
      if (banner && banner.targetProductId) {
        uni.navigateTo({
          url: `/pages-sub/product/product-detail/product-detail?id=${banner.targetProductId}`,
        })
      }
    },
    async initProductList() {
      uni.showLoading({ title: '加载中...' })
      try {
        await productListModule.loadProducts({ page: 0 })
        this.updateViewFromModule()
      } catch (err) {
        console.error('Failed to load products', err)
        this.handleError(err)
      } finally {
        uni.hideLoading()
      }
    },
    updateViewFromModule() {
      Object.assign(this, {
        products: productListModule.state.products,
        totalProducts: productListModule.state.pagination.totalProducts,
        isLoading: productListModule.state.isLoading,
        isError: productListModule.state.isError,
        isEmpty: productListModule.isEmpty,
        hasMore: productListModule.hasNext,
        errorMessage: productListModule.getErrorMessage(),
        emptyMessage: productListModule.getEmptyStateMessage(),
      })
    },
    handleError(err) {
      const errorMessage = productListModule.getErrorMessage()
      Object.assign(this, {
        isError: true,
        errorMessage: errorMessage,
      })
      uni.showToast({
        title: errorMessage,
        icon: 'none',
        duration: 2000,
      })
    },
    async onRetry() {
      productListModule.clearError()
      await this.initProductList()
    },
    onAddToCart(e) {
      const product = e.currentTarget.dataset.product
      const productId = product && product.id
      const token = uni.getStorageSync('accessToken')
      if (!token) {
        uni.navigateTo({
          url: '/pages-sub/user/login/login?redirect=/pages/index/index',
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
    onSearchInput: function (e) {
      Object.assign(this, {
        searchKeyword: e.detail.value,
      })
    },
    async onSearch() {
      const keyword = this.searchKeyword.trim()
      uni.showLoading({ title: '搜索中...' })
      try {
        await productListModule.loadProducts({ page: 0, keyword: keyword })
        this.updateViewFromModule()
      } catch (err) {
        console.error('Search failed', err)
        this.handleError(err)
      } finally {
        uni.hideLoading()
      }
    },
    onCategoryTap: function (e) {
      const category = e.currentTarget.dataset.category
      Object.assign(this, { activeCategory: category })
      uni.showLoading({ title: '加载中...' })
      productListModule
        .loadProducts({ page: 0, category: category })
        .then(() => this.updateViewFromModule())
        .catch((err) => this.handleError(err))
        .finally(() => uni.hideLoading())
    },
    onClearFilter: function () {
      this.activeCategory = ''
      this.searchKeyword = ''
      uni.showLoading({ title: '加载中...' })
      productListModule
        .loadProducts({ page: 0, category: '', keyword: '' })
        .then(() => this.updateViewFromModule())
        .catch((err) => this.handleError(err))
        .finally(() => uni.hideLoading())
    },
    onBellTap() {
      uni.navigateTo({ url: '/pages-sub/order/order-list/order-list' })
    },
  },
}
</script>

<style>
.home-category-active {
  color: var(--accent, #db633c);
  font-weight: 700;
}
.home-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 32rpx;
}

.home-header {
  padding: 16rpx 32rpx 0;
}

.home-location-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.home-location {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.home-location__icon {
  font-size: 24rpx;
}

.home-location__text {
  font-size: 26rpx;
  font-weight: 500;
  color: var(--fg, #231814);
}

.home-bell {
  width: 64rpx;
  height: 64rpx;
  border-radius: var(--radius-pill, 9999px);
  background: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2rpx 8rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.home-bell__icon {
  font-size: 32rpx;
}

.home-search {
  display: flex;
  align-items: center;
  gap: 12rpx;
  height: 76rpx;
  margin-top: 20rpx;
  padding: 0 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-pill, 9999px);
  box-shadow: inset 0 0 0 1rpx var(--border, #e6e0dd);
  box-sizing: border-box;
}

.home-search__icon {
  font-size: 28rpx;
  color: var(--muted, #6b615d);
}

.home-search__input {
  flex: 1;
  font-size: 26rpx;
  color: var(--fg, #231814);
}

.home-search__btn {
  font-size: 26rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.home-banner {
  width: 100%;
  height: 320rpx;
  margin-top: 24rpx;
}

.home-banner__item {
  position: relative;
  width: calc(100% - 48rpx);
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 48rpx;
  border-radius: var(--radius-xl, 14px);
  margin: 0 24rpx;
  box-sizing: border-box;
  box-shadow: 0 4rpx 16rpx var(--shadow-md, rgba(35, 24, 20, 0.07));

  background: var(--accent-deep, #64230d);
  color: var(--surface, #fff);
}

.home-banner__emoji {
  position: absolute;
  top: 24rpx;
  right: 32rpx;
  font-size: 40rpx;
  opacity: 0.55;
}

.home-banner__copy {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  max-width: 78%;
}

.home-banner__title {
  font-family: var(--font-display, serif);
  font-size: 40rpx;
  font-weight: 600;
  line-height: 1.3;
}

.home-banner__subtitle {
  font-size: 26rpx;
  opacity: 0.8;
}

.home-category-row {
  white-space: nowrap;
  padding: 32rpx 24rpx 8rpx;
  background: var(--bg, #fffbf8);

  display: block;
  overflow-x: auto;
  overflow-y: hidden;
}

.home-category {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  width: 112rpx;
  margin-right: 24rpx;
}

.home-category:last-child {
  margin-right: 0;
}

.home-category__icon {
  width: 96rpx;
  height: 96rpx;
  border-radius: var(--radius-pill, 9999px);
  background: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
  margin-bottom: 8rpx;
  box-shadow: 0 2rpx 8rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.home-category__label {
  font-size: 24rpx;
  color: var(--fg, #231814);
  text-align: center;
}

.home-section-header {
  padding: 32rpx 32rpx 16rpx;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.home-section-title {
  font-family: var(--font-display, serif);
  font-size: 36rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.home-section-title__count {
  color: var(--accent, #db633c);
}

.home-section-link {
  font-size: 24rpx;
  color: var(--muted, #5a5451);
}

.home-state {
  padding: 64rpx 32rpx;
}

.home-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 0 16rpx;
}

.home-grid__cell {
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

.home-grid__cell:active {
  transform: scale(0.99);
  box-shadow: 0 1rpx 4rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.home-grid__nav {
  display: flex;
  flex-direction: column;
}

.home-grid__img {
  width: 100%;
  height: 320rpx;
  background: var(--bg, #fffbf8);
  object-fit: cover;
  display: block;
}

.home-grid__body {
  padding: 16rpx 20rpx 20rpx;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.home-grid__name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  line-height: 1.35;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  min-height: 76rpx;
}

.home-grid__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8rpx;
}

.home-grid__price {
  font-family: var(--font-display, serif);
  font-size: 36rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.home-grid__add {
  width: 56rpx;
  height: 56rpx;
  border-radius: 50%;
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
  line-height: 1;
  font-weight: 300;
  box-shadow: 0 4rpx 12rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.home-grid__add--hover {
  background: var(--accent-strong, #b83300);
  transform: scale(0.95);
}

.home-loadmore,
.home-nomore {
  padding: 32rpx 0;
  text-align: center;
  color: var(--muted, #5a5451);
  font-size: 24rpx;
}

.home-nomore text {
  letter-spacing: 0.5rpx;
}
</style>
