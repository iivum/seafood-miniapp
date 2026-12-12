<script>
import { refreshFlags } from './utils/featureflag'
import './features/auth/store'

export default {
  globalData: {},
  onLaunch() {
    const { platform, windowWidth, windowHeight } = uni.getSystemInfoSync()
    const isPC = ['windows', 'mac'].includes(platform)
    Object.assign(this.globalData, { platform, isPC, windowWidth, windowHeight })
    if (isPC) {
      uni.onWindowResize(({ size }) => Object.assign(this.globalData, size))
      const keyState = (this.globalData.keyState = { ctrl: false, shift: false, alt: false })
      for (const event of ['onKeyUp', 'onKeyDown']) {
        wx[event]?.(({ keyCode }) => {
          const key = { 16: 'shift', 17: 'ctrl', 18: 'alt' }[keyCode]
          if (key) keyState[key] = event === 'onKeyDown'
        })
      }
    }
  },
  onShow() {
    refreshFlags()
  },
}
</script>

<style>
/* VANT_ICONS */
@font-face {
  font-family: 'Fraunces';
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  src: url('/static/assets/fonts/fraunces-subset.woff2') format('woff2');
  unicode-range: U+0020-007E, U+00A0-00FF;
}

@font-face {
  font-family: 'Inter Tight';
  font-style: normal;
  font-weight: 300 700;
  font-display: swap;
  src: url('/static/assets/fonts/inter-tight-subset.woff2') format('woff2');
  unicode-range: U+0020-007E, U+00A0-00FF;
}

@font-face {
  font-family: 'Geist Mono';
  font-style: normal;
  font-weight: 400 600;
  font-display: swap;
  src: url('/static/assets/fonts/geist-mono-subset.woff2') format('woff2');
  unicode-range: U+0020-007E, U+00A0-00FF;
}

@font-face {
  font-family: 'Noto Sans SC';
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  src: url('/static/assets/fonts/noto-sans-sc-subset.woff2') format('woff2');
  unicode-range: U+0020-007E, U+00A0-00FF, U+2014, U+2018-201D, U+3000-303F, U+4E00-9FFF;
}

.container {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 200rpx 0;
  box-sizing: border-box;
}

page {
  --color-primary: #ff6b6b;
  --color-secondary: #4ecdc4;
  --color-accent: #ffe66d;
  --color-dark: #1a1a2e;
  --color-surface: #ffffff;
  --color-bg: #f7f8fc;
  --color-bg-subtle: #f0f1f5;
  --color-text: #2d3436;
  --color-text-secondary: #95a5a6;
  --color-text-muted: #b4b8bc;
  --color-border: #e8eaed;
  --color-divider: #f0f1f5;
  --color-price: #ff6b6b;

  --safe-area-top: env(safe-area-inset-top);
  --safe-area-bottom: env(safe-area-inset-bottom);
  --safe-area-left: env(safe-area-inset-left);
  --safe-area-right: env(safe-area-inset-right);

  --fixed-bar-height: 100rpx;
  --fixed-bar-height-lg: 120rpx;

  background-color: var(--color-bg);
  font-family:
    -apple-system,
    BlinkMacSystemFont,
    'Helvetica Neue',
    Helvetica,
    Segoe UI,
    Arial,
    Roboto,
    'PingFang SC',
    'miui',
    'Hiragino Sans GB',
    'Microsoft Yahei',
    sans-serif;
  color: var(--color-text);
}

.primary-color {
  color: var(--color-primary);
}

.bg-primary {
  background-color: var(--color-primary);
}

.accent-color {
  color: var(--color-accent);
}

.bg-accent {
  background-color: var(--color-accent);
}

.success-color {
  color: var(--color-success);
}

.price-color {
  color: var(--color-price);
}

