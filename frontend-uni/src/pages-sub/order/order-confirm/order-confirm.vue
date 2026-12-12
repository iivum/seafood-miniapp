<template>
  <view class="order-confirm-container">
    <view class="confirm-topbar safe-area-top">
      <view
        class="confirm-topbar__back"
        @tap="onBack"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text
          class="van-icon van-icon-arrow-left confirm-topbar__back-icon"
          style="font-size: 20px"
        ></text>
      </view>
      <text class="confirm-topbar__title">订单确认</text>
      <view class="confirm-topbar__placeholder"></view>
    </view>

    <view class="address-card" @tap="selectAddress" hover-class="is-clicked" hover-stay-time="100">
      <block v-if="selectedAddress">
        <view class="address-card__body">
          <view class="address-card__head">
            <text class="address-card__name">{{ selectedAddress.name }}</text>
            <text class="address-card__phone">{{ selectedAddress.phone }}</text>
          </view>
          <text class="address-card__detail">
            {{ selectedAddress.province }}{{ selectedAddress.city }}{{ selectedAddress.district
            }}{{ selectedAddress.detail }}
          </text>
        </view>
        <text class="address-card__arrow">›</text>
      </block>
      <block v-else>
        <view class="address-card__empty">
          <view class="address-card__placeholder">
            <text class="van-icon van-icon-location-o" style="font-size: 14px"></text>
            <text>请选择收货地址</text>
          </view>
        </view>
        <text class="address-card__arrow">›</text>
      </block>
    </view>

    <view class="checkout-notice">{{
      mockPaymentEnabled
        ? '仅支持模拟支付，不会实际扣款。'
        : '支付暂未开放，提交后将生成待付款订单。'
    }}</view>
    <shared-loading v-if="loadingItems" />
    <shared-empty
      v-else-if="errorMessage"
      :message="errorMessage"
      :retryable="true"
      retry-text="返回"
      @retry="onBack"
    />
    <view v-else class="items-card">
      <view class="card-title">订单商品</view>
      <view class="items-list">
        <view class="item" v-for="(item, index) in cartItems" :key="item.id">
          <image
            v-if="item.imageUrl"
            class="item__img"
            :src="item.imageUrl"
            mode="aspectFill"
            lazy-load="true"
          ></image>
          <view class="item__body">
            <text class="item__name">{{ item.name }}</text>
            <view class="item__foot">
              <text class="item__price">¥ {{ formatYuan(item.price) }}</text>
              <text class="item__qty">x {{ item.quantity }}</text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <view v-if="cartItems.length" class="delivery-card">
      <view class="card-title">配送方式</view>
      <view class="delivery-options">
        <view
          v-for="option in shippingOptions"
          :key="option.code"
          :class="['delivery-option', { 'is-selected': shippingMethod === option.code }]"
          @tap="onSelectShipping(option.code)"
        >
          <text class="delivery-option__name">{{ option.name }}</text>
          <text class="delivery-option__fee">¥ {{ formatYuan(option.fee) }}</text>
          <text
            v-if="shippingMethod === option.code"
            class="van-icon van-icon-success delivery-option__check"
          ></text>
        </view>
      </view>
    </view>
    <view v-if="cartItems.length" class="summary-card">
      <view class="card-title"
        ><text>订单备注</text><text class="summary-count">{{ remark.length }}/50</text></view
      >
      <textarea
        v-model="remark"
        class="order-note"
        :maxlength="50"
        :disabled="isCreating || !!order"
        placeholder="选填，如送达前请电话联系"
      />
    </view>

    <view v-if="cartItems.length" class="summary-card">
      <view class="card-title">
        <text>金额明细</text>
        <text class="summary-count">共 {{ itemCount }} 件</text>
      </view>
      <view class="summary-row">
        <text class="summary-row__label">商品总额</text>
        <text class="summary-row__value">¥ {{ formatYuan(subtotal) }}</text>
      </view>
      <view class="summary-row">
        <text class="summary-row__label">运费</text>
        <text class="summary-row__value">
          <text v-if="shippingFee === 0" class="summary-row__free">免运费</text>
          <text v-else>¥ {{ formatYuan(shippingFee) }}</text>
        </text>
      </view>
      <view class="summary-row">
        <text class="summary-row__label">优惠</text>
        <text class="summary-row__value summary-row__discount">- ¥ {{ formatYuan(discount) }}</text>
      </view>
      <view class="summary-row summary-row--total">
        <text class="summary-row__label">应付</text>
        <text class="summary-row__value summary-row__total-price"
          >¥ {{ formatYuan(orderTotal) }}</text
        >
      </view>
    </view>

    <view v-if="cartItems.length" class="bottom-bar safe-area-bottom-fixed">
      <view class="bottom-bar__left">
        <text class="bottom-bar__total-label">合计</text>
        <text class="bottom-bar__total-price">¥ {{ formatYuan(orderTotal) }}</text>
      </view>
      <view
        :class="
          'bottom-bar__submit ' +
          (isCreating || isPaying || cartItems.length === 0 ? 'is-disabled' : '')
        "
        @tap="onSubmitOrder"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        {{
          isPaying
            ? '支付中…'
            : isCreating
              ? '提交中…'
              : order
                ? '查看订单'
                : selectedAddress
                  ? '提交订单'
                  : '选择地址'
        }}
      </view>
    </view>
  </view>
