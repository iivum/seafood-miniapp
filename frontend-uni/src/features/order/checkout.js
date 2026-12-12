import { get } from '@/shared/api/request'
import { roundYuan } from '@/utils/money'

export const shippingOptions = [
  { code: 'FREE', name: '免运费', fee: 0 },
  { code: 'SF', name: '顺丰速运', fee: 12 },
  { code: 'ZTO', name: '中通快递', fee: 8 },
]

// 确认页和购物车共用预估规则，建单后以服务端金额为准。
export function quote(items, method = 'FREE') {
  const subtotal = roundYuan(items.reduce((sum, item) => sum + item.price * item.quantity, 0))
  const shippingFee = shippingOptions.find((option) => option.code === method)?.fee ?? 0
  const discount = subtotal >= 100 ? 10 : 0
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0)
  return {
    subtotal,
    shippingFee,
    discount,
    itemCount,
    orderTotal: roundYuan(subtotal + shippingFee - discount),
  }
}

export function cartLines(items) {
  return items.map((item) => ({
    id: item.productId,
    name: item.productName || item.name || item.productId,
    price: item.unitPrice ?? item.price ?? 0,
    quantity: item.quantity,
    imageUrl: item.imageUrl || '',
    available: item.available !== false,
  }))
}

export async function refreshAddress(page) {
  const selected = page.selectedAddress
  const token = uni.getStorageSync('accessToken')
  if (!token) return
  const seq = (page.addressRequest = (page.addressRequest || 0) + 1)
  try {
    const addresses = await get('/addresses', { needAuth: true })
    if (
      seq !== page.addressRequest ||
      page.selectedAddress !== selected ||
      !uni.getStorageSync('accessToken')
    )
      return
    // 已选地址失效后请用户重新选择，不能静默更换收件人。
    page.selectedAddress =
      addresses.find((a) => (selected ? a.id === selected.id : a.isDefault)) || null
    if (selected && !page.selectedAddress)
      uni.showToast({ title: '原地址已失效，请重新选择', icon: 'none' })
  } catch {
    if (seq === page.addressRequest && !selected)
      uni.showToast({ title: '地址加载失败，请手动选择', icon: 'none' })
  }
}

export function chooseAddress(page) {
  uni.navigateTo({
    url:
      '/pages-sub/user/address/address-list?selectMode=true&selectedId=' +
      encodeURIComponent(page.selectedAddress?.id || ''),
    events: {
      selectAddress(address) {
        page.selectedAddress = address
      },
      addressesChanged(addresses) {
        const id = page.selectedAddress?.id
        if (id) page.selectedAddress = addresses.find((a) => a.id === id) || null
      },
    },
  })
}
