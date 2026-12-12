<template>
  <view class="order-list">
    <view class="order-list__header safe-area-top">
      <view class="order-list__back" @tap="onBack" hover-class="order-list__back--hover">
        <text class="order-list__back-icon">‹</text>
      </view>
      <text class="order-list__title">我的订单</text>
      <view
        class="order-list__search"
        @tap="searchOpen = !searchOpen"
        hover-class="order-list__search--hover"
      >
        <text
          class="van-icon van-icon-search order-list__search-icon"
          style="font-size: 18px"
        ></text>
      </view>
    </view>

    <input
      v-if="searchOpen"
      class="order-query"
      placeholder="搜索订单号或商品名称"
      v-model="keyword"
      :focus="searchOpen"
    />
    <scroll-view scroll-x="true" class="order-list__tabs" enhanced="true" :show-scrollbar="false">
      <view
        v-for="(item, index) in tabs"
        :key="item.key"
        :class="'order-list__tab ' + (activeTab === item.key ? 'order-list__tab--active' : '')"
        @tap="onTabTap"
        :data-tab="item.key"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <text class="order-list__tab-label">{{ item.label }}</text>
        <text v-if="item.count > 0" class="order-list__tab-count">{{ item.count }}</text>
      </view>
    </scroll-view>

    <shared-empty
      v-if="needsLogin"
      message="登录后查看订单"
      :retryable="true"
      retry-text="去登录"
      @retry="goLogin"
    />
    <view class="order-list__state" v-else-if="isLoading && orders.length === 0">
      <shared-loading message="加载中..."></shared-loading>
    </view>

    <view class="order-list__state" v-else-if="isError">
      <shared-empty
        icon="warning-o"
        :message="errorMessage || '加载失败'"
        :retryable="true"
        retry-text="重新加载"
        @retry="onRetry"
      ></shared-empty>
    </view>

    <view
      class="order-list__state"
      v-else-if="searchOpen && keyword.trim() && visibleOrders.length === 0"
    >
      <shared-empty
        message="没有匹配的订单"
        :retryable="true"
        retry-text="清空搜索"
        @retry="keyword = ''"
      />
    </view>
    <view class="order-list__state" v-else-if="visibleOrders.length === 0">
      <shared-empty
        icon="orders-o"
        message="还没有相关订单哦"
        :retryable="true"
        retry-text="去逛逛"
        @retry="onGoShopping"
      ></shared-empty>
    </view>

    <view class="order-list__list" v-else>
      <view
        v-for="(item, index) in visibleOrders"
        :key="item.id"
        class="order-card"
        :data-id="item.id"
        @tap="onOrderTap"
        hover-class="is-clicked"
        hover-stay-time="100"
      >
        <view class="order-card__top">
          <view class="order-card__shop">
            <text
              class="van-icon van-icon-shop-o order-card__shop-icon"
              style="font-size: 16px"
            ></text>
            <text class="order-card__shop-name">海鲜商城</text>
          </view>
          <text :class="'order-card__status order-card__status--' + item.status">{{
            statusTextMap[item.status]
          }}</text>
        </view>

        <view class="order-card__items">
          <view
            v-for="(p, index) in item.items.slice(0, 2)"
            :key="p.productId"
            class="order-card__item"
          >
            <image
              v-if="p.imageUrl"
              class="order-card__item-img"
              :src="p.imageUrl"
              mode="aspectFill"
              lazy-load="true"
            ></image>
            <view class="order-card__item-body">
              <text class="order-card__item-name">{{ p.productName }}</text>
              <view class="order-card__item-foot">
                <text class="order-card__item-price">¥ {{ p.unitPrice }}</text>
                <text class="order-card__item-qty">x {{ p.quantity }}</text>
              </view>
            </view>
          </view>
          <view v-if="item.items.length > 2" class="order-card__more">
            <text>等 {{ item.items.length }} 种商品</text>
          </view>
        </view>

        <view class="order-card__summary">
          <view class="order-card__summary-left">
            <text class="order-card__order-no">订单号：#{{ item.id }}</text>
            <text class="order-card__item-count">共 {{ item.itemCount }} 件商品</text>
          </view>
          <view class="order-card__total-row">
            <text class="order-card__total-label">合计</text>
            <text class="order-card__total-price">¥ {{ item.totalAmount }}</text>
          </view>
        </view>

        <view class="order-card__actions" @tap.stop="noop">
          <order-action-row
            :status="item.status"
            :reminded="!!item.shipReminderAt"
            @action="onActionTap($event, item.id)"
          ></order-action-row>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
