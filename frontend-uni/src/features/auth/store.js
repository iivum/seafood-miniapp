import { setOnAuthFailure, request, tokenStorage } from '@/shared/api/request'
import { AuthAPI } from './api'
import { UserAPI } from '@/features/user/api'
class AuthStore {
  constructor() {
    this.state = {
      user: tokenStorage.getAccessToken() ? uni.getStorageSync('userInfo') || null : null,
      isAuthenticated: !!tokenStorage.getAccessToken(),
      isLoggingIn: false,
      lastError: null,
    }
    this.listeners = new Set()
    this.loginInFlight = null
    this.lastAttempt = 0
    setOnAuthFailure((code) => {
      this._setState({ isAuthenticated: false, user: null })
      if (code !== 'TOKEN_EXPIRED' || Date.now() - this.lastAttempt < 30000) return
      this.lastAttempt = Date.now()
      void this.silentRelogin()
    })
  }
  getState() {
    return this.state
  }
  subscribe(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  _setState(patch) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l(this.state))
  }
  resetForTest() {
    this.loginInFlight = null
    this._setState({ user: null, isAuthenticated: false, lastError: null, isLoggingIn: false })
  }
  async login() {
    if (this.loginInFlight) return this.loginInFlight
    this.loginInFlight = this._doLogin().finally(() => {
      this.loginInFlight = null
    })
    return this.loginInFlight
  }
  async loginWithCode(code) {
    if (!code || typeof code !== 'string') {
      throw new Error('loginWithCode requires a non-empty code')
    }
    if (this.loginInFlight) return this.loginInFlight
    this.loginInFlight = this._doLoginWithCode(code).finally(() => {
      this.loginInFlight = null
    })
    return this.loginInFlight
  }
  async _doLogin() {
    this._setState({ isLoggingIn: true, lastError: null })
    try {
      const code = await this._wxLogin()

      const res = await AuthAPI.wechatLogin({ code })
      await this._applyLoginResponse(res)
      this._setState({ isLoggingIn: false, lastError: null })
      return this.state.user
    } catch (err) {
      const message = err && err.message ? err.message : 'WeChat login failed'
      this._setState({ isLoggingIn: false, lastError: message })
      throw err
    }
  }
  async _doLoginWithCode(code) {
    this._setState({ isLoggingIn: true, lastError: null })
    try {
      const res = await AuthAPI.wechatLogin({ code })
      await this._applyLoginResponse(res)
      this._setState({ isLoggingIn: false, lastError: null })
      return this.state.user
    } catch (err) {
      const message = err && err.message ? err.message : 'WeChat login failed'
      this._setState({ isLoggingIn: false, lastError: message })
      throw err
    }
  }
  _wxLogin() {
    return new Promise((resolve, reject) => {
      if (typeof uni === 'undefined' || !uni.login) {
        reject(new Error('uni.login is not available in this environment'))
        return
      }
      uni.login({
        success: (res) => {
          if (res && res.code) resolve(res.code)
          else reject(new Error('uni.login did not return a code'))
        },
        fail: (err) => reject(new Error((err && err.errMsg) || 'uni.login failed')),
      })
    })
  }
  async _applyLoginResponse(res) {
    tokenStorage.setTokens(res.accessToken, res.refreshToken)
    let user = res.user || null
    if (!user) {
      try {
        user = await UserAPI.me()
      } catch {
        user = null
      }
    }
    if (!tokenStorage.getAccessToken()) throw new Error('登录已失效')
    tokenStorage.setUser(user)
    this._setState({ user, isAuthenticated: true })
  }
  async bindPhone(code) {
    const updated = await UserAPI.bindPhone(code)
    const merged = Object.assign({}, this.state.user || {}, updated)
    tokenStorage.setUser(merged)
    this._setState({ user: merged, lastError: null })
    return merged
  }
  async silentRelogin() {
    try {
      return await this.login()
    } catch {
      this._setState({ isAuthenticated: false, user: null })
      return null
    }
  }
  async logout() {
    // 先用当前凭据发出注销请求，立即结束本地会话，避免旧响应清除新登录。
    const pending = request({
      url: '/auth/logout',
      method: 'POST',
      needAuth: true,
      skipRefresh: true,
      timeout: 5000,
    })
    tokenStorage.clear()
    this._setState({ user: null, isAuthenticated: false, lastError: null })
    await pending.catch(() => {})
  }
}
const authStore = new AuthStore()
export { authStore, AuthStore }
