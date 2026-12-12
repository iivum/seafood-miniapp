<template>
  <view class="address-list-container">
    <view class="addr-topbar safe-area-top">
      <view class="addr-topbar__back" @tap="onBack" hover-class="is-clicked" hover-stay-time="100">
        <text
          class="van-icon van-icon-arrow-left addr-topbar__back-icon"
          style="font-size: 20px"
        ></text>
      </view>
      <text class="addr-topbar__title">{{ selectMode ? '选择收货地址' : '地址管理' }}</text>
      <view class="addr-topbar__placeholder"></view>
    </view>

    <shared-loading v-if="loading" />
    <shared-empty
      v-else-if="loadError"
      message="收货地址加载失败"
      :retryable="true"
      @retry="loadAddresses"
    />
    <view class="address-list" v-else-if="addresses.length > 0">
      <view
        :class="
          'address-card ' + (selectMode && selectedAddress?.id === item.id ? 'is-selected' : '')
        "
        v-for="(item, index) in addresses"
        :key="item.id"
      >
        <view
          class="address-card__body"
          @tap="onSelectAddress"
          :data-address="item"
          :data-id="item.id"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <view class="address-card__head">
            <text class="address-card__name">{{ item.name }}</text>
            <text class="address-card__phone">{{ item.phone }}</text>
            <text class="address-card__default" v-if="item.isDefault">默认</text>
          </view>
          <text class="address-card__detail">
            {{ item.province }}{{ item.city }}{{ item.district }}{{ item.detail }}
          </text>
        </view>
        <view class="address-card__actions">
          <view
            v-if="!item.isDefault"
            class="address-card__action"
            @tap="onSetDefaultAddress"
            :data-address="item"
            hover-class="is-clicked"
            hover-stay-time="100"
          >
            <view class="address-card__action-radio"></view>
            <text>设为默认</text>
          </view>
          <view
            class="address-card__action"
            @tap="onEditAddress"
            :data-address="item"
            hover-class="is-clicked"
            hover-stay-time="100"
          >
            <text
              class="van-icon van-icon-edit address-card__action-icon"
              style="font-size: 16px"
            ></text>
            <text>编辑</text>
          </view>
          <view
            class="address-card__action address-card__action--danger"
            @tap="onDeleteAddress"
            :data-address="item"
            :data-id="item.id"
            hover-class="is-clicked"
            hover-stay-time="100"
          >
            <text
              class="van-icon van-icon-delete-o address-card__action-icon"
              style="font-size: 16px"
            ></text>
            <text>删除</text>
          </view>
        </view>

        <view
          v-if="selectMode"
          @tap="onSelectAddress"
          :data-address="item"
          :class="'address-card__radio ' + (selectedAddress?.id === item.id ? 'is-checked' : '')"
        >
          <text
            class="van-icon van-icon-success address-card__radio-check"
            style="font-size: 16px"
            v-if="selectedAddress?.id === item.id"
          ></text>
        </view>
      </view>
    </view>

    <view class="empty-state" v-else>
      <text class="van-icon van-icon-location-o empty-state__icon" style="font-size: 48px"></text>
      <text class="empty-state__title">还没有收货地址哦</text>
      <text class="empty-state__sub">添加收货地址,方便下单收货</text>
    </view>

    <view class="add-bar safe-area-bottom-fixed">
      <view class="add-btn" @tap="onAddNewAddress" hover-class="is-clicked" hover-stay-time="100">
        <text class="add-btn__icon">+</text>
        <text>添加新地址</text>
      </view>
    </view>
  </view>
</template>

<script>
import { request } from '@/shared/api/request'

export default {
  data() {
    return {
      loading: true,
      loadError: false,
      addresses: [],
      selectMode: false,
      selectedAddress: null,
    }
  },
  onLoad: function (options) {
    if (options.selectMode === 'true') {
      Object.assign(this, {
        selectMode: true,
        selectedAddress: { id: options.selectedId },
      })
    }
  },
  onShow: function () {
    this.loadAddresses()
  },
  methods: {
    loadAddresses: function () {
      if (!uni.getStorageSync('accessToken')) {
        uni.navigateTo({ url: '/pages-sub/user/login/login' })
        return
      }
      this.loading = true
      this.loadError = false
      return request({
        url: `/addresses`,
        needAuth: true,
      })
        .then((res) => {
          this.addresses = res
          if (this.selectMode) this.getOpenerEventChannel().emit('addressesChanged', res)
        })
        .catch((err) => {
          this.loadError = true
          uni.showToast({
            title: '加载地址失败',
            icon: 'none',
          })
        })
        .finally(() => {
          this.loading = false
        })
    },
    onAddNewAddress: function () {
      uni.navigateTo({
        url: '/pages-sub/user/address/address-edit',
      })
    },
    onEditAddress: function (e) {
      const address = e.currentTarget.dataset.address
      uni.navigateTo({
        url: `/pages-sub/user/address/address-edit?id=${address.id}`,
      })
    },
    onDeleteAddress: function (e) {
      const address = e.currentTarget.dataset.address
      uni.showModal({
        title: '确认删除',
        content: '确定要删除这个收货地址吗？',
        success: (res) => {
          if (res.confirm) {
            request({
              url: `/addresses/${address.id}`,
              method: 'DELETE',
              needAuth: true,
            })
              .then(() => {
                uni.showToast({
                  title: '删除成功',
                  icon: 'success',
                })
                this.loadAddresses()
              })
              .catch((err) => {
                console.error('删除地址失败:', err)
                uni.showToast({
                  title: '删除失败',
                  icon: 'none',
                })
              })
          }
        },
      })
    },
    onSelectAddress: function (e) {
      if (!this.selectMode) {
        return
      }
      const address = e.currentTarget.dataset.address
      this.getOpenerEventChannel().emit('selectAddress', address)
      uni.navigateBack()
    },
    onSetDefaultAddress: function (e) {
      const address = e.currentTarget.dataset.address
      request({
        url: `/addresses/${address.id}/default`,
        method: 'PUT',
        needAuth: true,
      })
        .then(() => {
          uni.showToast({
            title: '设置默认地址成功',
            icon: 'success',
          })
          this.loadAddresses()
        })
        .catch((err) => {
          console.error('设置默认地址失败:', err)
          uni.showToast({
            title: '设置失败',
            icon: 'none',
          })
        })
    },
    onBack: function () {
      uni.navigateBack()
    },
  },
}
</script>

