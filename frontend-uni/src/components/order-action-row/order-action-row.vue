<template>
  <view class="order-action-row" v-if="actions.length > 0">
    <view
      v-for="(item, index) in actions"
      :key="item.id"
      :class="'order-action-row__btn order-action-row__btn--' + item.variant"
      :data-id="item.id"
      @tap="onTap"
      :hover-class="item.variant === 'disabled' ? '' : 'order-action-row__btn--hover'"
      hover-stay-time="100"
    >
      <text>{{ item.label }}</text>
    </view>
  </view>
</template>
<script setup>
import { computed } from 'vue'
import { mockPaymentEnabled } from '@/modules/payment/payment'
const MAP = {
  PENDING: [
    { id: 'cancelOrder', label: '取消订单', variant: 'secondary' },
    { id: 'pay', label: '模拟付款', variant: 'primary' },
  ],
  PAID: [
    { id: 'remindShip', label: '提醒发货', variant: 'secondary' },
    { id: 'requestRefund', label: '申请退款', variant: 'secondary' },
  ],
  SHIPPED: [
    { id: 'requestRefund', label: '申请退款', variant: 'secondary' },
    { id: 'viewTracking', label: '查看物流', variant: 'secondary' },
    { id: 'confirmReceipt', label: '确认收货', variant: 'primary' },
  ],
  COMPLETED: [
    { id: 'requestRefund', label: '申请退款', variant: 'secondary' },
    { id: 'reorder', label: '再次购买', variant: 'primary' },
  ],
  CANCELLED: [{ id: 'reorder', label: '再次购买', variant: 'primary' }],
  REFUNDING: [{ id: 'refundPending', label: '退款处理中', variant: 'disabled' }],
  REFUNDED: [{ id: 'reorder', label: '再次购买', variant: 'primary' }],
}
function getActionsFor(status) {
  return (MAP[status] || []).filter((action) => action.id !== 'pay' || mockPaymentEnabled)
}

const props = defineProps({ status: String, reminded: Boolean })
const emit = defineEmits(['action'])
const actions = computed(() =>
  getActionsFor(props.status).map((action) =>
    props.reminded && action.id === 'remindShip'
      ? { ...action, label: '已提醒发货', variant: 'disabled' }
      : action,
  ),
)
function onTap(e) {
  const action = actions.value.find((a) => a.id === e.currentTarget.dataset.id)
  if (action && action.variant !== 'disabled') emit('action', action.id)
}
</script>
<style>
.order-action-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 16rpx;
}

.order-action-row__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10rpx 28rpx;
  border-radius: var(--radius-pill, 9999px);
  font-size: 24rpx;
  font-weight: 500;
  line-height: 1.6;
  transition: opacity 0.18s ease;
}

.order-action-row__btn--hover {
  opacity: 0.7;
}

.order-action-row__btn--primary {
  background: var(--accent-strong, #b83300);
  color: var(--surface, #fff);
}

.order-action-row__btn--secondary {
  background: var(--surface, #fff);
  color: var(--fg, #231814);
  box-shadow: inset 0 0 0 1rpx var(--border-strong, #d5cbc8);
}

.order-action-row__btn--danger {
  background: var(--error-soft, #ffe2e4);
  color: var(--error, #b9003d);
}

.order-action-row__btn--disabled {
  background: var(--muted, #6b615d);
  color: var(--surface, #fff);
  opacity: 0.5;
}
</style>
