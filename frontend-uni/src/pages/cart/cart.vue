<template>
  <view class="cart-container">
    <view class="cart-topbar safe-area-top">
      <text class="cart-topbar__title">购物车 ({{ cartItems.length }})</text>
    </view>

    <shared-empty
      v-if="needsLogin"
      message="登录后查看购物车"
      :retryable="true"
      retry-text="去登录"
      @retry="goLogin"
    />
    <shared-loading v-else-if="isLoading && !cartItems.length" />
    <shared-empty
      v-else-if="isError"
      :message="errorMessage"
      :retryable="true"
      @retry="refreshCart"
    />
    <view class="cart-empty" v-else-if="cartItems.length === 0">
      <shared-empty
        icon="cart-o"
        message="购物车空空如也"
        :retryable="true"
        retry-text="去逛逛"
        @retry="onGoShopping"
      ></shared-empty>
    </view>

    <view class="cart-content" v-else>
      <view
        class="address-card"
        @tap="onSelectAddress"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <view class="address-card__body" v-if="selectedAddress">
          <view class="address-card__head">
            <text class="address-card__name">{{ selectedAddress.name }}</text>
            <text class="address-card__phone">{{ selectedAddress.phone }}</text>
          </view>
          <text class="address-card__detail">
            {{ selectedAddress.province }}{{ selectedAddress.city }}{{ selectedAddress.district
            }}{{ selectedAddress.detail }}
          </text>
        </view>
        <view class="address-card__empty" v-else>
          <view class="address-card__placeholder">
            <text class="van-icon van-icon-location-o" style="font-size: 14px"></text>
            <text>请选择收货地址</text>
          </view>
        </view>
        <text class="address-card__arrow">›</text>
      </view>

      <view class="cart-bar">
        <view
          class="cart-bar__select-all"
          @tap="onSelectAllTap"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <view :class="'cart-checkbox ' + (isAllSelected ? 'cart-checkbox--checked' : '')">
            <text
              class="van-icon van-icon-success cart-checkbox__icon"
              style="font-size: 16px"
              v-if="isAllSelected"
            ></text>
          </view>
          <text class="cart-bar__label">全选</text>
        </view>
        <text class="cart-bar__count">已选 {{ itemCount }} 件</text>
      </view>

      <view class="cart-list">
        <view v-for="(item, index) in cartItems" :key="item.id" class="cart-item">
          <view
            class="cart-item__check"
            @tap.stop="onItemCheckTap"
            :data-id="item.id"
            hover-class="is-clicked"
            hover-stay-time="100"
          >
            <view :class="'cart-checkbox ' + (item.selected ? 'cart-checkbox--checked' : '')">
              <text
                class="van-icon van-icon-success cart-checkbox__icon"
                style="font-size: 16px"
                v-if="item.selected"
              ></text>
            </view>
          </view>
          <image
            v-if="item.imageUrl"
            class="cart-item__img"
            :src="item.imageUrl"
            mode="aspectFill"
            :lazy-load="true"
          ></image>
          <view class="cart-item__body">
            <text class="cart-item__name"
              >{{ item.available ? '' : '暂不可购买 · ' }}{{ item.name }}</text
            >
            <view class="cart-item__foot">
              <text class="cart-item__price">¥ {{ item.price }}</text>
              <view class="cart-stepper" v-if="item.available">
                <view
                  :class="'cart-stepper__btn ' + (item.quantity <= 1 ? 'is-disabled' : '')"
                  @tap.stop="onMinus"
                  :data-id="item.id"
                  hover-class="cart-stepper__btn--hover"
                  hover-stay-time="100"
                  >−</view
                >
                <text class="cart-stepper__value">{{ item.quantity }}</text>
                <view
                  class="cart-stepper__btn"
                  @tap.stop="onPlus"
                  :data-id="item.id"
                  hover-class="cart-stepper__btn--hover"
                  hover-stay-time="100"
                  >+</view
                >
              </view>
            </view>
          </view>
          <view
            class="cart-item__remove"
            @tap.stop="onRemove"
            :data-id="item.id"
            hover-class="cart-item__remove--hover"
            hover-stay-time="100"
            >×</view
          >
        </view>
      </view>

      <view class="cart-summary">
        <view class="cart-summary__row">
          <text class="cart-summary__label">商品合计</text>
          <text class="cart-summary__value">¥ {{ selectedPrice }}</text>
        </view>
        <view class="cart-summary__row" v-if="discount">
          <text class="cart-summary__label">满 100 减 10</text
          ><text class="cart-summary__value">− ¥ {{ discount }}</text>
        </view>
        <view class="cart-summary__row"
          ><text class="cart-summary__label">运费</text
          ><text class="cart-summary__value">结算时确认</text></view
        >
      </view>

      <view class="cart-footer safe-area-bottom-fixed">
        <view class="cart-footer__left">
          <text class="cart-footer__total-label">预估合计</text>
          <text class="cart-footer__total-price">¥ {{ totalPrice }}</text>
        </view>
        <view
          :class="'cart-footer__checkout ' + (selectedItems.length === 0 ? 'is-disabled' : '')"
          @tap="onCheckout"
          hover-class="is-clicked"
          hover-stay-time="100"
          >去结算 ({{ itemCount }})</view
        >
      </view>
    </view>
  </view>
