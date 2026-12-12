<template>
  <view class="loading" role="status">{{ message }}</view>
</template>
<script setup>
defineProps({ message: { type: String, default: '加载中…' } })
</script>
<style>
.loading {
  text-align: center;
  padding: 32rpx;
  color: var(--muted, #756860);
  font-size: 26rpx;
}
</style>
