// 只替换 uni 平台调用。登录、购物车、确认页、模拟支付和详情走实际的业务代码及本机 API。
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { expect, it } from 'vitest'
import cartPage from '@/pages/cart/cart.vue'
import login from '@/pages-sub/user/login/login.vue'
import confirm from '@/pages-sub/order/order-confirm/order-confirm.vue'
import { authStore } from '@/features/auth/store'
import { cartStore as cart } from '@/features/cart/store'
import { orderStore } from '@/features/order/store'
import { OrderAPI } from '@/features/order/api'
import { ProductAPI } from '@/features/product/api'
import { refreshAddress } from '@/features/order/checkout'
import { del, post, tokenStorage } from '@/shared/api/request'

const base = 'http://127.0.0.1:' + Number(process.env.SEAFOOD_SMOKE_PORT) + '/api'

async function transport({ url, method, data, header, timeout }) {
  if (!url.startsWith(base + '/')) throw new Error('只允许联调本机接口')
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) {
    throw new Error('联调请求不属于小程序支持的方法')
  }
  const target = new URL(url)
  if (method === 'GET' && data) {
    for (const [key, value] of Object.entries(data)) target.searchParams.set(key, value)
  }
  const response = await fetch(target, {
    method,
    headers: { 'Content-Type': 'application/json', ...header },
    body: method === 'GET' ? undefined : JSON.stringify(data),
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  })
  const text = await response.text()
  return { statusCode: response.status, data: text ? JSON.parse(text) : undefined }
}

async function adminSession() {
  const login = await fetch(base + '/admin/auth/cookie-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    body: JSON.stringify({
      username: process.env.ADMIN_BOOTSTRAP_USERNAME || 'admin',
      password: process.env.ADMIN_BOOTSTRAP_PASSWORD,
    }),
  })
  if (!login.ok) throw new Error('后台测试登录失败 ' + login.status)
  const cookie = login.headers
    .getSetCookie()
    .find((s) => s.startsWith('seafood_admin_token='))
    .split(';')[0]
  const csrf = await fetch(base + '/admin/auth/csrf', { headers: { cookie }, redirect: 'error' })
  const { csrfToken } = await csrf.json()
  return async (path, body) => {
    const res = await fetch(base + '/admin' + path, {
      method: 'POST',
      headers: { cookie, 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
    })
    if (!res.ok) throw new Error(path + ' 接口异常 ' + res.status)
    if (res.status !== 204) return res.json()
  }
}

