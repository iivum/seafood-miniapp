<template>
  <view class="empty">
    <text :class="'van-icon van-icon-' + icon + ' empty__icon'" style="font-size: 48px"></text>
    <view class="empty__message">{{ message || description || '暂无数据' }}</view>
    <button v-if="retryable" class="empty__retry btn" @tap="onRetry">{{ retryText }}</button>
  </view>
</template>
<script setup>
defineOptions({ options: { addGlobalClass: true } })
defineProps({
  message: String,
  description: String,
  retryable: Boolean,
  icon: { type: String, default: 'search' },
  retryText: { type: String, default: '重试' },
})
const emit = defineEmits(['retry'])
function onRetry() {
  emit('retry')
}
</script>
<style>
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64rpx 32rpx;
  color: var(--muted, #6b615d);
  text-align: center;
  background: transparent;
}

.empty__icon {
  width: 120rpx;
  height: 120rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 72rpx;
  line-height: 1;
  margin-bottom: 24rpx;
  background: var(--accent-soft, #ffe7d9);
  color: var(--accent-strong, #b83300);
  border-radius: var(--radius-pill, 9999px);
  font-family: var(--font-display, 'Source Serif Pro', Georgia, serif);
}

.empty__message {
  font-family: var(--font-display, 'Source Serif Pro', Georgia, serif);
  font-size: 32rpx;
  line-height: 1.4;
  font-weight: 400;
  letter-spacing: 0.4rpx;
  color: var(--fg, #231814);
  margin-bottom: 32rpx;
}

.empty__retry {
  background: var(--accent, #db633c);
  color: var(--surface, #fff);
  border-radius: var(--radius-pill, 9999px);
  padding: 16rpx 48rpx;
  font-size: 28rpx;
  border: none;
  line-height: 1.4;
  font-family: var(--font-body, -apple-system, sans-serif);
  font-weight: 600;
  box-shadow: 0 6rpx 20rpx var(--shadow-sm, rgba(35, 24, 20, 0.05));
}

.empty__retry::after {
  border: none;
}
</style>
