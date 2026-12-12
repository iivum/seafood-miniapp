import { OrderAPI } from '@/features/order/api'

export const mockPaymentEnabled =
  import.meta.env.DEV || import.meta.env.VITE_MOCK_PAYMENT === 'true'
export const paymentModule = {
  async requestPayment(orderId, amount) {
    // 后端 /pay 仅用于开发环境的订单状态流转，不代表微信收款。
    if (mockPaymentEnabled) {
      const { confirm } = await uni.showModal({
        title: '模拟支付',
        content: `模拟支付 ¥${Number(amount).toFixed(2)}，不会实际扣款。`,
        confirmText: '模拟付款',
        cancelText: '稍后支付',
      })
      if (!confirm) return { status: 'cancelled' }
      await OrderAPI.pay(orderId)
      return { status: 'simulated' }
    }
    return { status: 'unavailable' }
  },
}
