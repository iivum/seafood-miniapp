const baseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api').replace(
  /\/+$/,
  '',
)
// 小程序没有后端同源根路径。只补全后台上传的相对地址，保留 CDN 和本地静态资源。
function resolveImage(url: unknown) {
  return typeof url === 'string' && url.startsWith('/api/static/uploads/')
    ? baseUrl + url.slice(4)
    : url
}

function resolveProductImages(data: unknown) {
  if (Array.isArray(data)) {
    data.forEach(resolveProductImages)
  } else if (data && typeof data === 'object') {
    const row = data as Record<string, unknown>
    if (row.imageUrl) row.imageUrl = resolveImage(row.imageUrl)
    if (Array.isArray(row.imageUrls)) row.imageUrls = row.imageUrls.map(resolveImage)
    for (const key of ['content', 'items', 'products']) {
      if (Array.isArray(row[key])) resolveProductImages(row[key])
    }
  }
}

type Options = {
  url: string
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  data?: Record<string, unknown>
  needAuth?: boolean
  skipRefresh?: boolean
  timeout?: number
}
export const tokenStorage = {
  getAccessToken: () => uni.getStorageSync('accessToken') as string,
  getRefreshToken: () => uni.getStorageSync('refreshToken') as string,
  setTokens(access: string, refresh: string) {
    uni.setStorageSync('accessToken', access)
    uni.setStorageSync('refreshToken', refresh)
  },
  setUser(user: unknown) {
    if (user) uni.setStorageSync('userInfo', user)
    else uni.removeStorageSync('userInfo')
  },
  clear() {
    for (const key of ['accessToken', 'refreshToken', 'userInfo']) uni.removeStorageSync(key)
  },
}

export class ApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code: string,
  ) {
    super(message)
  }
}

let onAuthFailure = (_code: string) => {}
export function setOnAuthFailure(handler: typeof onAuthFailure) {
  onAuthFailure = handler
}

async function send({ url, method = 'GET', data, timeout = 30000 }: Options, token?: string) {
  const payload =
    method === 'GET' && data
      ? Object.fromEntries(Object.entries(data).filter(([, v]) => v != null && v !== ''))
      : data
  const result = await uni
    .request({
      url: baseUrl + url,
      method,
      data: payload,
      timeout,
      header: token ? { Authorization: 'Bearer ' + token } : {},
    })
    .catch(() => {
      throw new ApiError('网络连接失败', 0, 'NETWORK')
    })
  const { statusCode, data: body } = result
  if (statusCode >= 200 && statusCode < 300) {
    const data = body && typeof body === 'object' && 'data' in body ? body.data : body
    resolveProductImages(data)
    return data
  }
  const error = body as { message?: string; code?: string } | null
  throw new ApiError(
    statusCode >= 500 ? '服务器暂时不可用' : error?.message || '请求失败 ' + statusCode,
    statusCode,
    error?.code || 'UNKNOWN',
  )
}

// 同一登录会话的并发请求共享刷新，退出后丢弃迟到的响应。
let refreshing: { token: string; task: Promise<string> } | undefined
function refresh(token: string) {
  if (refreshing?.token === token) return refreshing.task
  const task = send({
    url: '/auth/refresh',
    method: 'POST',
    data: { refreshToken: token },
    timeout: 10000,
  })
    .then((value) => {
      const pair = value as { accessToken?: string; refreshToken?: string }
      if (!pair?.accessToken || !pair.refreshToken)
        throw new ApiError('登录已失效', 401, 'TOKEN_INVALID')
      if (tokenStorage.getRefreshToken() !== token)
        throw new ApiError('登录状态已更新', 0, 'SESSION_CHANGED')
      tokenStorage.setTokens(pair.accessToken, pair.refreshToken)
      return pair.accessToken
    })
    .finally(() => {
      if (refreshing?.token === token) refreshing = undefined
    })
  refreshing = { token, task }
  return task
}

export async function request(options: Options) {
  const access = options.needAuth ? tokenStorage.getAccessToken() : undefined
  const token = tokenStorage.getRefreshToken()
  try {
    return await send(options, access)
  } catch (err) {
    if (!(err instanceof ApiError) || err.statusCode !== 401 || !access || options.skipRefresh)
      throw err
    if (access !== tokenStorage.getAccessToken()) throw err
    let next: string
    try {
      if (!token || ['TOKEN_INVALID', 'TOKEN_REUSED'].includes(err.code)) throw err
      next = await refresh(token)
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        failure.statusCode === 401 &&
        tokenStorage.getAccessToken() === access
      ) {
        tokenStorage.clear()
        onAuthFailure(failure.code)
      }
      throw failure
    }
    if (next !== tokenStorage.getAccessToken()) throw err
    try {
      return await send(options, next)
    } catch (retry) {
      if (
        retry instanceof ApiError &&
        retry.statusCode === 401 &&
        next === tokenStorage.getAccessToken()
      ) {
        tokenStorage.clear()
        onAuthFailure(retry.code)
      }
      throw retry
    }
  }
}
type Extra = Pick<Options, 'needAuth' | 'skipRefresh'>
export const get = (url: string, opts?: Extra) => request({ ...opts, url })
export const del = (url: string, opts?: Extra) => request({ ...opts, url, method: 'DELETE' })
const write = (method: Options['method']) => (url: string, data?: Options['data'], opts?: Extra) =>
  request({ ...opts, url, method, data })
export const post = write('POST')
export const put = write('PUT')