</template>

<script>
import { cartStore } from '@/features/cart/store'
import { cartLines, chooseAddress, refreshAddress, quote } from '@/features/order/checkout'
import { formatYuan } from '@/utils/money.js'

export default {
  data() {
    return {
      cartItems: [],
      owner: null,
      needsLogin: false,
      cartRequest: 0,
      addressRequest: 0,
      totalPrice: '0.00',
      selectedPrice: '0.00',
      selectedItems: [],
      isAllSelected: false,
      selectedAddress: null,
      discount: 0,
      itemCount: 0,
      opening: false,
      isLoading: false,
      isError: false,
      errorMessage: '',
    }
  },
  onShow: function () {
    this.opening = false
    const token = uni.getStorageSync('accessToken')
    this.needsLogin = !token
    const owner = token ? uni.getStorageSync('userInfo')?.id || token : null
    if (this.owner !== owner) {
      this.owner = owner
      this.cartRequest++
      this.isLoading = false
      this.cartItems = []
      this.selectedItems = []
      this.selectedAddress = null
      this.addressRequest = (this.addressRequest || 0) + 1
      this._knownItemIds = new Set()
    }
    if (this.needsLogin) return
    this.refreshCart()
    refreshAddress(this)
  },
  async onPullDownRefresh() {
    try {
      if (!this.needsLogin && !this.isLoading)
        await Promise.all([this.refreshCart(), refreshAddress(this)])
    } finally {
      uni.stopPullDownRefresh()
    }
  },
  methods: {
    goLogin() {
      uni.navigateTo({
        url: '/pages-sub/user/login/login?redirect=' + encodeURIComponent('/pages/cart/cart'),
      })
    },
    onGoShopping() {
      uni.switchTab({ url: '/pages/index/index' })
    },
    refreshCart: function () {
      const seq = ++this.cartRequest
      Object.assign(this, { isLoading: true, isError: false })
      return cartStore
        .refresh()
        .then((cart) => {
          if (seq === this.cartRequest) this.renderCart(cart)
        })
        .catch((err) => {
          if (seq !== this.cartRequest) return
          if (err.statusCode === 401) this.needsLogin = true
          Object.assign(this, {
            cartItems: [],
            isError: true,
            errorMessage: err && err.message ? err.message : '加载购物车失败',
          })

          Object.assign(this, { isLoading: false })
        })
    },
    renderCart: function (cart) {
      const items = cartLines(cart.items || [])
      Object.assign(this, { selectedItems: this.reconcileSelection(cart.items || [], items) })
      this.computeTotals(items)
      Object.assign(this, {
        isLoading: false,
        isError: false,
        errorMessage: '',
      })
    },
    reconcileSelection: function (rawItems, items) {
      const known = this._knownItemIds || (this._knownItemIds = new Set())
      const currentIds = new Set(items.filter((item) => item.available).map((item) => item.id))
      this._knownItemIds = currentIds
      const next = (this.selectedItems || []).filter((id) => currentIds.has(id))
      const nextSet = new Set(next)
      rawItems.forEach((raw) => {
        const id = raw.productId
        if (currentIds.has(id) && !known.has(id)) {
          if (raw.selected && !nextSet.has(id)) {
            next.push(id)
            nextSet.add(id)
          }
        }
      })
      return next
    },
    computeTotals: function (items) {
      const selectedSet = new Set(this.selectedItems)
      const { subtotal, discount, itemCount, orderTotal } = quote(
        items.filter((item) => selectedSet.has(item.id)),
      )
      const isAllSelected =
        selectedSet.size > 0 && items.every((item) => !item.available || selectedSet.has(item.id))
      const annotatedItems = items.map((item) => ({ ...item, selected: selectedSet.has(item.id) }))
      Object.assign(this, {
        cartItems: annotatedItems,
        totalPrice: formatYuan(orderTotal),
        selectedPrice: formatYuan(subtotal),
        discount,
        itemCount,
        isAllSelected: isAllSelected,
      })
    },
    onItemCheckTap: function (e) {
      const id = e.currentTarget.dataset.id
      if (!this.cartItems.find((item) => item.id === id)?.available) return
      const selectedItems = this.selectedItems.includes(id)
        ? this.selectedItems.filter((itemId) => itemId !== id)
        : this.selectedItems.concat(id)
      Object.assign(this, { selectedItems })
      this.computeTotals(this.cartItems)
    },
    onSelectAllTap: function () {
      const selectedItems = this.isAllSelected
        ? []
        : this.cartItems.filter((item) => item.available).map((item) => item.id)
      Object.assign(this, { selectedItems })
      this.computeTotals(this.cartItems)
    },
    onQuantityChange: function (e) {
      const id = e.currentTarget.dataset.id
      const quantity = Math.max(1, parseInt(e.detail.value) || 1)
      this.callStore('updateItem', id, quantity)
    },
    onMinus: function (e) {
      const id = e.currentTarget.dataset.id
      const item = this.cartItems.find((i) => i.id === id)
      if (item && item.quantity > 1) this.callStore('updateItem', id, item.quantity - 1)
    },
    onPlus: function (e) {
      const id = e.currentTarget.dataset.id
      const item = this.cartItems.find((i) => i.id === id)
      if (item) this.callStore('updateItem', id, item.quantity + 1)
    },
    async onRemove(e) {
      if (
        !(await uni.showModal({ title: '移除商品', content: '确定从购物车移除这件商品？' })).confirm
      )
        return
      const id = e.currentTarget.dataset.id
      this.callStore('removeItem', id)
    },
    callStore: function (action, productId, quantity) {
      const fn = cartStore[action]
      if (typeof fn !== 'function') return
      if (this.isLoading) return
      this.isLoading = true
      const seq = ++this.cartRequest
      const promise =
        quantity === undefined
          ? fn.call(cartStore, productId)
          : fn.call(cartStore, productId, quantity)
      return promise
        .then((cart) => {
          if (seq === this.cartRequest) this.renderCart(cart)
        })
        .catch((err) => {
          if (seq !== this.cartRequest) return
          if (err.statusCode === 401) this.needsLogin = true
          this.isLoading = false
          uni.showToast({ title: err && err.message ? err.message : '操作失败', icon: 'none' })
        })
    },
    onCheckout: function () {
      const items = this.cartItems.filter((item) => item.selected)
      if (!items.length || this.isError || this.isLoading || this.opening) return
      if (items.some((item) => !item.available))
        return uni.showToast({ title: '请取消勾选已下架商品', icon: 'none' })

      if (!uni.getStorageSync('accessToken')) return this.goLogin()
      this.opening = true
      uni.navigateTo({
        fail: () => {
          this.opening = false
          uni.showToast({ title: '打开结算页失败', icon: 'none' })
        },
        url: '/pages-sub/order/order-confirm/order-confirm?source=selection',
        success: ({ eventChannel }) =>
          eventChannel.emit('checkout', { items, address: this.selectedAddress }),
      })
    },
    onSelectAddress() {
      chooseAddress(this)
    },
  },
}
</script>

