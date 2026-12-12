<template>
  <view class="order-detail">
    <view class="order-detail__topbar safe-area-top">
      <view class="order-detail__back" @tap="onBack">‹</view>
      <view class="order-detail__title">订单详情</view>
      <view class="order-detail__placeholder"></view>
    </view>

    <view v-if="isLoading" class="order-detail__loading">
      <shared-loading />
    </view>

    <view v-else-if="isError" class="order-detail__error">
      <view class="order-detail__error-msg">{{ errorMessage }}</view>
      <button class="order-detail__retry-btn" @tap="onRetry">
        {{ needsLogin ? '去登录' : orderId ? '重试' : '返回' }}
      </button>
    </view>

    <block v-else-if="order">
      <view :class="'order-detail__banner order-detail__banner--' + statusBanner.statusColor">
        <view class="order-detail__banner-eyebrow">{{
          statusBanner.trackingText || '订单状态'
        }}</view>
        <view class="order-detail__banner-title">{{ statusBanner.statusText }}</view>
        <view v-if="statusBanner.estimatedText" class="order-detail__banner-sub">{{
          statusBanner.estimatedText
        }}</view>
      </view>

      <order-tracking-timeline :order="order"></order-tracking-timeline>

      <view v-if="order.latestRefund" class="order-detail__card">
        <view class="order-detail__card-title">{{ refundLabel }}</view>
        <view class="order-detail__info-row">
          <text class="order-detail__info-label">申请金额</text>
          <text class="order-detail__info-value">¥{{ formatYuan(order.latestRefund.amount) }}</text>
        </view>
        <view v-if="order.latestRefund.reason" class="order-detail__info-row">
          <text class="order-detail__info-label">申请原因</text>
          <text class="order-detail__info-value order-detail__note">{{
            order.latestRefund.reason
          }}</text>
        </view>
        <view v-if="order.latestRefund.rejectReason" class="order-detail__info-row">
          <text class="order-detail__info-label">拒绝原因</text>
          <text class="order-detail__info-value order-detail__note">{{
            order.latestRefund.rejectReason
          }}</text>
        </view>
      </view>

      <view v-if="order.shippingAddress" class="order-detail__card">
        <view class="order-detail__card-title">收货信息</view>
        <view class="order-detail__address-row">
          <text class="order-detail__address-name">{{ order.shippingAddress.name }}</text>
          <text>{{ order.shippingAddress.phone }}</text>
        </view>
        <view class="order-detail__address-note">{{ addressText }}</view>
      </view>

      <view class="order-detail__card order-detail__card--items">
        <view class="order-detail__card-title">商品 · {{ itemCount }} 件</view>
        <view v-for="(item, index) in order.items" :key="item.productId" class="order-detail__item">
          <view class="order-detail__item-info">
            <view class="order-detail__item-name">{{ item.productName }}</view>
            <view class="order-detail__item-spec">× {{ item.quantity }}</view>
          </view>
          <view class="order-detail__item-price">
            <text class="order-detail__item-price-value">¥{{ formatYuan(item.unitPrice) }}</text>
          </view>
        </view>
      </view>

      <view class="order-detail__card order-detail__card--price">
        <block v-if="order.subtotal > 0">
          <view class="order-detail__price-row">
            <text class="order-detail__price-label">商品总额</text
            ><text>¥{{ formatYuan(order.subtotal) }}</text>
          </view>
          <view class="order-detail__price-row">
            <text class="order-detail__price-label">运费</text
            ><text>¥{{ formatYuan(order.shippingFee || 0) }}</text>
          </view>
          <view v-if="order.discount > 0" class="order-detail__price-row">
            <text class="order-detail__price-label">优惠</text
            ><text>-¥{{ formatYuan(order.discount) }}</text>
          </view>
        </block>
        <view class="order-detail__price-row">
          <text class="order-detail__price-label">订单金额</text>
          <text class="order-detail__price-value">¥{{ formatYuan(order.totalAmount) }}</text>
        </view>
      </view>

      <view class="order-detail__card order-detail__card--info">
        <view class="order-detail__info-row">
          <text class="order-detail__info-label">订单号</text>
          <text class="order-detail__info-value">{{ order.id }}</text>
        </view>
        <view class="order-detail__info-row">
          <text class="order-detail__info-label">下单时间</text>
          <text class="order-detail__info-value">{{ createdText }}</text>
        </view>
        <view v-if="shippingLabel" class="order-detail__info-row">
          <text class="order-detail__info-label">配送方式</text>
          <text class="order-detail__info-value">{{ shippingLabel }}</text>
        </view>
        <view v-if="order.remark" class="order-detail__info-row">
          <text class="order-detail__info-label">订单备注</text>
          <text class="order-detail__info-value order-detail__note">{{ order.remark }}</text>
        </view>
      </view>

      <view class="order-detail__bottom-bar">
        <order-action-row
          :status="order.status"
          :reminded="!!order.shipReminderAt"
          @action="onActionTap"
        />
      </view>
    </block>

    <view v-else class="order-detail__empty">
      <shared-empty description="订单不存在" />
    </view>
  </view>