.btn {
  background: linear-gradient(135deg, #ff6b6b 0%, #ff8e8e 100%);
  color: #fff;
  border-radius: 8rpx;
  padding: 20rpx;
  text-align: center;
}

.btn-accent {
  background: linear-gradient(135deg, #4ecdc4 0%, #6fe3db 100%);
  color: #fff;
  border-radius: 8rpx;
  padding: 20rpx;
  text-align: center;
}

.card {
  background-color: var(--color-surface);
  border-radius: 16rpx;
  margin: 20rpx;
  padding: 20rpx;
  box-shadow: 0 4rpx 20rpx rgba(255, 107, 107, 0.12);
  border: 1rpx solid var(--color-border);
}

.section-title {
  font-size: 30rpx;
  font-weight: 600;
  color: var(--color-text);
}

.safe-area-top {
  padding-top: var(--safe-area-top);
}

.safe-area-bottom {
  padding-bottom: var(--safe-area-bottom);
}

.safe-area-bottom-fixed {
  padding-bottom: calc(var(--fixed-bar-height) + var(--safe-area-bottom));
}

.safe-area-bottom-content {
  padding-bottom: calc(var(--fixed-bar-height) + var(--safe-area-bottom) + 20rpx);
}

.safe-area-left {
  padding-left: var(--safe-area-left);
}

.safe-area-right {
  padding-right: var(--safe-area-right);
}

page {
  --color-accent: #ff7c7c;
  --color-bg: #f7f8fc;
  --color-bg-subtle: #f0f0f4;
  --color-border: #e5e7eb;
  --color-dark: #1a1a2e;
  --color-divider: #f0f0f4;
  --color-error: #ef4444;
  --color-info: #3b82f6;
  --color-price: #e85555;
  --color-primary: #e85555;
  --color-primary-soft: #ffcece;
  --color-secondary: #4ecdc4;
  --color-success: #10b981;
  --color-surface: #ffffff;
  --color-text: #1a1a2e;
  --color-text-muted: #6b7280;
  --color-text-secondary: #6b7280;
  --color-warning: #f59e0b;
  --font-size-body: 14px;
  --font-size-display: 36px;
  --font-size-h1: 28px;
  --font-size-h2: 20px;
  --font-size-h3: 16px;
  --font-size-small: 12px;
  --font-size-xs: 10px;
  --radius-2xl: 16px;
  --radius-full: 9999px;
  --radius-lg: 8px;
  --radius-md: 6px;
  --radius-sm: 4px;
  --radius-xl: 12px;
  --space-12: 12px;
  --space-16: 16px;
  --space-20: 20px;
  --space-24: 24px;
  --space-32: 32px;
  --space-4: 4px;
  --space-8: 8px;
  --z-dropdown: 300;
  --z-modal: 400;
  --z-toast: 500;
}

page {
  --bg: #fffbf8;
  --surface: #ffffff;
  --fg: #231814;
  --muted: #6b615d;
  --soft: #a59c99;
  --border: #e6e0dd;
  --border-strong: #d5cbc8;
  --accent: #db633c;
  --accent-soft: #ffe7d9;
  --accent-strong: #b83300;
  --accent-deep: #64230d;
  --success: #318f5a;
  --warning: #df911a;
  --error: #b9003d;
  --info: #1988a3;
  --success-soft: #d5f9e0;
  --warning-soft: #ffe9cb;
  --error-soft: #ffe2e4;
  --info-soft: #d2f5ff;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 10px;
  --radius-xl: 14px;
  --radius-2xl: 16px;
  --radius-3xl: 18px;
  --radius-pill: 9999px;
  --shadow-sm: rgba(35, 24, 20, 0.05);
  --shadow-md: rgba(35, 24, 20, 0.07);
  --shadow-lg: rgba(35, 24, 20, 0.1);
  --font-display: "Fraunces, 'Source Serif Pro', 'Iowan Old Style', Georgia, serif";
  --font-body: "Inter Tight, -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif";
  --font-mono: "Geist Mono, 'IBM Plex Mono', ui-monospace, Menlo, monospace";
}

.is-clicked {
  opacity: 0.6;
  transform: scale(0.97);
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}
</style>
