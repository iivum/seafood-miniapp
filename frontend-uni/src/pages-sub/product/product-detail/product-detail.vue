<template>
  <view v-if="isLoading"><shared-loading /></view>
  <shared-empty v-else-if="!product" :message="errorMessage || '商品不存在'" />
  <view v-else class="detail-container">
    <view class="detail-hero">
      <swiper v-if="gallery.length > 1" class="detail-image" indicator-dots circular>
        <swiper-item v-for="(url, index) in gallery" :key="index">
          <image
            class="detail-image"
            :src="url"
            mode="aspectFill"
            lazy-load
            @tap="previewImage(url)"
          />
        </swiper-item>
      </swiper>
      <image
        v-else-if="gallery.length"
        class="detail-image"
        :src="gallery[0]"
        mode="aspectFill"
        @tap="previewImage(gallery[0])"
      />
      <view v-else class="detail-image detail-image--empty">暂无商品图片</view>

      <view class="detail-topbar safe-area-top">
        <view
          class="detail-topbar__btn"
          @tap="onBack"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <text class="detail-topbar__icon">‹</text>
        </view>
        <view class="detail-topbar__actions">
          <view
            class="detail-topbar__btn"
            @tap="onFavoriteTap"
            hover-class="is-clicked"
            hover-stay-time="100"
          >
            <text class="detail-topbar__icon">{{ favorited ? '♥' : '♡' }}</text>
          </view>
          <button
            class="detail-topbar__btn-reset"
            open-type="share"
            hover-class="is-clicked"
            hover-stay-time="100"
          >
            <view class="detail-topbar__btn">
              <text class="detail-topbar__icon">⤴</text>
            </view>
          </button>
        </view>
      </view>
    </view>

    <view class="detail-info">
      <view class="detail-info__price">
        <text class="detail-info__currency">¥</text>
        <text class="detail-info__amount">{{ product.price }}</text>
      </view>
      <text class="detail-info__name">{{ product.name }}</text>
      <text class="detail-info__desc">{{ product.description }}</text>
    </view>

    <view class="detail-section">
      <view class="detail-section__row">
        <text class="detail-section__label">数量</text>
        <view class="detail-stepper">
          <view
            :class="'detail-stepper__btn ' + (quantity <= 1 ? 'is-disabled' : '')"
            @tap="onDecrement"
            hover-class="detail-stepper__btn--hover"
            hover-stay-time="100"
            >−</view
          >
          <text class="detail-stepper__value">{{ quantity }}</text>
          <view
            :class="'detail-stepper__btn ' + (quantity >= product.stock ? 'is-disabled' : '')"
            @tap="onIncrement"
            hover-class="detail-stepper__btn--hover"
            hover-stay-time="100"
            >+</view
          >
        </view>
      </view>
      <view class="detail-section__row">
        <text class="detail-section__label">库存</text>
        <text class="detail-section__value">{{ product.stock }} 件</text>
      </view>
      <view class="detail-section__row">
        <text class="detail-section__label">分类</text>
        <text class="detail-section__value">{{ product.category }}</text>
      </view>
    </view>

    <view class="detail-recommend" v-if="recommendations.length > 0">
      <view class="detail-recommend__header">
        <text class="detail-recommend__title">看了又看</text>
      </view>
      <scroll-view
        class="detail-recommend__scroll"
        scroll-x="true"
        enhanced="true"
        :show-scrollbar="false"
      >
        <view
          v-for="(rec, index) in recommendations"
          :key="rec.id"
          class="detail-recommend__item"
          @tap="onGoToProductDetail"
          :data-id="rec.id"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <image
            class="detail-recommend__img"
            :src="rec.imageUrl"
            mode="aspectFill"
            :lazy-load="true"
          ></image>
          <text class="detail-recommend__name">{{ rec.name }}</text>
          <text class="detail-recommend__price">¥ {{ rec.price }}</text>
        </view>
      </scroll-view>
    </view>

    <view class="detail-state" v-if="isLoadingRecommendations">
      <shared-loading message="加载推荐中..." variant="inline"></shared-loading>
    </view>

    <view class="detail-footer safe-area-bottom-fixed">
      <view class="detail-footer__side">
        <view
          class="detail-footer__side-btn"
          @tap="onCustomerService"
          hover-class="detail-footer__side-btn--hover"
        >
          <text class="detail-footer__side-icon">☎</text>
          <text class="detail-footer__side-label">客服</text>
        </view>
        <view
          :class="'detail-footer__side-btn ' + (favorited ? 'is-fav' : '')"
          @tap="onToggleFavorite"
          hover-class="detail-footer__side-btn--hover"
        >
          <text class="detail-footer__side-icon">{{ favorited ? '♥' : '♡' }}</text>
          <text class="detail-footer__side-label">收藏</text>
        </view>
      </view>
      <view class="detail-footer__main">
        <view
          class="detail-footer__btn detail-footer__btn--cart"
          @tap="onAddToCart"
          hover-class="detail-footer__btn--hover"
          >{{ product.stock === 0 ? '已售罄' : isAdding ? '加入中…' : '加入购物车' }}</view
        >
        <view
          class="detail-footer__btn detail-footer__btn--buy"
          @tap="onBuyNow"
          hover-class="detail-footer__btn--hover"
          >立即购买</view
        >
      </view>
    </view>
  </view>