</template>

<script>
import * as derive from '@/utils/order-detail-derive.js'
import { OrderAPI } from '@/features/order/api'
import { shippingOptions } from '@/features/order/checkout'
import { formatYuan } from '@/utils/money'
import { dispatchOrderAction } from '@/utils/order-actions'

export default {
  data() {
    return {
      acting: false,
      needsLogin: false,
      orderId: null,
      order: null,
      statusBanner: null,
      isLoading: true,
      isError: false,
      errorMessage: '',
    }
  },
  onLoad(options) {
    const id = options && options.id
    if (!id) {
      this.handleError({ message: '订单 ID 缺失', statusCode: 400 })
      return
    }
    this.orderId = id
    this.loadOrder(id)
  },
  onShow() {
    if (this.needsLogin && uni.getStorageSync('accessToken')) this.onRetry()
  },
  async onPullDownRefresh() {
    try {
      await this.onRetry()
    } finally {
      uni.stopPullDownRefresh()
    }
  },
  computed: {
    refundLabel() {
      const labels = { REQUESTED: '退款审核中', APPROVED: '退款已通过', REJECTED: '退款申请已拒绝' }
      return labels[this.order?.latestRefund?.status] || '最近一次退款申请'
    },
    itemCount() {
      return this.order?.items.reduce((n, item) => n + item.quantity, 0) ?? 0
    },
    shippingLabel() {
      return shippingOptions.find((o) => o.code === this.order?.shippingMethod)?.name
    },
    addressText() {
      const a = this.order?.shippingAddress
      return a ? [a.province, a.city, a.district, a.detail].filter(Boolean).join(' ') : ''
    },
    createdText() {
      return derive.fmtDate(this.order?.createdAt)
    },
  },
  methods: {
    formatYuan,
    async loadOrder(id) {
      this.needsLogin = false
      Object.assign(this, { isLoading: true, isError: false })
      try {
        const order = await OrderAPI.getById(id)
        Object.assign(this, {
          order,
          statusBanner: derive.deriveBanner(order),
          isLoading: false,
        })
      } catch (err) {
        this.handleError(err)
      }
    },
    handleError(err) {
      this.isLoading = false
      this.isError = true
      this.needsLogin = err?.statusCode === 401
      this.errorMessage =
        err?.statusCode === 404
          ? '订单不存在或无权查看'
          : this.needsLogin
            ? '登录后可查看订单详情'
            : err?.message || '加载失败，请重试'
    },
    onRetry() {
      if (!this.orderId) return this.onBack()
      if (this.needsLogin && !uni.getStorageSync('accessToken'))
        return uni.navigateTo({ url: '/pages-sub/user/login/login' })
      return this.loadOrder(this.orderId)
    },
    onBack() {
      uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/cart/cart' }) })
    },
    async onActionTap(action) {
      if (!this.order || this.acting) return
      if (action === 'viewTracking') return this.viewLogistics()
      this.acting = true
      try {
        await dispatchOrderAction(action, this.order, () => this.loadOrder(this.orderId))
      } finally {
        this.acting = false
      }
    },
    viewLogistics() {
      const order = this.order
      if (!order) return
      if (order.status !== 'SHIPPED' && order.status !== 'COMPLETED') {
        uni.showToast({ title: '订单尚未发货', icon: 'none' })
        return
      }
      if (!order.tracking || !order.tracking.trackingNumber) {
        uni.showToast({ title: '物流单号暂未生成', icon: 'none' })
        return
      }
      uni.setClipboardData({
        data: order.tracking.trackingNumber,
        success: () =>
          uni.showToast({
            title: '物流单号已复制',
            icon: 'none',
          }),
      })
    },
  },
}
</script>

