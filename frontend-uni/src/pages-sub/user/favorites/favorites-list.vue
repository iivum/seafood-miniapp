<template>
  <view class="favorites-container">
    <view class="favorites-topbar safe-area-top">
      <view
        class="favorites-topbar__back"
        @tap="onBack"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text
          class="van-icon van-icon-arrow-left favorites-topbar__back-icon"
          style="font-size: 20px"
        ></text>
      </view>
      <text class="favorites-topbar__title">我的收藏</text>
      <view class="favorites-topbar__placeholder"></view>
    </view>

    <view class="favorites-grid" v-if="items.length > 0">
      <view class="favorites-grid__cell" v-for="(item, index) in items" :key="item.productId">
        <view
          class="favorites-grid__nav"
          @tap="onItemTap"
          :data-id="item.productId"
          :data-available="item.available"
        >
          <image class="favorites-grid__img" :src="item.imageUrl" mode="aspectFill"></image>
          <view class="favorites-grid__body">
            <text class="favorites-grid__name">{{ item.productName }}</text>
            <text class="favorites-grid__price" v-if="item.available">¥ {{ item.price }}</text>
            <text class="favorites-grid__unavailable" v-else>已下架</text>
          </view>
        </view>
        <view
          class="favorites-grid__remove"
          @tap="onRemoveFavorite"
          :data-id="item.productId"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <text class="van-icon van-icon-like" style="font-size: 18px"></text>
        </view>
      </view>
    </view>

    <view class="empty-state" v-if="items.length === 0 && !isLoading">
      <text class="van-icon van-icon-like-o empty-state__icon" style="font-size: 48px"></text>
      <text class="empty-state__title">还没有收藏商品哦</text>
      <text class="empty-state__sub">看到喜欢的商品点个心形收藏吧</text>
    </view>
  </view>
</template>

<script>
import { FavoriteAPI } from '@/features/favorite/api'

export default {
  data() {
    return {
      items: [],
      isLoading: false,
      isEmpty: false,
    }
  },
  onLoad: function () {
    return this.loadFavorites()
  },
  onPullDownRefresh: function () {
    return this.loadFavorites().finally(() => uni.stopPullDownRefresh())
  },
  methods: {
    loadFavorites: function () {
      Object.assign(this, { isLoading: true })
      return FavoriteAPI.list()
        .then((items) => {
          Object.assign(this, { items: items || [], isEmpty: !items || items.length === 0 })
        })
        .catch(() => {
          uni.showToast({ title: '加载收藏失败', icon: 'none' })
        })
        .finally(() => {
          Object.assign(this, { isLoading: false })
        })
    },
    onRemoveFavorite: function (e) {
      const productId = e.currentTarget.dataset.id
      FavoriteAPI.remove(productId)
        .then(() => this.loadFavorites())
        .catch(() => {
          uni.showToast({ title: '取消收藏失败', icon: 'none' })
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
.favorites-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
}

.favorites-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 24rpx;
  background: var(--surface, #fff);
}

.favorites-topbar__back {
  width: 64rpx;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.favorites-topbar__back-icon {
  font-size: 44rpx;
  color: var(--fg, #231814);
}

.favorites-topbar__title {
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.favorites-topbar__placeholder {
  width: 64rpx;
}

.favorites-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 16rpx;
}

.favorites-grid__cell {
  position: relative;
  width: calc(50% - 8rpx);
  margin-bottom: 16rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  overflow: hidden;
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.favorites-grid__nav {
  display: flex;
  flex-direction: column;
}

.favorites-grid__img {
  width: 100%;
  height: 320rpx;
  background: var(--bg, #fffbf8);
}

.favorites-grid__body {
  padding: 16rpx 20rpx 20rpx;
}

.favorites-grid__name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.favorites-grid__price {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
  margin-top: 8rpx;
  display: block;
}

.favorites-grid__unavailable {
  font-size: 24rpx;
  color: var(--muted, #8a7a70);
  margin-top: 8rpx;
  display: block;
}

.favorites-grid__remove {
  position: absolute;
  top: 12rpx;
  right: 12rpx;
  width: 56rpx;
  height: 56rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--accent, #db633c);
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