import { orderStore } from '@/features/order/store'
import { dispatchOrderAction } from '@/utils/order-actions'

const STATUS_LABEL = {
  PENDING: '待付款',
  PAID: '待发货',
  SHIPPED: '待收货',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDING: '退款中',
  REFUNDED: '已退款',
}
const TABS = [
  { key: 'ALL', label: '全部' },
  { key: 'PENDING', label: '待付款' },
  { key: 'PAID', label: '待发货' },
  { key: 'SHIPPED', label: '待收货' },
  { key: 'COMPLETED', label: '已完成' },
  { key: 'CANCELLED', label: '已取消' },
  { key: 'REFUNDING', label: '退款中' },
  { key: 'REFUNDED', label: '已退款' },
]
export default {
  data() {
    return {
      acting: false,
      needsLogin: false,
      owner: null,
      requestSeq: 0,
      searchOpen: false,
      keyword: '',
      orders: [],
      filteredOrders: [],
      tabs: TABS,
      activeTab: 'ALL',
      statusTextMap: STATUS_LABEL,
      isLoading: false,
      isError: false,
      errorMessage: '',
    }
  },
  onLoad(query) {
    if (TABS.some((t) => t.key === query.status)) this.activeTab = query.status
  },
  onShow() {
    const token = uni.getStorageSync('accessToken')
    const owner = token ? uni.getStorageSync('userInfo')?.id || token : null
    if (owner !== this.owner) {
      this.owner = owner
      this.requestSeq++
      this.applyOrders([])
      this.keyword = ''
    }
    this.needsLogin = !token
    if (token) this.fetchOrders()
  },
  async onPullDownRefresh() {
    try {
      if (!this.needsLogin) await this.fetchOrders()
    } finally {
      uni.stopPullDownRefresh()
    }
  },
  computed: {
    visibleOrders() {
      const text = this.searchOpen ? this.keyword.trim().toLowerCase() : ''
      return text
        ? this.filteredOrders.filter((o) =>
            [o.id, ...o.items.map((i) => i.productName)].some((s) =>
              s?.toLowerCase().includes(text),
            ),
          )
        : this.filteredOrders
    },
  },
  methods: {
    goLogin() {
      uni.navigateTo({
        url: '/pages-sub/user/login/login?redirect=/pages-sub/order/order-list/order-list',
      })
    },
    fetchOrders: function () {
      const seq = ++this.requestSeq
      Object.assign(this, { isLoading: true, isError: false })
      return orderStore
        .refresh()
        .then((orders) => {
          if (seq === this.requestSeq) this.applyOrders(orders)
        })
        .catch((err) => {
          if (seq !== this.requestSeq) return
          if (err.statusCode === 401) this.needsLogin = true
          const message = (err && err.message) || '加载订单失败'
          Object.assign(this, { isLoading: false, isError: true, errorMessage: message })
          uni.showToast({ title: message, icon: 'none' })
        })
    },
    applyOrders(data) {
      const orders = data.map((o) => ({
        ...o,
        itemCount: o.items.reduce((n, it) => n + it.quantity, 0),
      }))
      const tabCounts = this.computeTabCounts(orders)
      const tabs = TABS.map((t) =>
        t.key === 'ALL' ? { ...t, count: orders.length } : { ...t, count: tabCounts[t.key] || 0 },
      )
      Object.assign(this, {
        orders,
        tabs,
        filteredOrders: this.filterByTab(orders, this.activeTab),
        isLoading: false,
      })
    },
    computeTabCounts(orders) {
      const counts = {}
      for (const o of orders) {
        counts[o.status] = (counts[o.status] || 0) + 1
      }
      return counts
    },
    filterByTab(orders, tab) {
      if (tab === 'ALL') return orders
      return orders.filter((o) => o.status === tab)
    },
    onTabTap: function (e) {
      const tab = e.currentTarget.dataset.tab
      Object.assign(this, {
        activeTab: tab,
        filteredOrders: this.filterByTab(this.orders, tab),
      })
    },
    onBack: function () {
      uni.navigateBack({ delta: 1, fail: () => uni.switchTab({ url: '/pages/index/index' }) })
    },
    onOrderTap: function (e) {
      const id = e.currentTarget.dataset.id
      uni.navigateTo({
        url: '/pages-sub/order/order-detail/order-detail?id=' + encodeURIComponent(id),
      })
    },
    async onActionTap(action, orderId) {
      if (this.acting) return
      const order =
        (this.orders || []).find((o) => o.id === orderId) ||
        (this.filteredOrders || []).find((o) => o.id === orderId)
      if (!order) return
      if (action === 'viewTracking') {
        uni.navigateTo({
          url: '/pages-sub/order/order-detail/order-detail?id=' + encodeURIComponent(orderId),
        })
        return
      }
      this.acting = true
      try {
        await dispatchOrderAction(action, order, () => this.fetchOrders())
      } finally {
        this.acting = false
      }
    },
    onRetry: function () {
      this.fetchOrders()
    },
    onGoShopping: function () {
      uni.switchTab({ url: '/pages/index/index' })
    },
    noop: function () {},
  },
}
</script>

