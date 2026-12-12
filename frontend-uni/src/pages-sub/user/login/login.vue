<template>
  <view class="login-page">
    <view class="login-hero">
      <view class="login-hero-scrim"></view>
      <view class="login-brand">
        <view class="login-brand-row">
          <image class="login-brand-icon" src="/static/images/logo.png" mode="aspectFit" />
          <text class="login-brand-name">海鲜商城</text>
        </view>
        <text class="login-brand-eyebrow">FRESH · DIRECT · DAILY</text>
        <text class="login-brand-headline">新鲜直达\n从一次授权开始</text>
      </view>
    </view>

    <view class="login-panel">
      <block v-if="step === 1">
        <text class="login-lede">授权登录后可查看订单、收货地址与专属会员价</text>

        <view :class="'login-consent ' + (shakeConsent ? 'is-shaking' : '')" @tap="onToggleAgree">
          <view :class="'login-consent-box ' + (agreed ? 'is-checked' : '')"></view>
          <text class="login-consent-text">我已阅读并同意《用户协议》与《隐私政策》</text>
        </view>

        <button
          class="login-btn login-btn--wechat"
          @tap="onWxLogin"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <text>微信一键登录</text>
        </button>

        <text class="login-skip" @tap="onSkipLogin">暂不登录，先逛逛 →</text>

        <text class="login-tip">首次使用将自动创建账号</text>

        <text v-if="devMode" class="login-dev-link" @tap="onDevLogin">开发者登录</text>
      </block>

      <block v-if="step === 2">
        <view class="login-avatar-row">
          <view class="login-avatar">{{ userAvatarInitial }}</view>
          <view class="login-avatar-info">
            <text class="login-avatar-name">{{ userNickname }}</text>
            <view class="login-avatar-sub">
              <text class="van-icon van-icon-success" style="font-size: 14px"></text>
              <text>{{ testLogin ? '开发者登录成功' : '微信授权成功' }}</text>
            </view>
          </view>
        </view>

        <text class="login-lede">{{
          testLogin ? '可使用虚拟号码测试手机号绑定' : '绑定手机号，方便商家联系您'
        }}</text>

        <button
          v-if="!testLogin"
          class="login-btn login-btn--phone"
          open-type="getPhoneNumber"
          @getphonenumber="onGetPhoneNumber"
          hover-class="is-clicked"
          hover-stay-time="100"
        >
          <text>一键获取手机号</text>
        </button>

        <button v-else-if="devMode" class="login-btn login-btn--phone" @tap="onDevBindPhone">
          绑定测试手机号
        </button>
        <text class="login-skip" @tap="onSkipPhoneBind">暂不绑定，继续购物 →</text>
      </block>
    </view>
  </view>
</template>

<script>
import { authStore } from '@/features/auth/store'

function synthDevCode() {
  return 'dev-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
}
export default {
  data() {
    return {
      devMode: import.meta.env.DEV,
      testLogin: false,
      loading: false,
      agreed: false,
      shakeConsent: false,
      step: 1,
      userNickname: '',
      userAvatarInitial: '',
    }
  },
  onLoad(query) {
    let target = ''
    try {
      target = decodeURIComponent(query?.redirect || '')
    } catch {
      // 无效的外部链接仍可登录并回到首页。
    }
    this.redirect = /^\/pages(-sub)?\//.test(target) ? target : '/pages/index/index'
  },
  methods: {
    onToggleAgree() {
      Object.assign(this, { agreed: !this.agreed })
    },
    triggerConsentShake() {
      Object.assign(this, { shakeConsent: false })
      setTimeout(() => {
        Object.assign(this, { shakeConsent: true })
        setTimeout(() => Object.assign(this, { shakeConsent: false }), 400)
      }, 0)
      uni.showToast({ title: '请先阅读并同意用户协议和隐私政策', icon: 'none' })
    },
    async onDevLogin() {
      if (!this.devMode || this.loading) return
      this.loading = true
      try {
        const user = await authStore.loginWithCode(synthDevCode())
        this.testLogin = true
        this.enterPhoneBindStep(user)
      } catch (err) {
        this.handleLoginFail(err)
      }
    },
    onWxLogin() {
      if (this.loading) return
      if (!this.agreed) {
        this.triggerConsentShake()
        return
      }
      Object.assign(this, { loading: true })
      uni.login({
        success: ({ code }) => {
          if (!code) {
            this.handleLoginFail(new Error('uni.login 未返回 code'))
            return
          }
          authStore
            .loginWithCode(code)
            .then((user) => {
              if (user && user.phone) {
                this.handleLoginSuccess()
              } else {
                this.enterPhoneBindStep(user)
              }
            })
            .catch((err) => this.handleLoginFail(err))
        },
        fail: (err) => this.handleLoginFail(err),
      })
    },
    onSkipLogin() {
      if (this.loading) return
      uni.switchTab({ url: '/pages/index/index' })
    },
    enterPhoneBindStep(user) {
      const nickname = (user && user.nickname) || '微信用户'
      Object.assign(this, {
        loading: false,
        step: 2,
        userNickname: nickname,
        userAvatarInitial: nickname.slice(0, 1),
      })
    },

    /**
     * 真实微信手机号授权回调(button open-type="getPhoneNumber")。
     * 用户拒绝授权/前端拿不到 code 时降级为 toast 提示,不阻断——用户仍可点
     * "暂不绑定"跳过，登录态不受影响。
     */
    onGetPhoneNumber(e) {
      if (this.loading || this.testLogin) return
      const detail = (e && e.detail) || {}
      if (!detail.code) {
        uni.showToast({ title: detail.errMsg || '未获取到手机号授权', icon: 'none' })
        return
      }
      return this.bindPhone(detail.code)
    },

    // 开发者登录只用虚拟号码，不调用微信手机号授权。
    onDevBindPhone() {
      if (!this.devMode || !this.testLogin || this.loading) return
      return this.bindPhone(synthDevCode())
    },
    bindPhone(code) {
      Object.assign(this, { loading: true })
      return authStore
        .bindPhone(code)
        .then(() => this.handleLoginSuccess())
        .catch((err) => this.handleLoginFail(err))
    },

    /** 暂不绑定,进入首页:不调用 bindPhone,登录态(已由 Step1 建立)不受影响。 */
    onSkipPhoneBind() {
      if (this.loading) return
      this.handleLoginSuccess()
    },

    handleLoginSuccess() {
      this.loading = true
      uni.showToast({ title: '登录成功', icon: 'success' })
      setTimeout(() => {
        this.loading = false
        // 优先 navigateBack 回到原页(保留 addToCart/order-list 的 history stack);
        // 兜底 reLaunch 到 redirect 目标(深链直跳场景)。
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
        if (pages.length > 1) {
          uni.navigateBack()
        } else {
          uni.reLaunch({ url: this.redirect })
        }
      }, 500)
    },

    handleLoginFail(err) {
      Object.assign(this, { loading: false })
      console.error('login 失败', err)
      const message = (err && (err.message || err.errMsg)) || '登录失败,请重试'
      uni.showToast({ title: message, icon: 'none' })
    },
  },
}
</script>