</template>

<script>
import { orderStore } from '@/features/order/store'
import { cartStore } from '@/features/cart/store'
import { ProductAPI } from '@/features/product/api'
import { paymentModule, mockPaymentEnabled } from '@/modules/payment/payment'
import {
  cartLines,
  chooseAddress,
  refreshAddress,
  quote,
  shippingOptions,
} from '@/features/order/checkout'
import { formatYuan } from '@/utils/money'

export default {
  data() {
    return {
      mockPaymentEnabled,
      addressRequest: 0,
      selectedAddress: null,
      cartItems: [],
      directBuyItems: null,
      remark: '',
      shippingMethod: 'FREE',
      shippingOptions,
      ...quote([]),
      isCreating: false,
      isPaying: false,
      loadingItems: true,
      order: null,
      errorMessage: '',
    }
  },
  onLoad(options) {
    if (options.id) {
      this.openDetail(options.id)
      return
    }
    if (options.source === 'selection') {
      const channel = this.getOpenerEventChannel()
      if (!channel?.on) {
        this.setPreview([])
        return
      }
      channel.on('checkout', ({ items, address }) => {
        this.selectedAddress = address
        this.setPreview(items)
        if (!address) refreshAddress(this)
      })
      return
    }
    refreshAddress(this)
    this.loadPreview(options)
  },
  methods: {
    formatYuan,
    async loadPreview(options) {
      try {
        if (options.source === 'direct_buy') {
          const raw = options.items || ''
          const items = JSON.parse(raw.startsWith('[') ? raw : decodeURIComponent(raw))
          if (!Array.isArray(items) || !items.length) throw new Error('未找到购买商品')
          const rows = await Promise.all(
            items.map(async ({ productId, quantity }) => {
              const product = await ProductAPI.getById(productId)
              if (
                !Number.isInteger(quantity) ||
                quantity <= 0 ||
                product.stock < quantity ||
                product.status === 'DISCONTINUED'
              ) {
                throw new Error('商品已下架或库存不足，请返回重新选择')
              }
              return {
                id: productId,
                name: product.name,
                price: product.price,
                quantity,
                imageUrl: product.imageUrl,
              }
            }),
          )
          this.directBuyItems = items
          this.setPreview(rows)
        } else {
          const cart = await cartStore.refresh()
          this.setPreview(
            cartLines(cart.items.filter((it) => it.selected && it.available !== false)),
          )
        }
      } catch (err) {
        this.loadingItems = false
        this.errorMessage = err.message || '商品加载失败，请返回重试'
      }
    },
    setPreview(items) {
      this.loadingItems = false
      this.cartItems = items
      if (!items.length) this.errorMessage = '没有可结算的商品'
      this.recalcAmounts()
    },
    recalcAmounts() {
      Object.assign(this, quote(this.cartItems, this.shippingMethod))
    },
    selectAddress() {
      if (!this.isCreating && !this.order) chooseAddress(this)
    },
    onSelectShipping(code) {
      if (this.isCreating || this.order) return
      this.shippingMethod = code
      this.recalcAmounts()
    },
    async onSubmitOrder() {
      if (this.isCreating || this.isPaying) return
      if (this.order) return this.openDetail(this.order.id)
      if (!uni.getStorageSync('accessToken')) {
        uni.navigateTo({ url: '/pages-sub/user/login/login' })
        return
      }
      if (!this.cartItems.length || this.errorMessage) return
      if (!this.selectedAddress?.id) return this.selectAddress()
      const body = {
        addressId: this.selectedAddress.id,
        remark: this.remark.trim() || undefined,
        shippingMethod: this.shippingMethod,
        items: this.cartItems.map(({ id, quantity }) => ({ productId: id, quantity })),
      }
      this.isCreating = true
      uni.showLoading({ title: '正在创建订单', mask: true })
      try {
        this.order = await (this.directBuyItems
          ? orderStore.placeDirectBuyOrder(body)
          : orderStore.placeOrder(body))
      } catch (err) {
        uni.hideLoading()
        try {
          if (err.statusCode === 0 || err.statusCode >= 500) {
            const res = await uni.showModal({
              title: '暂时无法确认下单结果',
              content: '请先检查我的订单，避免重复提交。',
              confirmText: '查看订单',
              cancelText: '留在此页',
            })
            if (res.confirm) uni.redirectTo({ url: '/pages-sub/order/order-list/order-list' })
          } else {
            uni.showToast({ title: err.message || '创建订单失败', icon: 'none' })
            if (err.statusCode === 409) await refreshAddress(this)
          }
        } finally {
          this.isCreating = false
        }
        return
      }
      uni.hideLoading()
      this.isCreating = false
      await this.initiatePayment(this.order)
    },
    async initiatePayment(order) {
      this.isPaying = true
      try {
        await paymentModule.requestPayment(order.id, order.totalAmount)
      } catch {
        uni.showToast({ title: '请在订单详情确认支付状态', icon: 'none' })
      } finally {
        this.isPaying = false
        this.openDetail(order.id)
      }
    },
    openDetail(id) {
      uni.redirectTo({
        url: '/pages-sub/order/order-detail/order-detail?id=' + encodeURIComponent(id),
        fail: () => uni.showToast({ title: '订单已生成，请点击查看详情', icon: 'none' }),
      })
    },
    onBack() {
      if (!this.isCreating && !this.isPaying) uni.navigateBack()
    },
  },
}
</script>