<style>
.order-query {
  margin: 20rpx;
  padding: 18rpx;
  background: #fff;
  border-radius: 16rpx;
}
.order-list {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding-bottom: 48rpx;
}

.order-list__header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 32rpx 16rpx;
  background: var(--bg, #fffbf8);
  border-bottom: 1rpx solid var(--border, #e6e0dd);
}

.order-list__back,
.order-list__search {
  width: 64rpx;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill, 9999px);
  background: var(--surface, #fff);
  box-shadow: inset 0 0 0 1rpx var(--border, #e6e0dd);
  transition: opacity 0.18s ease;
}

.order-list__back--hover,
.order-list__search--hover {
  opacity: 0.6;
}

.order-list__back-icon,
.order-list__search-icon {
  font-size: 36rpx;
  color: var(--fg, #231814);
  line-height: 1;
}

.order-list__title {
  font-family: var(--font-display, serif);
  font-size: 36rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.order-list__tabs {
  white-space: nowrap;
  padding: 24rpx 24rpx 8rpx;
  background: var(--bg, #fffbf8);
  position: sticky;
  top: 104rpx;
  z-index: 9;
}

.order-list__tab {
  display: inline-flex;
  align-items: center;
  padding: 12rpx 28rpx;
  margin-right: 12rpx;
  background: var(--surface, #fff);
  color: var(--muted, #6b615d);
  border-radius: var(--radius-pill, 9999px);
  font-size: 26rpx;
  font-weight: 500;
  box-shadow: inset 0 0 0 1rpx var(--border, #e6e0dd);
  transition:
    background 0.18s ease,
    color 0.18s ease,
    box-shadow 0.18s ease;
}

.order-list__tab--active {
  background: var(--fg, #231814);
  color: var(--surface, #fff);
  box-shadow: 0 4rpx 12rpx rgba(35, 24, 20, 0.18);
}

.order-list__tab-label {
  font-size: 26rpx;
  line-height: 1;
}

.order-list__tab-count {
  margin-left: 6rpx;
  font-size: 22rpx;
  font-weight: 600;
  opacity: 0.75;
  line-height: 1;
}

.order-list__state {
  padding: 96rpx 32rpx;
}

.order-list__list {
  padding: 16rpx 24rpx 0;
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.order-card {
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  padding: 24rpx;
  box-shadow: 0 4rpx 16rpx rgba(35, 24, 20, 0.06);
  border-left: 6rpx solid transparent;
  transition: border-color 0.18s ease;
}

.order-card:has(.order-card__status--PENDING) {
  border-left-color: var(--warning, #df911a);
}
.order-card:has(.order-card__status--PAID) {
  border-left-color: var(--info, #1988a3);
}
.order-card:has(.order-card__status--SHIPPED) {
  border-left-color: var(--accent, #db633c);
}
.order-card:has(.order-card__status--COMPLETED) {
  border-left-color: var(--success, #318f5a);
}
.order-card:has(.order-card__status--CANCELLED),
.order-card:has(.order-card__status--REFUNDED) {
  border-left-color: var(--muted, #6b615d);
}
.order-card:has(.order-card__status--REFUNDING) {
  border-left-color: var(--error, #b9003d);
}

.order-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 16rpx;
  border-bottom: 1rpx solid var(--border, #e6e0dd);
}

.order-card__shop {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.order-card__shop-icon {
  font-size: 28rpx;
  color: var(--accent, #db633c);
  line-height: 1;
}

.order-card__shop-name {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--fg, #231814);
  line-height: 1;
}

.order-card__status {
  font-size: 26rpx;
  font-weight: 600;
  padding: 6rpx 16rpx;
  border-radius: var(--radius-pill, 9999px);
  line-height: 1;
}

.order-card__status--PENDING {
  color: var(--warning, #df911a);
  background: var(--warning-soft, #ffe9cb);
}
.order-card__status--PAID {
  color: var(--info, #1988a3);
  background: var(--info-soft, #d2f5ff);
}
.order-card__status--SHIPPED {
  color: var(--accent, #db633c);
  background: var(--accent-soft, #ffe7d9);
}
.order-card__status--COMPLETED {
  color: var(--success, #318f5a);
  background: var(--success-soft, #d5f9e0);
}
.order-card__status--CANCELLED,
.order-card__status--REFUNDED {
  color: var(--muted, #6b615d);
  background: var(--bg, #fffbf8);
}
.order-card__status--REFUNDING {
  color: var(--error, #b9003d);
  background: var(--error-soft, #ffe2e4);
}

.order-card__items {
  padding: 16rpx 0;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.order-card__item {
  display: flex;
  gap: 20rpx;
  align-items: flex-start;
}

.order-card__item-img {
  width: 160rpx;
  height: 160rpx;
  border-radius: var(--radius-md, 6px);
  background: var(--bg, #fffbf8);
  object-fit: cover;
  flex-shrink: 0;
}

.order-card__item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.order-card__item-name {
  font-size: 28rpx;
  color: var(--fg, #231814);
  line-height: 1.35;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.order-card__item-spec {
  font-size: 22rpx;
  color: var(--muted, #6b615d);
  line-height: 1;
}

.order-card__item-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: auto;
}

.order-card__item-price {
  font-family: var(--font-display, serif);
  font-size: 28rpx;
  font-weight: 600;
  color: var(--accent, #db633c);
}

.order-card__item-qty {
  font-size: 24rpx;
  color: var(--muted, #6b615d);
}

.order-card__more {
  text-align: center;
  font-size: 22rpx;
  color: var(--muted, #6b615d);
  padding-top: 8rpx;
}

.order-card__summary {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 16rpx 0;
  border-top: 1rpx solid var(--border, #e6e0dd);
}

.order-card__summary-left {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.order-card__order-no {
  font-size: 22rpx;
  color: var(--muted, #6b615d);
  letter-spacing: 0.4rpx;
}

.order-card__item-count {
  font-size: 22rpx;
  color: var(--muted, #6b615d);
}

.order-card__total-row {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
}

.order-card__total-label {
  font-size: 24rpx;
  color: var(--muted, #6b615d);
}

.order-card__total-price {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.order-card__actions {
  padding-top: 12rpx;
}
</style>
