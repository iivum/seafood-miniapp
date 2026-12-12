<template>
  <view class="profile-container">
    <view class="user-card" @tap="onLogin">
      <image
        class="user-avatar"
        :src="userInfo?.avatarUrl || '/static/images/default-avatar.png'"
      ></image>
      <view class="user-info">
        <text class="user-nickname">{{
          signedIn ? userInfo?.nickname || '微信用户' : '点击登录'
        }}</text>
        <view class="user-role" v-if="userInfo && userInfo.role === 'MERCHANT'">
          <text class="role-badge">商家</text>
        </view>
      </view>
    </view>

    <view class="stats-row">
      <view
        class="stats-row__item"
        @tap="onGoFavorites"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text class="stats-row__num">{{ favoriteCount }}</text>
        <text class="stats-row__label">收藏</text>
      </view>
      <view
        class="stats-row__item"
        @tap="onGoFootprints"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text class="stats-row__num">{{ viewCount }}</text>
        <text class="stats-row__label">足迹</text>
      </view>
    </view>

    <view class="status-card">
      <view class="status-card__title" @tap="goToOrderList">
        <text>我的订单</text>
        <text class="status-card__more">查看全部 ›</text>
      </view>
      <view class="status-card__grid">
        <navigator
          class="status-item"
          url="/pages-sub/order/order-list/order-list?status=PENDING"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <view class="status-item__icon status-item__icon--pending">
            <text
              class="van-icon van-icon-balance-o status-item__icon-glyph status-item__icon-glyph--pending"
            ></text>
          </view>
          <text class="status-item__label">待付款</text>
        </navigator>
        <navigator
          class="status-item"
          url="/pages-sub/order/order-list/order-list?status=PAID"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <view class="status-item__icon status-item__icon--paid">
            <text
              class="van-icon van-icon-gift-o status-item__icon-glyph status-item__icon-glyph--paid"
            ></text>
          </view>
          <text class="status-item__label">待发货</text>
        </navigator>
        <navigator
          class="status-item"
          url="/pages-sub/order/order-list/order-list?status=SHIPPED"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <view class="status-item__icon status-item__icon--shipped">
            <text
              class="van-icon van-icon-logistics status-item__icon-glyph status-item__icon-glyph--shipped"
            ></text>
          </view>
          <text class="status-item__label">待收货</text>
        </navigator>
        <navigator
          class="status-item"
          url="/pages-sub/order/order-list/order-list?status=COMPLETED"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <view class="status-item__icon status-item__icon--completed">
            <text
              class="van-icon van-icon-completed status-item__icon-glyph status-item__icon-glyph--completed"
            ></text>
          </view>
          <text class="status-item__label">已完成</text>
        </navigator>
      </view>
    </view>

    <view class="tools-card">
      <navigator
        class="tool-item"
        url="/pages-sub/user/address/address-list"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text class="van-icon van-icon-location-o tool-item__icon"></text>
        <text class="tool-item__label">收货地址</text>
        <text class="tool-item__arrow">›</text>
      </navigator>
      <view
        class="tool-item"
        @tap="onContactService"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text class="van-icon van-icon-chat-o tool-item__icon"></text>
        <text class="tool-item__label">联系客服</text>
        <text class="tool-item__arrow">›</text>
      </view>
      <view class="tool-item" @tap="onAboutUs" hover-class="is-clicked" hover-stay-time="100">
        <text class="van-icon van-icon-info-o tool-item__icon"></text>
        <text class="tool-item__label">关于我们</text>
        <text class="tool-item__arrow">›</text>
      </view>
    </view>
    <button v-if="signedIn" @tap="onLogout">退出登录</button>
  </view>
</template>

<script>
import { authStore } from '@/features/auth/store'
import { UserAPI } from '@/features/user/api'

export default {
  data() {
    return {
      userInfo: null,
      signedIn: false,
      favoriteCount: 0,
      viewCount: 0,
    }
  },
  onShow: function () {
    this.refreshUserInfo()
  },
  methods: {
    refreshUserInfo: function () {
      const state = authStore.getState()
      Object.assign(this, {
        signedIn: state.isAuthenticated,
        userInfo: state.user,
        favoriteCount: 0,
        viewCount: 0,
      })
      if (!state.isAuthenticated) return
      UserAPI.me()
        .then((u) => {
          if (!authStore.getState().isAuthenticated) return
          Object.assign(this, {
            userInfo: u,
            favoriteCount: (u && u.favoriteCount) || 0,
            viewCount: (u && u.viewCount) || 0,
          })
        })
        .catch(() => {})
    },
    goToOrderList: function () {
      if (!authStore.getState().isAuthenticated) {
        this.onLogin()
        return
      }
      uni.navigateTo({ url: '/pages-sub/order/order-list/order-list' })
    },
    onGoFavorites: function () {
      if (!authStore.getState().isAuthenticated) {
        this.onLogin()
        return
      }
      uni.navigateTo({ url: '/pages-sub/user/favorites/favorites-list' })
    },
    onGoFootprints: function () {
      if (!authStore.getState().isAuthenticated) {
        this.onLogin()
        return
      }
      uni.navigateTo({ url: '/pages-sub/user/footprints/footprints-list' })
    },
    onLogin: function () {
      if (authStore.getState().isAuthenticated) {
        uni.showToast({ title: '您已登录', icon: 'none' })
        return
      }
      uni.navigateTo({ url: '/pages-sub/user/login/login' })
    },
    onContactService: function () {
      uni.showToast({ title: '联系客服开发中', icon: 'none' })
    },
    onAboutUs: function () {
      uni.showToast({ title: '关于我们开发中', icon: 'none' })
    },
    onLogout: function () {
      if (!authStore.getState().isAuthenticated) {
        uni.showToast({ title: '您尚未登录', icon: 'none' })
        return
      }
      uni.showModal({
        title: '确认登出',
        content: '确定要退出登录吗？',
        success: (res) => {
          if (res.confirm) {
            authStore
              .logout()
              .then(() => {
                this.refreshUserInfo()
                uni.showToast({ title: '已退出登录', icon: 'success' })
              })
              .catch(() => {
                uni.showToast({ title: '登出失败', icon: 'none' })
              })
          }
        },
      })
    },
  },
}
</script>

