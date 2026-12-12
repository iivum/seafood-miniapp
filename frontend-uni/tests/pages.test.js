import { it, expect, vi } from 'vitest'
import { parse, compileTemplate } from '@vue/compiler-sfc'
import { readFileSync } from 'node:fs'
import routes from '../src/pages.json'
import native from '../../frontend/app.json'
import orderDetail from '@/pages-sub/order/order-detail/order-detail.vue'
import { refreshAddress, quote } from '@/features/order/checkout'
import cart from '@/pages/cart/cart.vue'
import { CartStore } from '@/features/cart/store'
import login from '@/pages-sub/user/login/login.vue'
import confirm from '@/pages-sub/order/order-confirm/order-confirm.vue'
import addresses from '@/pages-sub/user/address/address-list.vue'
import detail from '@/pages-sub/product/product-detail/product-detail.vue'
import { recommendationModule } from '@/modules/recommendation/recommendation'
import { ProductListModule } from '@/modules/productList/productList'
import { authStore } from '@/features/auth/store'
import { request, tokenStorage } from '@/shared/api/request'

const pages = import.meta.glob('../src/pages*/**/*.vue', { eager: true, import: 'default' })
const paths = routes.pages
  .map((p) => p.path)
  .concat(routes.subPackages.flatMap((group) => group.pages.map((p) => group.root + '/' + p.path)))
it('保留所有原生路由、分包及底部导航', () => {
  expect(paths).toEqual(
    native.pages.concat(
      native.subpackages.flatMap((group) => group.pages.map((p) => group.root + '/' + p)),
    ),
  )
  expect(routes.tabBar.list.map((p) => p.pagePath)).toEqual(
    native.tabBar.list.map((p) => p.pagePath),
  )
})
for (const path of paths) {
  it(path + ' 模板中每个变量和事件都有定义', () => {
    const page = pages['../src/' + path + '.vue']
    const template = parse(readFileSync('src/' + path + '.vue', 'utf8')).descriptor.template
    const { code, errors } = compileTemplate({ source: template.content, filename: path, id: path })
    expect(errors).toEqual([])
    const scope = { ...page.data(), ...page.methods, ...page.computed }
    const refs = Array.from(code.matchAll(/_ctx\.(\w+)/g), (match) => match[1])
    expect(refs.filter((name) => !(name in scope))).toEqual([])
  })
}
function instance(page) {
  return { ...page.data(), ...page.methods }
}
const ok = (data) => ({ statusCode: 200, data })
const unauthorized = (code) => ({ statusCode: 401, data: { code } })

it('开发者登录和测试手机号都不触发微信授权，连点只提交一次', async () => {
  const page = instance(login)
  page.handleLoginSuccess = vi.fn()
  uni.request
    .mockResolvedValueOnce(ok({ accessToken: 'a', refreshToken: 'r', user: { id: 'dev' } }))
    .mockResolvedValueOnce(ok({ id: 'dev', phone: '13800000001' }))
  await Promise.all([page.onDevLogin(), page.onDevLogin()])
  expect(page.step).toBe(2)
  expect(page.testLogin).toBe(true)
  expect(uni.login).not.toHaveBeenCalled()
  await page.onGetPhoneNumber({ detail: { code: 'wx-code' } })
  await Promise.all([page.onDevBindPhone(), page.onDevBindPhone()])
  expect(uni.request).toHaveBeenCalledTimes(2)
  expect(uni.request.mock.calls[1][0]).toMatchObject({
    method: 'POST',
    url: expect.stringMatching(/\/users\/me\/phone$/),
    data: { code: expect.stringMatching(/^dev-/) },
    header: { Authorization: 'Bearer a' },
  })
  expect(uni.getStorageSync('userInfo').phone).toBe('13800000001')
  expect(page.handleLoginSuccess).toHaveBeenCalledTimes(1)
})
it('普通微信用户可拒绝绑定，授权后只提交一次手机号凭证', async () => {
  const page = instance(login)
  page.devMode = false
  page.handleLoginSuccess = vi.fn()
  login.onLoad.call(page, { redirect: '%invalid' })
  expect(page.redirect).toBe('/pages/index/index')
  await page.onDevLogin()
  await page.onDevBindPhone()
  page.onGetPhoneNumber({ detail: { errMsg: '用户取消授权' } })
  expect(uni.request).not.toHaveBeenCalled()
  tokenStorage.setTokens('a', 'r')
  uni.request.mockResolvedValueOnce(ok({ phone: '13800000002' }))
  const detail = { code: 'wx-code' }
  const binding = page.onGetPhoneNumber({ detail })
  page.onGetPhoneNumber({ detail })
  page.onSkipPhoneBind()
  await binding
  expect(uni.request).toHaveBeenCalledTimes(1)
  expect(uni.request.mock.calls[0][0]).toMatchObject({ method: 'POST', data: detail })
  expect(page.handleLoginSuccess).toHaveBeenCalledTimes(1)
})
it('清空购物车收到 204 后仍能读取购物车数量和明细', async () => {
  tokenStorage.setTokens('a', 'r')
  const cart = new CartStore()
  uni.request.mockResolvedValueOnce(ok({ items: [{ productId: 'a' }], totalQuantity: 1 }))
  await cart.refresh()
  uni.request.mockResolvedValueOnce({ statusCode: 204 })
  await cart.clear()
  expect(cart.getItemCount()).toBe(0)
  expect(cart.getState().cart.items).toEqual([])
})