<style>
.address-list-container {
  min-height: 100vh;
  background: var(--bg, #fffbf8);
  padding: 24rpx 24rpx 200rpx;
}

.addr-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0 24rpx;
}

.addr-topbar__back {
  width: 64rpx;
  height: 64rpx;
  border-radius: var(--radius-pill, 9999px);
  background: var(--surface, #fff);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2rpx 8rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.addr-topbar__back-icon {
  font-size: 36rpx;
  color: var(--fg, #231814);
  line-height: 1;
}

.addr-topbar__title {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
}

.addr-topbar__placeholder {
  width: 64rpx;
  height: 64rpx;
}

.address-list {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.address-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  background: var(--surface, #fff);
  border-radius: var(--radius-xl, 14px);
  box-shadow: 0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
  overflow: hidden;
  transition:
    box-shadow 0.18s ease,
    transform 0.18s ease;
}

.address-card.is-selected {
  box-shadow:
    0 0 0 3rpx var(--accent, #db633c),
    0 2rpx 10rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.address-card__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  padding: 28rpx 32rpx;
  min-width: 0;
}

.address-card__head {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  flex-wrap: wrap;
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

.address-card__default {
  display: inline-block;
  padding: 2rpx 12rpx;
  font-size: 20rpx;
  font-weight: 500;
  color: var(--surface, #fff);
  background: var(--accent, #db633c);
  border-radius: var(--radius-pill, 9999px);
  line-height: 1.4;
}

.address-card__detail {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
  line-height: 1.4;
}

.address-card__actions {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-around;
  gap: 8rpx;
  padding: 16rpx 32rpx;
  border-top: 1rpx dashed var(--border, #eae3e1);
  background: var(--bg, #fffbf8);
}

.address-card__action {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 4rpx;
  padding: 8rpx 12rpx;
  font-size: 22rpx;
  color: var(--fg, #231814);
  line-height: 1.2;
  border-radius: var(--radius-md, 6px);
  min-width: 80rpx;
}

.address-card__action-icon {
  font-size: 28rpx;
  line-height: 1;
}

.address-card__action-radio {
  width: 24rpx;
  height: 24rpx;
  border-radius: 50%;
  background: var(--surface, #fff);
  box-shadow: inset 0 0 0 2rpx var(--border-strong, #d5cbc8);
}

.address-card__action--danger {
  color: var(--error, #df202e);
}

.address-card__radio {
  position: absolute;
  top: 28rpx;
  right: 200rpx;
  width: 36rpx;
  height: 36rpx;
  border-radius: 50%;
  background: var(--surface, #fff);
  box-shadow: inset 0 0 0 2rpx var(--border-strong, #d5cbc8);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.18s ease;
}

.address-card__radio.is-checked {
  background: var(--accent, #db633c);
  box-shadow: 0 2rpx 6rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.address-card__radio-check {
  color: var(--surface, #fff);
  font-size: 24rpx;
  font-weight: 600;
  line-height: 1;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 200rpx 32rpx;
  text-align: center;
}

.empty-state__icon {
  font-size: 120rpx;
  line-height: 1;
  margin-bottom: 32rpx;
  opacity: 0.6;
}

.empty-state__title {
  font-family: var(--font-display, serif);
  font-size: 32rpx;
  font-weight: 600;
  color: var(--fg, #231814);
  line-height: 1.3;
  margin-bottom: 12rpx;
}

.empty-state__sub {
  font-size: 26rpx;
  color: var(--muted, #5a5451);
  line-height: 1.4;
}

.add-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 100;
  background: var(--surface, #fff);
  padding: 24rpx 32rpx;
  box-shadow: 0 -2rpx 12rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.add-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  width: 100%;
  padding: 24rpx 32rpx;
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  font-size: 30rpx;
  font-weight: 600;
  border-radius: var(--radius-pill, 9999px);
  box-shadow: 0 4rpx 12rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.add-btn__icon {
  font-size: 36rpx;
  font-weight: 300;
  line-height: 1;
}
</style>