<style>
.cart-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 160rpx;
}

.cart-topbar {
  display: flex;
  align-items: center;
  padding: 16rpx 32rpx 20rpx;
  background: var(--bg, #fffbf8);
}

.cart-topbar__title {
  font-family: var(--font-display, serif);
  font-size: 40rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.cart-empty {
  padding: 120rpx 32rpx;
}

.address-card {
  display: flex;
  align-items: center;
  margin: 16rpx 24rpx 0;
  padding: 24rpx 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.address-card__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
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
  white-space: nowrap;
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

.cart-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 24rpx 24rpx 16rpx;
  padding: 16rpx 20rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cart-bar__select-all {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.cart-bar__label {
  font-size: 28rpx;
  color: var(--fg, #231814);
}

.cart-bar__count {
  font-size: 24rpx;
  color: var(--muted, #5a5451);
}

.cart-checkbox {
  width: 36rpx;
  height: 36rpx;
  border-radius: 50%;
  background: var(--bg, #fffbf8);
  box-shadow: inset 0 0 0 2rpx var(--border-strong, #d5cbc8);
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background 0.18s ease,
    box-shadow 0.18s ease;
}

.cart-checkbox--checked {
  background: var(--accent, #db633c);
  box-shadow: 0 2rpx 6rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cart-checkbox__icon {
  color: var(--surface, #fff);
  font-size: 24rpx;
  line-height: 1;
  font-weight: 600;
}

.cart-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 0 24rpx;
}

.cart-item {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 16rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cart-item__check {
  flex-shrink: 0;
}

.cart-item__img {
  width: 160rpx;
  height: 160rpx;
  border-radius: var(--radius-lg, 10px);
  background: var(--bg, #fffbf8);
  flex-shrink: 0;
  object-fit: cover;
}

.cart-item__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}

.cart-item__name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  font-weight: 500;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.cart-item__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.cart-item__price {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.cart-stepper {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.cart-stepper__btn {
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
  background: var(--bg, #fffbf8);
  color: var(--fg, #231814);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
  line-height: 1;
  font-weight: 300;
  box-shadow: inset 0 0 0 1rpx var(--border, #eae3e1);
}

.cart-stepper__btn--hover {
  background: var(--accent-soft, #ffe7d9);
  color: var(--accent-strong, #b83300);
}

.cart-stepper__btn.is-disabled {
  opacity: 0.3;
}

.cart-stepper__value {
  font-family: var(--font-display, serif);
  font-size: 28rpx;
  min-width: 50rpx;
  text-align: center;
  color: var(--fg, #231814);
}

.cart-item__remove {
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
  background: transparent;
  color: var(--muted, #857f7d);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
  line-height: 1;
  font-weight: 300;
  flex-shrink: 0;
}

.cart-item__remove--hover {
  background: var(--error-soft, #ffe8e4);
  color: var(--error, #df202e);
}

.cart-summary {
  margin: 24rpx 24rpx 0;
  padding: 24rpx 28rpx;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cart-summary__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8rpx 0;
}

.cart-summary__label {
  font-size: 28rpx;
  color: var(--muted, #5a5451);
}

.cart-summary__value {
  font-size: 28rpx;
  color: var(--fg, #231814);
  font-weight: 500;
}

.cart-summary__free {
  color: var(--success, #31983d);
}

.cart-footer {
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
  box-shadow: 0 -2rpx 12rpx var(--shadow-md, rgba(35, 24, 20, 0.07));
}

.cart-footer__left {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
}

.cart-footer__total-label {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
}

.cart-footer__total-price {
  font-family: var(--font-display, serif);
  font-size: 40rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
  line-height: 1;
}

.cart-footer__checkout {
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  font-size: 30rpx;
  font-weight: 600;
  padding: 20rpx 36rpx;
  border-radius: var(--radius-pill, 9999px);
  box-shadow: 0 4rpx 12rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.cart-footer__checkout.is-disabled {
  background: var(--muted, #857f7d);
  box-shadow: none;
  opacity: 0.5;
}
</style>