<style>
.profile-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 160rpx;
}

.user-card {
  display: flex;
  align-items: center;
  margin: 24rpx 24rpx 0;
  padding: 44rpx 36rpx;
  background: linear-gradient(
    135deg,
    var(--accent-deep, #64230d) 0%,
    var(--accent-strong, #b83300) 100%
  );
  border-radius: var(--radius-2xl, 16px);
  box-shadow: 0 4rpx 16rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.user-avatar {
  width: 112rpx;
  height: 112rpx;
  border-radius: 50%;
  border: 4rpx solid var(--surface, #fff);
  background: var(--bg, #fffbf8);
  margin-right: 32rpx;
  flex-shrink: 0;
}

.user-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  min-width: 0;
}

.user-nickname {
  font-family: var(--font-display, serif);
  font-size: 44rpx;
  font-weight: 700;
  color: var(--surface, #fff);
  line-height: 1.25;
}

.user-role {
  display: flex;
}

.role-badge {
  display: inline-block;
  padding: 6rpx 20rpx;
  font-size: 22rpx;
  font-weight: 500;
  color: var(--accent-strong, #b83300);
  background: var(--surface, #fff);
  border-radius: var(--radius-pill, 9999px);
}

.status-card {
  margin: 24rpx 24rpx 0;
  padding: 28rpx 28rpx 32rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.status-card__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24rpx;
  font-family: var(--font-display, serif);
  font-size: 30rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.status-card__more {
  font-family: var(--font-body, sans-serif);
  font-size: 24rpx;
  font-weight: 400;
  color: var(--muted, #5a5451);
}

.status-card__grid {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.status-item {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
  padding: 12rpx 0;
}

.status-item__icon {
  width: 96rpx;
  height: 96rpx;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.status-item__icon--pending {
  background: var(--warning-soft, #fff0d4);
}
.status-item__icon--paid {
  background: var(--info-soft, #d8f8ff);
}
.status-item__icon--shipped {
  background: var(--accent-soft, #ffe7d9);
}
.status-item__icon--completed {
  background: var(--success-soft, #e2f9e2);
}

.status-item__icon-glyph {
  font-size: 44rpx;
  line-height: 1;
}

.status-item__icon-glyph--pending {
  color: var(--warning, #df911a);
}
.status-item__icon-glyph--paid {
  color: var(--info, #1988a3);
}
.status-item__icon-glyph--shipped {
  color: var(--accent, #db633c);
}
.status-item__icon-glyph--completed {
  color: var(--success, #318f5a);
}

.status-item__label {
  font-size: 24rpx;
  color: var(--fg, #231814);
  line-height: 1.2;
}

.status-item__badge {
  position: absolute;
  top: 0rpx;
  right: 32rpx;
  min-width: 32rpx;
  height: 32rpx;
  padding: 0 8rpx;
  border-radius: var(--radius-pill, 9999px);
  background: var(--error, #df202e);
  color: var(--surface, #fff);
  font-size: 20rpx;
  font-weight: 600;
  line-height: 32rpx;
  text-align: center;
  box-shadow: 0 2rpx 4rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.tools-card {
  margin: 24rpx 24rpx 0;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
  overflow: hidden;
}

.tool-item {
  display: flex;
  align-items: center;
  gap: 24rpx;
  padding: 28rpx 32rpx;
  border-bottom: 1rpx solid var(--border, #eae3e1);
}

.tool-item:last-child {
  border-bottom: none;
}

.tool-item__icon {
  font-size: 36rpx;
  color: var(--accent, #db633c);
  line-height: 1;
}

.tool-item__label {
  flex: 1;
  font-size: 28rpx;
  color: var(--fg, #231814);
  line-height: 1.3;
}

.tool-item__arrow {
  font-size: 36rpx;
  color: var(--muted, #857f7d);
  line-height: 1;
}

.stats-row {
  display: flex;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  margin: 0 24rpx 20rpx;
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.stats-row__item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24rpx 0;
}

.stats-row__num {
  font-family: var(--font-display, serif);
  font-size: 36rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.stats-row__label {
  font-size: 24rpx;
  color: var(--muted, #8a7a70);
  margin-top: 4rpx;
}
</style>
