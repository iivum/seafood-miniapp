import base from './vitest.config'

// 写入测试库的验收只能显式运行，不读取开发/生产接口地址。
const port = Number(process.env.SEAFOOD_SMOKE_PORT)
if (!Number.isInteger(port) || port < 1 || port > 65535 || !process.env.ADMIN_BOOTSTRAP_PASSWORD) {
  throw new Error('需要本机隔离环境的 SEAFOOD_SMOKE_PORT 和 ADMIN_BOOTSTRAP_PASSWORD')
}

export default {
  ...base,
  define: {
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify('http://127.0.0.1:' + port + '/api'),
  },
  test: { ...base.test, include: ['tests/checkout.live.js'], testTimeout: 45000 },
}