<style>
.login-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg, #fffbf8);
}

.login-hero {
  position: relative;
  height: 620rpx;
  flex: none;
  background: linear-gradient(135deg, var(--accent-deep, #64230d) 0%, var(--accent, #db633c) 100%);
  overflow: hidden;
}

.login-hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(0, 0, 0, 0.28) 0%,
    rgba(0, 0, 0, 0.04) 45%,
    var(--bg, #fffbf8) 100%
  );
}

.login-brand {
  position: absolute;
  left: 48rpx;
  top: 224rpx;
  z-index: 1;
  color: #fffdf9;
}

.login-brand-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 20rpx;
}

.login-brand-icon {
  width: 56rpx;
  height: 56rpx;
  border-radius: var(--radius-md, 6px);
  background: rgba(255, 255, 255, 0.16);
}

.login-brand-name {
  font-size: 30rpx;
  font-weight: 500;
}

.login-brand-eyebrow {
  display: block;
  font-size: 20rpx;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  opacity: 0.82;
  margin-bottom: 8rpx;
}

.login-brand-headline {
  display: block;
  font-size: 44rpx;
  font-weight: 500;
  line-height: 1.32;
  white-space: pre-line;
  max-width: 480rpx;
}

.login-panel {
  flex: 1;
  padding: 44rpx 48rpx 0;
  display: flex;
  flex-direction: column;
}

.login-lede {
  font-size: 25rpx;
  color: var(--muted, #6b615d);
  line-height: 1.5;
  margin-bottom: 40rpx;
}

.login-consent {
  display: flex;
  align-items: flex-start;
  gap: 20rpx;
  margin-bottom: 36rpx;
}

.login-consent-box {
  flex: none;
  width: 36rpx;
  height: 36rpx;
  border-radius: 10rpx;
  border: 3rpx solid var(--border-strong, #d5cbc8);
  margin-top: 2rpx;
  box-sizing: border-box;
  transition:
    background 0.15s,
    border-color 0.15s;
}

.login-consent-box.is-checked {
  background: var(--accent, #db633c);
  border-color: var(--accent, #db633c);
}

.login-consent-text {
  font-size: 23rpx;
  color: var(--muted, #6b615d);
  line-height: 1.55;
}

.login-consent.is-shaking {
  animation: login-shake 0.4s;
}

@keyframes login-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-12rpx);
  }
  40% {
    transform: translateX(12rpx);
  }
  60% {
    transform: translateX(-8rpx);
  }
  80% {
    transform: translateX(8rpx);
  }
}

.login-btn {
  width: 100%;
  height: 96rpx;
  border-radius: var(--radius-pill, 9999px);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16rpx;
  font-size: 30rpx;
  font-weight: 600;
  border: none;
}

.login-btn--wechat,
.login-btn--phone {
  background: var(--accent, #db633c);
  color: #fffdf9;
}

.login-btn--wechat:active,
.login-btn--phone:active {
  background: var(--accent-strong, #b83300);
}

.login-skip {
  display: block;
  text-align: center;
  margin-top: 28rpx;
  font-size: 24rpx;
  color: var(--muted, #6b615d);
}

.login-tip {
  display: block;
  text-align: center;
  margin-top: 24rpx;
  font-size: 22rpx;
  color: var(--soft, #a59c99);
}

.login-dev-link {
  display: block;
  text-align: center;
  margin-top: 40rpx;
  font-size: 22rpx;
  color: var(--soft, #a59c99);
}

.login-avatar-row {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 24rpx 28rpx;
  background: var(--success-soft, #d5f9e0);
  border-radius: var(--radius-xl, 14px);
  margin-bottom: 36rpx;
}

.login-avatar {
  flex: none;
  width: 76rpx;
  height: 76rpx;
  border-radius: 50%;
  background: var(--accent, #db633c);
  color: #fffdf9;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30rpx;
  font-weight: 500;
}

.login-avatar-info {
  flex: 1;
  min-width: 0;
}

.login-avatar-name {
  display: block;
  font-size: 27rpx;
  font-weight: 600;
  color: var(--fg, #231814);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.login-avatar-sub {
  display: flex;
  align-items: center;
  gap: 4rpx;
  font-size: 21rpx;
  color: var(--success, #318f5a);
  margin-top: 4rpx;
}

.is-clicked {
  opacity: 0.85;
}
</style>