it('资料请求失败仍可带令牌获取地址', async () => {
  uni.request
    .mockResolvedValueOnce(ok({ accessToken: 'a', refreshToken: 'r' }))
    .mockResolvedValueOnce({ statusCode: 503 })
    .mockResolvedValueOnce(ok([]))
  await authStore.loginWithCode('test')
  await request({ url: '/addresses', needAuth: true })
  expect(uni.request.mock.calls[2][0].header.Authorization).toBe('Bearer a')
})
it('收藏和地址并发过期共用刷新，之后均使用新令牌', async () => {
  tokenStorage.setTokens('a', 'r')
  uni.request.mockImplementation(async ({ url, header }) => {
    if (url.endsWith('/auth/refresh')) return ok({ accessToken: 'b', refreshToken: 'r2' })
    return header.Authorization === 'Bearer b' ? ok([]) : unauthorized('TOKEN_EXPIRED')
  })
  await Promise.all(['/favorites', '/addresses'].map((url) => request({ url, needAuth: true })))
  expect(uni.request.mock.calls.filter(([r]) => r.url.endsWith('/auth/refresh'))).toHaveLength(1)
  expect(uni.request.mock.calls.slice(-2).map(([r]) => r.header.Authorization)).toEqual([
    'Bearer b',
    'Bearer b',
  ])
})
it('失效刷新凭据不触发微信静默登录', async () => {
  tokenStorage.setTokens('a', 'r')
  uni.request
    .mockResolvedValueOnce(unauthorized('TOKEN_EXPIRED'))
    .mockResolvedValueOnce(unauthorized('TOKEN_REUSED'))
  await expect(request({ url: '/addresses', needAuth: true })).rejects.toMatchObject({
    code: 'TOKEN_REUSED',
  })
  expect(uni.login).not.toHaveBeenCalled()
  expect(tokenStorage.getAccessToken()).toBeFalsy()
})
it('只结算勾选商品，沿用已选地址，重复点击只创建一次', async () => {
  tokenStorage.setTokens('a', 'r')
  const c = instance(cart)
  c.renderCart({
    items: ['a', 'b'].map((productId) => ({
      productId,
      quantity: 2,
      unitPrice: 50,
      selected: true,
    })),
  })
  c.onItemCheckTap({ currentTarget: { dataset: { id: 'a' } } })
  c.selectedAddress = { id: 'addr' }
  const vm = instance(confirm)
  vm.initiatePayment = vi.fn()
  const channel = {
    on: (key, cb) => {
      channel[key] = cb
    },
    emit: (key, payload) => channel[key](payload),
  }
  vm.getOpenerEventChannel = () => channel
  confirm.onLoad.call(vm, { source: 'selection' })
  uni.navigateTo.mockImplementation(({ success }) => success({ eventChannel: channel }))
  c.onCheckout()
  expect(vm.selectedAddress.id).toBe('addr')
  expect(vm.subtotal).toBe(100)
  expect(vm.orderTotal).toBe(90)
  expect(vm.itemCount).toBe(2)
  expect(c.totalPrice).toBe('90.00')
  vm.remark = '  到门口打电话  '
  vm.onSelectShipping('SF')
  expect(vm.orderTotal).toBe(102)
  uni.request.mockResolvedValueOnce(ok({ id: 'order1', totalAmount: 102 }))
  await Promise.all([vm.onSubmitOrder(), vm.onSubmitOrder()])
  expect(uni.request.mock.calls.map(([r]) => r.url.split('/api')[1])).toEqual(['/orders'])
  expect(uni.request.mock.calls[0][0].data).toEqual({
    addressId: 'addr',
    remark: '到门口打电话',
    shippingMethod: 'SF',
    fromCart: true,
    items: [{ productId: 'b', quantity: 2 }],
  })
  expect(vm.initiatePayment).toHaveBeenCalledTimes(1)
})
it('立即购买不清购物车', async () => {
  const vm = instance(confirm)
  tokenStorage.setTokens('a', 'r')
  vm.initiatePayment = vi.fn()
  const items = [{ productId: 'p', quantity: 1 }]
  Object.assign(vm, { directBuyItems: items, selectedAddress: { id: 'addr' } })
  vm.setPreview([{ id: 'p', quantity: 1, price: 12 }])
  uni.request.mockResolvedValueOnce(ok({ id: 'order1' }))
  await vm.onSubmitOrder()
  expect(uni.request).toHaveBeenCalledTimes(1)
  expect(uni.request.mock.calls[0][0].data.items).toEqual(items)
  expect(uni.request.mock.calls[0][0].data.fromCart).toBe(false)
})
it('切换地址后回传到确认页', () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(confirm)
  const picker = instance(addresses)
  picker.selectMode = true
  uni.navigateTo.mockImplementation(({ events }) => {
    picker.getOpenerEventChannel = () => ({ emit: (key, value) => events[key](value) })
  })
  vm.selectAddress()
  picker.onSelectAddress({ currentTarget: { dataset: { address: { id: 'second' } } } })
  expect(vm.selectedAddress.id).toBe('second')
})
it('推荐按商品去重并排除当前商品', async () => {
  const p = instance(detail)
  const spy = vi
    .spyOn(recommendationModule, 'getProductRecommendations')
    .mockResolvedValue([{ products: [{ id: 'a' }, { id: 'b' }] }, { products: [{ id: 'b' }] }])
  await p.fetchRecommendations({ id: 'a' })
  expect(p.recommendations).toEqual([{ id: 'b' }])
  expect(p.isLoadingRecommendations).toBe(false)
  spy.mockRestore()
})
it('快速切换分类时较慢的旧请求不会覆盖新分类', async () => {
  const list = new ProductListModule()
  let finish
  uni.request
    .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    .mockResolvedValueOnce(ok({ content: [{ id: 'new' }] }))
  const previous = list.loadProducts({ category: '鱼类' })
  await list.loadProducts({ category: '贝类' })
  finish(ok({ content: [{ id: 'old' }] }))
  await previous
  expect(list.state.products).toEqual([{ id: 'new' }])
})
it('商品搜索覆盖后续分页，过滤无关名称', async () => {
  uni.request
    .mockResolvedValueOnce(ok({ content: [{ name: '鱼' }], totalPages: 2 }))
    .mockResolvedValueOnce(ok({ content: [{ name: '龙虾' }], totalPages: 2 }))
  const list = new ProductListModule()
  await list.loadProducts({ keyword: '虾' })
  expect(list.state.products).toEqual([{ name: '龙虾' }])
})
it('删除地址使用页面选中的地址 ID', async () => {
  const picker = instance(addresses)
  picker.loadAddresses = vi.fn()
  uni.showModal.mockImplementationOnce(({ success }) => success({ confirm: true }))
  uni.request.mockResolvedValueOnce(ok([]))
  picker.onDeleteAddress({ currentTarget: { dataset: { address: { id: 'selected' } } } })
  expect(uni.request.mock.calls[0][0]).toMatchObject({
    method: 'DELETE',
    url: expect.stringMatching(/addresses\/selected$/),
  })
})
it('刷新期间切换用户，旧请求不会以新身份重放', async () => {
  tokenStorage.setTokens('old', 'refresh1')
  uni.request
    .mockResolvedValueOnce(unauthorized('TOKEN_EXPIRED'))
    .mockImplementationOnce(async () => {
      tokenStorage.setTokens('someoneElse', 'otherRefresh')
      return ok({ accessToken: 'stale', refreshToken: 'staleRefresh' })
    })
  await expect(request({ url: '/orders', method: 'POST', needAuth: true })).rejects.toMatchObject({
    code: 'SESSION_CHANGED',
  })
  expect(tokenStorage.getAccessToken()).toBe('someoneElse')
  expect(uni.request).toHaveBeenCalledTimes(2)
})
it('下架商品不计入全选和合计', () => {
  const c = instance(cart)
  c.renderCart({
    items: [
      { productId: 'gone', available: false, selected: true, quantity: 1, unitPrice: 60 },
      { productId: 'ok', available: true, selected: false, quantity: 1, unitPrice: 10 },
    ],
  })
  c.onSelectAllTap()
  expect(c.selectedItems).toEqual(['ok'])
  expect(c.totalPrice).toBe('10.00')
})

