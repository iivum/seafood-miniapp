import { it, expect } from 'vitest'
import { request, tokenStorage } from '@/shared/api/request'
import { authStore } from '@/features/auth/store'
import { refreshAddress } from '@/features/order/checkout'
import cart from '@/pages/cart/cart.vue'

const ok = (data) => ({ statusCode: 200, data })
const expired = { statusCode: 401, data: { code: 'TOKEN_EXPIRED' } }

function delayFirstResponse() {
  let resolve
  const response = new Promise((done) => {
    resolve = done
  })
  uni.request.mockReturnValueOnce(response)
  return resolve
}

it('地址已续期后购物车才收到 401，沿用新凭据重试一次且保留勾选', async () => {
  tokenStorage.setTokens('old', 'r1')
  const vm = { ...cart.data(), ...cart.methods }
  const release = delayFirstResponse()
  uni.request
    .mockResolvedValueOnce(expired)
    .mockResolvedValueOnce(ok({ accessToken: 'new', refreshToken: 'r2' }))
    .mockResolvedValueOnce(ok([{ id: 'addr', isDefault: true }]))
    .mockResolvedValueOnce(ok({ items: [{ productId: 'fish', quantity: 1, selected: true }] }))

  const cartRequest = vm.refreshCart()
  await refreshAddress(vm)
  expect(vm.selectedAddress.id).toBe('addr')
  release(expired)
  await cartRequest

  expect(vm.needsLogin).toBe(false)
  expect(vm.isError).toBe(false)
  expect(vm.selectedItems).toEqual(['fish'])
  const calls = uni.request.mock.calls.map(([options]) => options)
  expect(calls.filter((r) => r.url.endsWith('/auth/refresh'))).toHaveLength(1)
  expect(calls.filter((r) => r.url.endsWith('/cart')).map((r) => r.header.Authorization)).toEqual([
    'Bearer old',
    'Bearer new',
  ])
})

it('重新登录后，旧账号迟到的 401 不得重放下单或清除当前账号', async () => {
  tokenStorage.setTokens('old', 'r1')
  const release = delayFirstResponse()
  const pending = request({ url: '/orders', method: 'POST', needAuth: true })
  tokenStorage.setTokens('other', 'r2')
  release(expired)
  await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(uni.request).toHaveBeenCalledTimes(1)
  expect(tokenStorage.getAccessToken()).toBe('other')
})

it('退出并重新登录后，即便令牌值相同也不接收旧会话的地址', async () => {
  tokenStorage.setTokens('a', 'r')
  const release = delayFirstResponse()
  const pending = request({ url: '/addresses', needAuth: true })
  tokenStorage.clear()
  tokenStorage.setTokens('a', 'r')
  release(ok([{ id: 'old-private-address' }]))
  await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(uni.request).toHaveBeenCalledTimes(1)
})

it('退出立即终止本机会话，迟到的退出响应不清除下一次登录', async () => {
  tokenStorage.setTokens('old', 'r1')
  const release = delayFirstResponse()
  const logout = authStore.logout()
  expect(uni.request.mock.calls[0][0].header.Authorization).toBe('Bearer old')
  const duringLogout = tokenStorage.getAccessToken()
  tokenStorage.setTokens('other', 'r2')
  release(ok(null))
  await logout
  expect(duringLogout).toBeFalsy()
  expect(tokenStorage.getAccessToken()).toBe('other')
})
