<template>
  <view class="footprints-container">
    <view class="footprints-topbar safe-area-top">
      <view
        class="footprints-topbar__back"
        @tap="onBack"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text class="footprints-topbar__back-icon">‹</text>
      </view>
      <text class="footprints-topbar__title">浏览足迹</text>
      <view class="footprints-topbar__placeholder"></view>
    </view>

    <view class="footprints-list" v-if="items.length > 0">
      <view
        class="footprints-item"
        v-for="(item, index) in items"
        :key="item.productId"
        @tap="onItemTap"
        :data-id="item.productId"
        :data-available="item.available"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <image class="footprints-item__img" :src="item.imageUrl" mode="aspectFill"></image>
        <view class="footprints-item__body">
          <text class="footprints-item__name">{{ item.productName }}</text>
          <text class="footprints-item__price" v-if="item.available">¥ {{ item.price }}</text>
          <text class="footprints-item__unavailable" v-else>已下架</text>
        </view>
      </view>
    </view>

    <view class="empty-state" v-if="items.length === 0 && !isLoading">
      <text class="empty-state__icon">👣</text>
      <text class="empty-state__title">还没有浏览记录哦</text>
      <text class="empty-state__sub">去逛逛感兴趣的商品吧</text>
    </view>
  </view>
</template>

<script>
import { ProductViewAPI } from '@/features/productView/api'

export default {
  data() {
    return {
      items: [],
      isLoading: false,
      isEmpty: false,
    }
  },
  onLoad: function () {
    return this.loadFootprints()
  },
  onPullDownRefresh: function () {
    return this.loadFootprints().finally(() => uni.stopPullDownRefresh())
  },
  methods: {
    loadFootprints: function () {
      Object.assign(this, { isLoading: true })
      return ProductViewAPI.list()
        .then((items) => {
          Object.assign(this, { items: items || [], isEmpty: !items || items.length === 0 })
        })
        .catch(() => {
          uni.showToast({ title: '加载足迹失败', icon: 'none' })
        })
        .finally(() => {
          Object.assign(this, { isLoading: false })
        })
    },
    onItemTap: function (e) {
      const { id, available } = e.currentTarget.dataset
      if (!available) {
        uni.showToast({ title: '该商品已下架', icon: 'none' })
        return
      }
      uni.navigateTo({ url: `/pages-sub/product/product-detail/product-detail?id=${id}` })
    },
    onBack: function () {
      uni.navigateBack()
    },
  },
}
</script>

<style>
.footprints-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
}

.footprints-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 24rpx;
  background: var(--surface, #fff);
}

.footprints-topbar__back {
  width: 64rpx;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.footprints-topbar__back-icon {
  font-size: 44rpx;
  color: var(--fg, #231814);
}

.footprints-topbar__title {
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.footprints-topbar__placeholder {
  width: 64rpx;
}

.footprints-list {
  padding: 16rpx 24rpx;
}

.footprints-item {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 16rpx;
  margin-bottom: 12rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-lg, 12px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.footprints-item__img {
  width: 120rpx;
  height: 120rpx;
  border-radius: var(--radius-md, 8px);
  background: var(--bg, #fffbf8);
  flex-shrink: 0;
}

.footprints-item__body {
  flex: 1;
  min-width: 0;
}

.footprints-item__name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.footprints-item__price {
  font-family: var(--font-display, serif);
  font-size: 30rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
  margin-top: 8rpx;
  display: block;
}

.footprints-item__unavailable {
  font-size: 24rpx;
  color: var(--muted, #8a7a70);
  margin-top: 8rpx;
  display: block;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 120rpx 0;
}

.empty-state__icon {
  font-size: 80rpx;
}

.empty-state__title {
  font-size: 30rpx;
  color: var(--fg, #231814);
  margin-top: 24rpx;
}

.empty-state__sub {
  font-size: 26rpx;
  color: var(--muted, #8a7a70);
  margin-top: 8rpx;
}
</style>