it('真实后端联调 · 勾选结算、直接购买、模拟付款、发货与退款', async () => {
  uni.request.mockImplementation(transport)
  const admin = await adminSession()
  const run = randomUUID().slice(0, 8)
  const makeProduct = (name) =>
    admin('/products', { name: name + run, price: 50, stock: 10, category: '鱼类' })
  try {
    const fish = await makeProduct('联调黄鱼')
    const other = await makeProduct('联调鲈鱼')
    const account = { ...login.data(), ...login.methods, handleLoginSuccess: () => {} }
    await account.onDevLogin()
    expect(account.step).toBe(2)
    await account.onDevBindPhone()
    expect(authStore.getState().user?.phone).toMatch(/^138[0-9]{8}$/)
    expect(uni.login).not.toHaveBeenCalled()
    const [address] = await post(
      '/addresses',
      {
        name: '联调顾客',
        phone: '13800000001',
        province: '福建省',
        city: '厦门市',
        district: '思明区',
        detailAddress: '联调路 1 号',
        isDefault: true,
      },
      { needAuth: true },
    )
    await cart.addItem(fish.id, 1)
    await cart.updateItem(fish.id, 2)
    await cart.addItem(other.id, 1)
    // 只模拟访问令牌到期的首次响应，续期与重试都请求真实后端。
    const previousToken = tokenStorage.getRefreshToken()
    uni.request.mockResolvedValueOnce({ statusCode: 401, data: { code: 'TOKEN_EXPIRED' } })
    const basket = { ...cartPage.data(), ...cartPage.methods }
    await basket.refreshCart()
    expect(basket.cartItems).toHaveLength(2)
    const rotatedToken = tokenStorage.getRefreshToken()
    expect(Boolean(previousToken && rotatedToken && previousToken !== rotatedToken)).toBe(true)
    await refreshAddress(basket)
    basket.onItemCheckTap({ currentTarget: { dataset: { id: other.id } } })
    // 刷新后保留本地勾选，通过页面事件将选中商品和地址传给确认页。
    await basket.refreshCart()
    expect(basket.selectedItems).toEqual([fish.id])
    const channel = new EventEmitter()
    const page = { ...confirm.data(), ...confirm.methods, getOpenerEventChannel: () => channel }
    uni.navigateTo.mockImplementationOnce(({ url, success }) => {
      const options = Object.fromEntries(new URL(url, 'http://localhost').searchParams)
      expect(options.source).toBe('selection')
      confirm.onLoad.call(page, options)
      success({ eventChannel: channel })
    })
    basket.onCheckout()
    expect(page.selectedAddress?.id).toBe(address.id)
    expect(page.cartItems.map((item) => item.id)).toEqual([fish.id])
    page.onSelectShipping('SF')
    expect(page.orderTotal).toBe(102)
    page.remark = '  到门口请联系  '
    uni.showModal.mockResolvedValueOnce({ confirm: true })
    await Promise.all([page.onSubmitOrder(), page.onSubmitOrder()])
    expect(page.order?.totalAmount).toBe(102)
    const id = page.order.id
    expect((await cart.refresh()).items.map((row) => row.productId)).toEqual([other.id])
    expect((await orderStore.refresh()).map((row) => row.id)).toEqual([id])
    expect((await orderStore.loadById(id)).status).toBe('PAID')
    expect((await ProductAPI.getById(fish.id)).stock).toBe(8)
    await OrderAPI.remindShip(id)
    expect((await orderStore.loadById(id)).shipReminderAt).toBeTruthy()
    await admin('/orders/' + id + '/ship', { carrier: '顺丰', trackingNumber: 'SF' + run })
    expect((await orderStore.loadById(id)).tracking.trackingNumber).toBe('SF' + run)
    await OrderAPI.confirmReceive(id)

    const direct = { ...confirm.data(), ...confirm.methods }
    await refreshAddress(direct)
    await direct.loadPreview({
      source: 'direct_buy',
      items: JSON.stringify([{ productId: other.id, quantity: 1 }]),
    })
    uni.showModal.mockResolvedValueOnce({ confirm: false })
    await direct.onSubmitOrder()
    expect(direct.order.status).toBe('PENDING')
    expect((await cart.refresh()).items.map((row) => row.productId)).toEqual([other.id])
    await orderStore.cancel(direct.order.id, 'user')
    expect((await ProductAPI.getById(other.id)).stock).toBe(10)
    await del('/addresses/' + address.id, { needAuth: true })
    const snapshot = await orderStore.loadById(id)
    expect(snapshot.status).toBe('COMPLETED')
    expect(snapshot.shippingAddress.detail).toBe('联调路 1 号')
    expect(snapshot.remark).toBe('到门口请联系')
    await orderStore.requestRefund(id, snapshot.totalAmount, '申请售后')
    const current = await orderStore.loadById(id)
    expect(current.status).toBe('REFUNDING')
    await admin('/refunds/' + current.refundId + '/reject', { reason: '请补充凭证' })
    const rejected = await orderStore.loadById(id)
    expect(rejected.status).toBe('COMPLETED')
    expect(rejected.latestRefund.rejectReason).toBe('请补充凭证')
    await cart.clear()
    expect(cart.getItemCount()).toBe(0)
    expect((await cart.refresh()).items).toEqual([])
  } finally {
    await admin('/auth/logout')
  }
})