<style>
.order-detail {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 200rpx;
}

.order-detail__topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(24rpx + var(--safe-area-top, 0px)) 32rpx 24rpx;
  background: var(--surface, #ffffff);
  border-bottom: 1rpx solid var(--border, #e6e0dd);
}
.order-detail__back {
  font-size: 48rpx;
  line-height: 1;
  padding: 8rpx 16rpx;
}
.order-detail__title {
  font-size: 32rpx;
  font-weight: 600;
}
.order-detail__placeholder {
  width: 64rpx;
}

.order-detail__loading,
.order-detail__error,
.order-detail__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 400rpx;
  padding: 48rpx;
}
.order-detail__error-msg {
  color: var(--error, #b9003d);
  font-size: 28rpx;
  margin-bottom: 24rpx;
}
.order-detail__retry-btn {
  background: var(--accent, #db633c);
  color: var(--shell, #ffffff);
  border: 0;
  border-radius: 12rpx;
  padding: 16rpx 48rpx;
  font-size: 28rpx;
}

.order-detail__banner {
  margin: 24rpx 32rpx 0;
  padding: 32rpx;
  border-radius: 20rpx;
}
.order-detail__banner--success {
  background: var(--success-soft, #d5f9e0);
}
.order-detail__banner--info {
  background: var(--info-soft, #d2f5ff);
}
.order-detail__banner--warning {
  background: var(--warning-soft, #ffe9cb);
}
.order-detail__banner--error {
  background: var(--error-soft, #ffe2e4);
}
.order-detail__banner--neutral {
  background: var(--bg, #f5efe8);
}
.order-detail__banner-eyebrow {
  font-size: 22rpx;
  color: var(--muted, #6b615d);
  margin-bottom: 8rpx;
}
.order-detail__banner-title {
  font-size: 40rpx;
  font-weight: 600;
  margin-bottom: 8rpx;
}
.order-detail__banner-sub {
  font-size: 26rpx;
  color: var(--muted, #6b615d);
}

.order-detail__card {
  margin: 24rpx 32rpx 0;
  background: var(--surface, #ffffff);
  border: 1rpx solid var(--border, #e6e0dd);
  border-radius: 20rpx;
  padding: 32rpx;
}
.order-detail__card-title {
  font-size: 24rpx;
  font-weight: 600;
  color: var(--muted, #6b615d);
  margin-bottom: 16rpx;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.order-detail__address-row {
  display: flex;
  gap: 16rpx;
  margin-bottom: 12rpx;
}
.order-detail__address-name {
  font-size: 30rpx;
  font-weight: 600;
}
.order-detail__address-note {
  font-size: 28rpx;
  line-height: 1.5;
}

.order-detail__item {
  display: flex;
  gap: 24rpx;
  padding: 16rpx 0;
  border-bottom: 1rpx solid var(--border, #e6e0dd);
}
.order-detail__item:last-child {
  border-bottom: 0;
}
.order-detail__note,
.order-detail__address-note,
.order-detail__address-name {
  word-break: break-all;
  white-space: pre-wrap;
}
.order-detail__note {
  max-width: 70%;
}
.order-detail__item-info {
  flex: 1;
}
.order-detail__item-name {
  font-size: 28rpx;
  font-weight: 500;
}
.order-detail__item-spec {
  font-size: 24rpx;
  color: var(--muted, #6b615d);
  margin-top: 4rpx;
}
.order-detail__item-price {
  text-align: right;
}
.order-detail__item-price-value {
  font-size: 28rpx;
  font-weight: 600;
}

.order-detail__price-row {
  display: flex;
  justify-content: space-between;
  padding: 8rpx 0;
}
.order-detail__price-label {
  font-size: 28rpx;
  color: var(--muted, #6b615d);
}
.order-detail__price-value {
  font-size: 28rpx;
}

.order-detail__info-row {
  display: flex;
  justify-content: space-between;
  padding: 8rpx 0;
}
.order-detail__info-label {
  font-size: 26rpx;
  color: var(--muted, #6b615d);
}
.order-detail__info-value {
  font-size: 26rpx;
  font-family: var(--font-mono, monospace);
}

.order-detail__bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  gap: 16rpx;
  padding: 24rpx 32rpx 48rpx;
  background: var(--surface, #ffffff);
  border-top: 1rpx solid var(--border, #e6e0dd);
}
</style>
