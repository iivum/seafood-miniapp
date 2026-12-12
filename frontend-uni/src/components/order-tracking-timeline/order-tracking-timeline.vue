<template>
  <view v-if="visible" class="tracking-timeline">
    <view class="tracking-timeline__title">订单进度</view>
    <view class="tracking-timeline__node tracking-timeline__node--done">
      <view class="tracking-timeline__dot"></view>
      <view class="tracking-timeline__line"></view>
      <view class="tracking-timeline__content">
        <text class="tracking-timeline__label">已下单</text>
        <text class="tracking-timeline__time">{{ createdAtText }}</text>
      </view>
    </view>
    <view :class="'tracking-timeline__node ' + stages.shippedClass">
      <view class="tracking-timeline__dot"></view>
      <view class="tracking-timeline__line"></view>
      <view class="tracking-timeline__content">
        <text class="tracking-timeline__label">已发货</text>
        <text v-if="stages.shippedAt" class="tracking-timeline__time">{{ stages.shippedAt }}</text>
        <text v-else class="tracking-timeline__time tracking-timeline__time--muted"
          >时间未记录</text
        >
      </view>
    </view>
    <view :class="'tracking-timeline__node ' + stages.inTransitClass">
      <view class="tracking-timeline__dot"></view>
      <view class="tracking-timeline__line"></view>
      <view class="tracking-timeline__content">
        <text class="tracking-timeline__label">运输中</text>
        <text v-if="stages.inTransitAt" class="tracking-timeline__time">{{
          stages.inTransitAt
        }}</text>
        <text v-else class="tracking-timeline__time tracking-timeline__time--muted">暂无轨迹</text>
      </view>
    </view>
    <view :class="'tracking-timeline__node ' + stages.deliveredClass">
      <view class="tracking-timeline__dot"></view>
      <view class="tracking-timeline__content">
        <text class="tracking-timeline__label">已签收</text>
        <text v-if="stages.deliveredAt" class="tracking-timeline__time">{{
          stages.deliveredAt
        }}</text>
        <text v-else class="tracking-timeline__time tracking-timeline__time--muted">{{
          order.status === 'COMPLETED' ? '已确认收货' : '待签收'
        }}</text>
      </view>
    </view>
    <view v-if="trackingNumber" class="tracking-timeline__meta">
      <text>{{ carrier }} · 单号 {{ trackingNumber }}</text>
    </view>
  </view>
</template>
<script setup>
import { computed } from 'vue'
function fmtTime(iso) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  // 采用北京时间，避免依赖部分微信基础库不支持的 Intl.formatToParts。
  return new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
}
function computeStages(order) {
  const events = order.tracking?.events || []
  const timestamp = (status) => fmtTime(events.find((e) => e.status === status)?.at)
  const shippedAt = timestamp('SHIPPED')
  const inTransitAt = timestamp('IN_TRANSIT')
  const deliveredAt = timestamp('DELIVERED')
  const done = 'tracking-timeline__node--done'
  return {
    shippedAt,
    shippedClass: done,
    inTransitAt,
    inTransitClass: inTransitAt ? done : '',
    deliveredAt,
    deliveredClass: deliveredAt || order.status === 'COMPLETED' ? done : '',
  }
}
function shouldShow(order) {
  return !!order && (['SHIPPED', 'COMPLETED'].includes(order.status) || !!order.tracking)
}

const props = defineProps({ order: Object })
const visible = computed(() => shouldShow(props.order))
const stages = computed(() => computeStages(props.order))
const createdAtText = computed(() => fmtTime(props.order.createdAt))
const trackingNumber = computed(() => props.order.tracking?.trackingNumber)
const carrier = computed(() => props.order.tracking?.carrier)
</script>
<style>
.tracking-timeline {
  padding: 24rpx 32rpx;
  background: var(--surface, #fff);
  border-radius: 16rpx;
  margin: 16rpx 24rpx;
}

.tracking-timeline__title {
  font-family: var(--font-display, serif);
  font-size: 30rpx;
  font-weight: 600;
  color: var(--fg, #1a1a1a);
  margin-bottom: 16rpx;
}

.tracking-timeline__node {
  display: flex;
  align-items: flex-start;
  position: relative;
  padding-bottom: 24rpx;
}

.tracking-timeline__dot {
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  background: var(--muted, #d4d4d4);
  margin-top: 8rpx;
  flex-shrink: 0;
  position: relative;
  z-index: 1;
}

.tracking-timeline__node--done .tracking-timeline__dot {
  background: var(--accent, #db633c);
}

.tracking-timeline__line {
  position: absolute;
  top: 24rpx;
  left: 7rpx;
  width: 2rpx;
  height: calc(100% - 24rpx);
  background: var(--border, #e5e5e5);
  z-index: 0;
}

.tracking-timeline__node--done .tracking-timeline__line {
  background: var(--accent, #db633c);
}

.tracking-timeline__content {
  flex: 1;
  margin-left: 16rpx;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.tracking-timeline__label {
  font-size: 28rpx;
  color: var(--fg, #1a1a1a);
}

.tracking-timeline__node:not(.tracking-timeline__node--done) .tracking-timeline__label {
  color: var(--muted, #9a9a9a);
}

.tracking-timeline__time {
  font-size: 22rpx;
  color: var(--muted, #9a9a9a);
}

.tracking-timeline__time--muted {
  color: var(--muted, #c0c0c0);
}

.tracking-timeline__meta {
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid var(--border, #e5e5e5);
  font-size: 24rpx;
  color: var(--muted, #6b6b6b);
}
</style>