<style>
.order-note {
  width: 100%;
  font-size: 28rpx;
  line-height: 1.5;
  height: 108rpx;
  overflow-wrap: anywhere;
}
.checkout-notice {
  padding: 16rpx 24rpx;
  font-size: 24rpx;
  color: var(--accent-deep, #64230d);
}
.order-confirm-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 180rpx;
}

.confirm-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 24rpx 20rpx;
  background: var(--bg, #fffbf8);
}

.confirm-topbar__back {
  width: 64rpx;
  height: 64rpx;
  border-radius: var(--radius-pill, 9999px);
  background: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2rpx 8rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.confirm-topbar__back-icon {
  font-size: 36rpx;
  color: var(--fg, #231814);
  line-height: 1;
}

.confirm-topbar__title {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.confirm-topbar__placeholder {
  width: 64rpx;
  height: 64rpx;
}

.card-title {
  font-family: var(--font-display, serif);
  font-size: 30rpx;
  font-weight: 600;
  color: var(--fg, #231814);
  margin-bottom: 20rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.summary-count {
  font-size: 24rpx;
  font-weight: 400;
  color: var(--muted, #5a5451);
  font-family: var(--font-body, -apple-system, BlinkMacSystemFont, sans-serif);
}

.address-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 24rpx 24rpx 0;
  padding: 32rpx 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.address-card__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  min-width: 0;
}

.address-card__head {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
}

.address-card__name {
  font-size: 30rpx;
  font-weight: 600;
  color: var(--fg, #231814);
  line-height: 1.3;
}

.address-card__phone {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
}

.address-card__detail {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.address-card__empty {
  flex: 1;
}

.address-card__placeholder {
  font-size: 28rpx;
  color: var(--muted, #5a5451);
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.address-card__arrow {
  font-size: 48rpx;
  color: var(--muted, #857f7d);
  margin-left: 16rpx;
  line-height: 1;
}

.items-card {
  margin: 24rpx 24rpx 0;
  padding: 24rpx 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.items-list {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.item {
  display: flex;
  align-items: center;
  gap: 20rpx;
}

.item__img {
  width: 160rpx;
  height: 160rpx;
  border-radius: var(--radius-lg, 10px);
  background: var(--bg, #fffbf8);
  object-fit: cover;
  flex-shrink: 0;
}

.item__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  min-width: 0;
}

.item__name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.item__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.item__price {
  font-family: var(--font-display, serif);
  font-size: 30rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.item__qty {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
}

.delivery-card {
  margin: 24rpx 24rpx 0;
  padding: 24rpx 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.delivery-options {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.delivery-option {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20rpx 24rpx;
  background: var(--bg, #fffbf8);
  border-radius: var(--radius-lg, 10px);
  box-shadow: inset 0 0 0 2rpx var(--border, #eae3e1);
  transition:
    box-shadow 0.18s ease,
    background 0.18s ease;
}

.delivery-option.is-selected {
  background: var(--accent-soft, #ffe7d9);
  box-shadow: inset 0 0 0 2rpx var(--accent, #db633c);
}

.delivery-option__name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  font-weight: 500;
}

.delivery-option__fee {
  font-family: var(--font-display, serif);
  font-size: 26rpx;
  color: var(--muted, #5a5451);
}

.delivery-option.is-selected .delivery-option__fee {
  color: var(--accent, #db633c);
  font-weight: 600;

  margin-right: 60rpx;
}

.delivery-option__check {
  position: absolute;
  right: 16rpx;
  top: 50%;
  transform: translateY(-50%);
  width: 36rpx;
  height: 36rpx;
  border-radius: 50%;
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  font-size: 24rpx;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  margin-left: 12rpx;
}

.summary-card {
  margin: 24rpx 24rpx 0;
  padding: 24rpx 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.summary-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 0;
}

.summary-row__label {
  font-size: 28rpx;
  color: var(--muted, #5a5451);
}

.summary-row__value {
  font-family: var(--font-display, serif);
  font-size: 28rpx;
  color: var(--fg, #231814);
}

.summary-row__free {
  color: var(--success, #31983d);
}

.summary-row__discount {
  color: var(--error, #df202e);
}

.summary-row--total {
  border-top: 1rpx solid var(--border, #eae3e1);
  margin-top: 8rpx;
  padding-top: 20rpx;
}

.summary-row--total .summary-row__label {
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.summary-row__total-price {
  font-size: 36rpx;
  font-weight: 700;
  color: var(--accent, #db633c);
}

.bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--surface, #fff);
  padding: 20rpx 32rpx;
  box-shadow: 0 -2rpx 12rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.bottom-bar__left {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
}

.bottom-bar__total-label {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
}

.bottom-bar__total-price {
  font-family: var(--font-display, serif);
  font-size: 40rpx;
  font-weight: 700;
  color: var(--accent, #db633c);
  line-height: 1;
}

.bottom-bar__submit {
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  font-size: 30rpx;
  font-weight: 600;
  padding: 20rpx 48rpx;
  border-radius: var(--radius-pill, 9999px);
  box-shadow: 0 4rpx 12rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.bottom-bar__submit.is-disabled {
  background: var(--muted, #857f7d);
  box-shadow: none;
  opacity: 0.5;
}
</style>