it.each(['成功', '取消', '请求失败'])('模拟支付%s后查看同一张订单，不重复建单', async (mode) => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(confirm)
  vm.selectedAddress = { id: 'addr' }
  vm.setPreview([{ id: 'a', quantity: 1, price: 12 }])
  uni.request.mockResolvedValueOnce(ok({ id: 'o1', totalAmount: 12.5 }))
  uni.showModal.mockResolvedValueOnce({ confirm: mode !== '取消' })
  if (mode === '成功') uni.request.mockResolvedValueOnce(ok({ status: 'PAID' }))
  if (mode === '请求失败') uni.request.mockResolvedValueOnce({ statusCode: 503 })
  await vm.onSubmitOrder()
  expect(uni.showModal.mock.calls[0][0].content).toContain('¥12.50')
  expect(uni.redirectTo).toHaveBeenCalledWith(
    expect.objectContaining({ url: '/pages-sub/order/order-detail/order-detail?id=o1' }),
  )
  await vm.onSubmitOrder()
  expect(uni.showModal).toHaveBeenCalledTimes(1)
  expect(uni.request.mock.calls.map(([r]) => r.url.split('/api')[1])).toEqual(
    mode === '取消' ? ['/orders'] : ['/orders', '/orders/o1/pay'],
  )
})
it('地址失效不自动换成其他收件人，未选地址不提交', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(confirm)
  vm.selectedAddress = { id: 'old' }
  vm.setPreview([{ id: 'a', quantity: 1, price: 15 }])
  uni.request.mockResolvedValueOnce(ok([{ id: 'b', isDefault: true }]))
  await refreshAddress(vm)
  expect(vm.selectedAddress).toBeNull()
  await vm.onSubmitOrder()
  expect(uni.navigateTo).toHaveBeenCalled()
  expect(uni.request).toHaveBeenCalledTimes(1)
})
it('订单详情重试、再次付款与快照展示', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(orderDetail)
  vm.orderId = 'o1'
  const order = {
    id: 'o1',
    status: 'PENDING',
    shippingMethod: 'ZTO',
    shippingAddress: { province: '福建', city: '厦门', detail: '海滨路' },
    items: [{ quantity: 3 }],
    totalAmount: 54,
  }
  uni.request.mockResolvedValueOnce({ statusCode: 404 }).mockResolvedValueOnce(ok(order))
  await vm.onRetry()
  expect(vm.isLoading).toBe(false)
  expect(vm.isError).toBe(true)
  await vm.onRetry()
  expect(orderDetail.computed.addressText.call(vm)).toBe('福建 厦门 海滨路')
  expect(orderDetail.computed.shippingLabel.call(vm)).toBe('中通快递')
  expect(orderDetail.computed.itemCount.call(vm)).toBe(3)
  uni.showModal.mockResolvedValueOnce({ confirm: true })
  uni.request.mockResolvedValueOnce(ok({})).mockResolvedValueOnce(ok({ ...order, status: 'PAID' }))
  await Promise.all([vm.onActionTap('pay'), vm.onActionTap('pay')])
  expect(uni.showModal).toHaveBeenCalledTimes(1)
  expect(uni.showModal.mock.calls[0][0].content).toContain('¥54.00')
  expect(vm.order.status).toBe('PAID')
})
it('运费不计入满减门槛', () => {
  expect(quote([{ price: 99.99, quantity: 1 }], 'ZTO')).toMatchObject({
    discount: 0,
    orderTotal: 107.99,
  })
})
it('建单超时引导先查订单，不发起支付', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(confirm)
  vm.selectedAddress = { id: 'addr' }
  vm.setPreview([{ id: 'p', quantity: 1, price: 12 }])
  uni.request.mockRejectedValueOnce(new Error('timeout'))
  uni.showModal.mockResolvedValueOnce({ confirm: true })
  await vm.onSubmitOrder()
  expect(uni.request).toHaveBeenCalledTimes(1)
  expect(uni.redirectTo).toHaveBeenCalledWith({ url: '/pages-sub/order/order-list/order-list' })
  expect(vm.isCreating).toBe(false)
})
it('订单取消需确认，取消原因随查询参数提交，随后刷新详情', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(orderDetail)
  vm.orderId = 'o1'
  vm.order = { id: 'o1', status: 'PENDING', items: [] }
  uni.showModal.mockResolvedValueOnce({ confirm: false }).mockResolvedValueOnce({ confirm: true })
  await vm.onActionTap('cancelOrder')
  expect(uni.request).not.toHaveBeenCalled()
  const result = { ...vm.order, status: 'CANCELLED', estimatedDelivery: '2026-01-01T00:00:00Z' }
  uni.request.mockResolvedValueOnce(ok(result)).mockResolvedValueOnce(ok(result))
  await vm.onActionTap('cancelOrder')
  expect(uni.request.mock.calls[0][0].url).toMatch(/orders\/o1\/cancel\?reason=user$/)
  expect(vm.statusBanner.estimatedText).toBeNull()
  expect(vm.order.status).toBe('CANCELLED')
})
it('购物车退出登录时忽略上个账号的迟到响应，不反复跳登录页', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(cart)
  let resolve
  uni.request
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    .mockResolvedValueOnce(ok([]))
  cart.onShow.call(vm)
  tokenStorage.clear()
  cart.onShow.call(vm)
  resolve(ok({ items: [{ productId: 'private', quantity: 1, selected: true }] }))
  await new Promise((done) => setTimeout(done, 0))
  expect(vm.cartItems).toEqual([])
  expect(vm.needsLogin).toBe(true)
  expect(uni.navigateTo).not.toHaveBeenCalled()
  vm.goLogin()
  expect(uni.navigateTo).toHaveBeenCalledTimes(1)
})