</template>

<script>
import { ProductAPI } from '@/features/product/api'
import { cartStore } from '@/features/cart/store'
import { recommendationModule } from '@/modules/recommendation/recommendation.js'
import { FavoriteAPI } from '@/features/favorite/api'
import { ProductViewAPI } from '@/features/productView/api'

export default {
  data() {
    return {
      product: null,
      recommendations: [],
      isLoadingRecommendations: false,
      isLoading: true,
      isError: false,
      errorMessage: '',
      favorited: false,
      isAdding: false,
      quantity: 1,
    }
  },
  computed: {
    gallery() {
      const images = Array.isArray(this.product?.imageUrls) ? this.product.imageUrls : []
      return [...new Set([this.product?.imageUrl, ...images].filter(Boolean))]
    },
  },
  onLoad: function (options) {
    if (options?.id) return this.fetchProductDetail(options.id)
    this.isLoading = false
  },
  onShareAppMessage: function () {
    const product = this.product
    if (!product) return {}
    return {
      title: product.name,
      imageUrl: product.imageUrl,
      path: '/pages-sub/product/product-detail/product-detail?id=' + product.id,
    }
  },
  methods: {
    previewImage(current) {
      uni.previewImage({ current, urls: this.gallery })
    },
    fetchProductDetail: function (id) {
      Object.assign(this, { isLoading: true, isError: false })
      return ProductAPI.getById(id)
        .then((product) => {
          Object.assign(this, { product, isLoading: false })
          this.fetchRecommendations(product)
          if (!uni.getStorageSync('accessToken')) return
          ProductViewAPI.record(id).catch(() => {})
          return FavoriteAPI.list()
            .then((items) => {
              const favorited = (items || []).some((it) => it.productId === id)
              Object.assign(this, { favorited })
            })
            .catch(() => {})
        })
        .catch((err) => {
          Object.assign(this, {
            isLoading: false,
            isError: true,
            errorMessage: (err && err.message) || '加载商品失败',
          })
          if (!err || err.statusCode !== 401) {
            uni.showToast({ title: '加载商品失败', icon: 'none' })
          }
        })
    },
    async fetchRecommendations(product) {
      this.isLoadingRecommendations = true
      try {
        const groups = await recommendationModule.getProductRecommendations(product)
        const products = new Map()
        for (const group of groups)
          for (const item of group.products) if (item.id !== product.id) products.set(item.id, item)
        this.recommendations = [...products.values()]
      } catch {
        this.recommendations = []
      } finally {
        this.isLoadingRecommendations = false
      }
    },
    onDecrement: function () {
      if (this.quantity <= 1) return
      Object.assign(this, { quantity: this.quantity - 1 })
    },
    onIncrement: function () {
      const product = this.product
      const stock = product ? product.stock : 0
      if (this.quantity >= stock) return
      Object.assign(this, { quantity: this.quantity + 1 })
    },
    onAddToCart: function () {
      if (!uni.getStorageSync('accessToken'))
        return uni.navigateTo({ url: '/pages-sub/user/login/login' })
      const product = this.product
      if (!product || product.stock === 0) return
      if (this.isAdding) return
      Object.assign(this, { isAdding: true })
      cartStore
        .addItem(product.id, this.quantity || 1)
        .then(() => {
          uni.showToast({ title: '已加入购物车', icon: 'success' })
          recommendationModule.recordPurchase(product)
        })
        .catch((err) => {
          uni.showToast({
            title: (err && err.message) || '加入购物车失败',
            icon: 'none',
          })
        })
        .then(() => Object.assign(this, { isAdding: false }))
    },
    onCustomerService: function () {
      uni.showModal({ title: '客服', content: '客服微信:seafood-cs(占位)', showCancel: false })
    },
    onToggleFavorite: function () {
      return this._toggleFavorite()
    },
    onBuyNow: function () {
      if (!uni.getStorageSync('accessToken')) {
        uni.navigateTo({ url: '/pages-sub/user/login/login' })
        return
      }
      const product = this.product
      if (!product) return
      if (product.stock === 0) {
        uni.showToast({ title: '已售罄', icon: 'none' })
        return
      }
      recommendationModule.recordPurchase(product)
      const items = [{ productId: product.id, quantity: this.quantity || 1 }]
      uni.navigateTo({
        url:
          '/pages-sub/order/order-confirm/order-confirm?source=direct_buy&items=' +
          encodeURIComponent(JSON.stringify(items)),
      })
    },
    goToHome: function () {
      uni.switchTab({ url: '/pages/index/index' })
    },
    goToCart: function () {
      uni.switchTab({ url: '/pages/cart/cart' })
    },
    onGoToProductDetail: function (e) {
      const id = e.currentTarget.dataset.id
      uni.navigateTo({
        url: '/pages-sub/product/product-detail/product-detail?id=' + id,
      })
    },
    onBack: function () {
      uni.navigateBack()
    },
    onFavoriteTap: function () {
      return this._toggleFavorite()
    },
    _toggleFavorite: function () {
      if (!uni.getStorageSync('accessToken'))
        return uni.navigateTo({ url: '/pages-sub/user/login/login' })
      const product = this.product
      if (!product || !product.id) return
      const wasFavorited = this.favorited
      const call = wasFavorited ? FavoriteAPI.remove(product.id) : FavoriteAPI.add(product.id)
      return call
        .then(() => {
          Object.assign(this, { favorited: !wasFavorited })
          uni.showToast({ title: wasFavorited ? '已取消收藏' : '已收藏', icon: 'success' })
        })
        .catch(() => {
          uni.showToast({ title: '操作失败,请重试', icon: 'none' })
        })
    },
  },
}
</script>

