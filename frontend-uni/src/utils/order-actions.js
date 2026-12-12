import { formatYuan } from '@/utils/money'
import { paymentModule } from '@/modules/payment/payment'
import { OrderAPI } from '@/features/order/api'
import { orderStore } from '@/features/order/store'
import { cartStore } from '@/features/cart/store'

async function confirmAction(title, content) {
  const res = await uni.showModal({ title, content })
  return res.confirm
}
async function handleRebuy(orderId) {
  uni.showLoading({ title: '加入购物车...', mask: true })
  try {
    const items = await OrderAPI.rebuy(orderId)
    if (items && items.length) {
      for (const it of items) {
        await cartStore.addItem(it.productId, it.quantity)
      }
    }
    uni.hideLoading()
    uni.showToast({ title: `已加入 ${items.length} 种商品`, icon: 'success' })
    setTimeout(() => {
      uni.switchTab({ url: '/pages/cart/cart' })
    }, 800)
  } catch (err) {
    uni.hideLoading()
    uni.showToast({ title: (err && err.message) || '加入购物车失败', icon: 'none' })
  }
}
async function dispatchOrderAction(action, order, refresh) {
  const orderId = order && order.id
  try {
    switch (action) {
      case 'pay':
        const { status } = await paymentModule.requestPayment(orderId, order.totalAmount)
        uni.showToast({
          title:
            status === 'simulated'
              ? '模拟支付完成'
              : status === 'cancelled'
                ? '已取消支付'
                : '暂未接入微信支付',
          icon: 'none',
        })
        break
      case 'cancelOrder':
        if (!(await confirmAction('确认取消订单', '订单取消后无法恢复，确定取消吗？'))) return
        await orderStore.cancel(orderId, 'user')
        uni.showToast({ title: '订单已取消', icon: 'success' })
        break
      case 'remindShip':
        if (order.shipReminderAt) return
        await OrderAPI.remindShip(orderId)
        uni.showToast({ title: '已提醒商家发货', icon: 'success' })
        break
      case 'reorder':
        await handleRebuy(orderId)
        return
      case 'confirmReceipt':
        if (!(await confirmAction('确认收货', '请确认已收到商品并检查海鲜鲜度。'))) return
        await OrderAPI.confirmReceive(orderId)
        uni.showToast({ title: '已确认收货', icon: 'success' })
        break
      case 'requestRefund': {
        const result = await uni.showModal({
          title: '申请全额退款 ¥' + formatYuan(order.totalAmount),
          editable: true,
          placeholderText: '请填写退款原因（最多 200 字）',
          confirmText: '提交申请',
        })
        if (!result.confirm) return
        const reason = result.content?.trim()
        if (!reason || reason.length > 200) {
          uni.showToast({
            title: reason ? '退款原因不超过 200 字' : '请填写退款原因',
            icon: 'none',
          })
          return
        }
        await orderStore.requestRefund(order.id, order.totalAmount, reason)
        uni.showToast({ title: '退款申请已提交', icon: 'success' })
        break
      }
      default:
        uni.showToast({ title: '未知操作', icon: 'none' })
    }
    await refresh()
  } catch (err) {
    const status = err && (err.statusCode || err.status)
    if (status === 409) {
      uni.showToast({ title: '订单状态已变更', icon: 'none' })
      await refresh()
    } else if (status === 403 || status === 404) {
      uni.showToast({ title: '订单不存在或无权限', icon: 'none' })
    } else {
      const msg = (err && err.message) || '操作失败'
      uni.showToast({ title: msg, icon: 'none' })
    }
  }
}
export { dispatchOrderAction }