it('后台上传的相对路径可在商品和购物车加载，详情主图排首位并去重', async () => {
  const path = '/api/static/uploads/2026/12/fish.png'
  const external = 'https://cdn.example.com/second.png'
  uni.request.mockResolvedValueOnce(ok({ imageUrl: path, imageUrls: [path, external] }))
  const product = await request({ url: '/products/fish' })
  const absolute = uni.request.mock.calls[0][0].url.replace('/products/fish', path.slice(4))
  expect(detail.computed.gallery.call({ product })).toEqual([absolute, external])
  uni.request.mockResolvedValueOnce(
    ok({ items: [{ imageUrl: path }, { imageUrl: '/static/local.png' }] }),
  )
  const cart = await request({ url: '/cart' })
  expect(cart.items.map((row) => row.imageUrl)).toEqual([absolute, '/static/local.png'])
})

it('填写退款原因并显示后台审核结果，空白和取消不提交', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(orderDetail)
  vm.orderId = 'o1'
  vm.order = { id: 'o1', status: 'PAID', totalAmount: 102, items: [] }
  uni.showModal
    .mockResolvedValueOnce({ confirm: false })
    .mockResolvedValueOnce({ confirm: true, content: '   ' })
    .mockResolvedValueOnce({ confirm: true, content: '  临时出差  ' })
  await vm.onActionTap('requestRefund')
  await vm.onActionTap('requestRefund')
  expect(uni.request).not.toHaveBeenCalled()
  const latestRefund = { status: 'REJECTED', rejectReason: '请核对配送安排', amount: 102 }
  uni.request.mockResolvedValueOnce(ok({})).mockResolvedValueOnce(ok({ ...vm.order, latestRefund }))
  await vm.onActionTap('requestRefund')
  expect(uni.request.mock.calls[0][0].data).toEqual({ amount: 102, reason: '临时出差' })
  expect(orderDetail.computed.refundLabel.call(vm)).toBe('退款申请已拒绝')
  expect(vm.order.latestRefund.rejectReason).toBe('请核对配送安排')
})

it('发货提醒后重新读取详情，已有提醒时不再重复发起', async () => {
  tokenStorage.setTokens('a', 'r')
  const vm = instance(orderDetail)
  vm.orderId = 'o1'
  vm.order = { id: 'o1', status: 'PAID', items: [] }
  uni.request
    .mockResolvedValueOnce({ statusCode: 204 })
    .mockResolvedValueOnce(ok({ ...vm.order, shipReminderAt: '2026-12-12T10:00:00Z' }))
  await vm.onActionTap('remindShip')
  await vm.onActionTap('remindShip')
  expect(uni.request).toHaveBeenCalledTimes(2)
  expect(uni.request.mock.calls[0][0].url).toMatch(/orders\/o1\/remind-ship$/)
})