<style>
.detail-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 180rpx;
}

.detail-hero {
  position: relative;
}

.detail-image {
  width: 100%;
  height: 750rpx;
  background: var(--bg, #f8f0ea);
  display: block;
}

.detail-image--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted, #766660);
}

.detail-topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 24rpx 0;

  background: linear-gradient(to bottom, rgba(35, 24, 20, 0.35), rgba(35, 24, 20, 0));
}

.detail-topbar__actions {
  display: flex;
  align-items: center;
  gap: 16rpx;
}

.detail-topbar__btn {
  width: 64rpx;
  height: 64rpx;
  padding: 0;
  margin: 0;
  border: none;
  border-radius: var(--radius-pill, 9999px);
  background: rgba(35, 24, 20, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.detail-topbar__btn-reset {
  width: auto;
  height: auto;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  line-height: normal;
  font-size: 0;
}

.detail-topbar__btn-reset::after {
  border: none;
}

.detail-topbar__icon {
  font-size: 32rpx;
  line-height: 1;
  color: var(--surface, #fff);
}

.detail-info {
  margin: -32rpx 24rpx 0;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  padding: 32rpx 32rpx 40rpx;
  position: relative;
  z-index: 1;
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.detail-info__price {
  display: flex;
  align-items: baseline;
  gap: 6rpx;
}

.detail-info__currency {
  font-family: var(--font-display, serif);
  font-size: 28rpx;
  color: var(--accent, #db633c);
  font-weight: 500;
}

.detail-info__amount {
  font-family: var(--font-display, serif);
  font-size: 56rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
  line-height: 1;
}

.detail-info__name {
  font-family: var(--font-display, serif);
  font-size: 38rpx;
  font-weight: 600;
  color: var(--fg, #231814);
  line-height: 1.35;
}

.detail-info__desc {
  font-size: 28rpx;
  color: var(--muted, #5a5451);
  line-height: 1.5;
}

.detail-section {
  margin: 24rpx 24rpx 0;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  padding: 8rpx 32rpx;
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.detail-section__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 0;
  border-bottom: 1rpx solid var(--border, #eae3e1);
}

.detail-section__row:last-child {
  border-bottom: none;
}

.detail-section__label {
  font-size: 28rpx;
  color: var(--muted, #5a5451);
}

.detail-section__value {
  font-size: 28rpx;
  color: var(--fg, #231814);
  font-weight: 500;
}

.detail-stepper {
  display: flex;
  align-items: center;
  gap: 16rpx;
}

.detail-stepper__btn {
  width: 56rpx;
  height: 56rpx;
  border-radius: 50%;
  background: var(--bg, #fffbf8);
  color: var(--fg, #231814);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
  line-height: 1;
  font-weight: 300;
  box-shadow: inset 0 0 0 1rpx var(--border, #eae3e1);
}

.detail-stepper__btn--hover {
  background: var(--accent-soft, #ffe7d9);
  color: var(--accent-strong, #b83300);
}

.detail-stepper__btn.is-disabled {
  opacity: 0.3;
}

.detail-stepper__value {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 500;
  min-width: 60rpx;
  text-align: center;
  color: var(--fg, #231814);
}

.detail-recommend {
  margin: 24rpx 24rpx 0;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  padding: 24rpx 0;
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.detail-recommend__header {
  padding: 0 24rpx 16rpx;
}

.detail-recommend__title {
  font-family: var(--font-display, serif);
  font-size: 30rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.detail-recommend__scroll {
  white-space: nowrap;
  padding: 0 16rpx;
}

.detail-recommend__item {
  display: inline-block;
  width: 220rpx;
  margin: 0 8rpx;
  vertical-align: top;
}

.detail-recommend__img {
  width: 220rpx;
  height: 220rpx;
  border-radius: var(--radius-lg, 10px);
  background: var(--bg, #fffbf8);
  object-fit: cover;
  display: block;
}

.detail-recommend__name {
  display: block;
  margin-top: 8rpx;
  font-size: 24rpx;
  color: var(--fg, #231814);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-recommend__price {
  display: block;
  margin-top: 4rpx;
  font-family: var(--font-display, serif);
  font-size: 26rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.detail-state {
  padding: 24rpx 0;
  text-align: center;
}

.detail-footer {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 100;
  display: flex;
  align-items: stretch;
  gap: 16rpx;
  background: var(--surface, #fff);
  padding: 16rpx 24rpx;
  box-shadow: 0 -2rpx 12rpx var(--shadow-md, rgba(35, 24, 20, 0.07));
}

.detail-footer__side {
  display: flex;
  align-items: center;
  gap: 8rpx;
  flex-shrink: 0;
}

.detail-footer__side-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2rpx;
  width: 96rpx;
  height: 80rpx;
  border-radius: var(--radius-md, 6px);
  transition: background 0.18s ease;
}

.detail-footer__side-btn--hover {
  background: var(--bg, #fffbf8);
}

.detail-footer__side-icon {
  font-size: 32rpx;
  line-height: 1;
  color: var(--muted, #6b615d);
}

.detail-footer__side-btn.is-fav .detail-footer__side-icon {
  color: var(--accent, #db633c);
}

.detail-footer__side-label {
  font-size: 20rpx;
  line-height: 1;
  color: var(--muted, #6b615d);
  margin-top: 4rpx;
}

.detail-footer__main {
  flex: 1;
  display: flex;
  gap: 12rpx;
}

.detail-footer__btn {
  flex: 1;
  height: 80rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
  font-weight: 600;
  border-radius: var(--radius-pill, 9999px);
  transition:
    transform 0.18s ease,
    background 0.18s ease,
    color 0.18s ease;
  line-height: 1;
}

.detail-footer__btn--cart {
  background: var(--accent-soft, #ffe7d9);
  color: var(--accent-strong, #b83300);
  box-shadow: 0 2rpx 8rpx rgba(219, 99, 60, 0.18);
}

.detail-footer__btn--buy {
  background: var(--accent-strong, #b83300);
  color: var(--surface, #fff);
  box-shadow: 0 4rpx 12rpx rgba(184, 51, 0, 0.32);
}

.detail-footer__btn--hover {
  transform: scale(0.97);
}
</style>
