import { readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'

const dir = process.argv[2] || 'dist/build/mp-weixin'
const load = (file) => JSON.parse(readFileSync(file, 'utf8'))
const native = load('../frontend/app.json')
const build = load(join(dir, 'app.json'))
function routes(app) {
  return app.pages.concat(
    (app.subPackages || app.subpackages).flatMap((group) =>
      group.pages.map((page) => group.root + '/' + page),
    ),
  )
}
assert.deepEqual(routes(build), routes(native))
assert.deepEqual(
  build.tabBar.list.map((item) => item.pagePath),
  native.tabBar.list.map((item) => item.pagePath),
)
function verify(file) {
  assert.ok(statSync(file).size > 0, file)
}
for (const item of build.tabBar.list) {
  verify(join(dir, item.iconPath))
  verify(join(dir, item.selectedIconPath))
}
const visited = new Set()
function check(base) {
  if (visited.has(base)) return
  visited.add(base)
  for (const ext of ['js', 'json', 'wxml', 'wxss']) verify(base + '.' + ext)
  const components = load(base + '.json').usingComponents || {}
  const template = readFileSync(base + '.wxml', 'utf8')
  for (const [, tag] of template.matchAll(/<((?:order|shared)-[a-z-]+)\b/g)) {
    assert.ok(components[tag], base + ' missing ' + tag)
  }
  for (const component of Object.values(components)) {
    check(join(component.startsWith('/') ? dir : dirname(base), component))
  }
}
for (const page of routes(build)) check(join(dir, page))

// 直接读取编译后的支付模块，确认打包时的环境变量确实生效。只提供弹窗和本地计数器。
async function verifyPayment(mock) {
  let confirm = false
  let dialogs = 0
  const paid = []
  const showModal = async ({ content }) => {
    dialogs++
    assert.match(content, /102\.00.*不会实际扣款/)
    return { confirm }
  }
  const exports = {}
  const require = (name) => {
    if (name.endsWith('/vendor.js')) return { index: { showModal } }
    if (name.endsWith('/order/api.js')) return { OrderAPI: { pay: (id) => paid.push(id) } }
    throw new Error('未预期的支付依赖 ' + name)
  }
  const source = readFileSync(join(dir, 'modules/payment/payment.js'), 'utf8')
  runInNewContext(source, { exports, require }, { timeout: 2000 })
  assert.equal(exports.mockPaymentEnabled, mock, '支付模式与目标构建不一致')
  const pay = () => exports.paymentModule.requestPayment('test-order', 102)
  assert.equal((await pay()).status, mock ? 'cancelled' : 'unavailable')
  assert.deepEqual(paid, [])
  confirm = true
  assert.equal((await pay()).status, mock ? 'simulated' : 'unavailable')
  assert.deepEqual(paid, mock ? ['test-order'] : [])
  assert.equal(dialogs, mock ? 2 : 0)
}
// 开启模拟支付不应同时打开开发者登录。只执行打包后的页面定义和请求封装。
async function verifyLogin(dev) {
  let page
  const codes = []
  const require = (name) => {
    if (name.endsWith('/vendor.js')) return { _export_sfc: (component) => component }
    if (name.endsWith('/assets.js')) return {}
    if (name.endsWith('/auth/store.js')) {
      return { authStore: { loginWithCode: async (code) => codes.push(code) } }
    }
    throw new Error('未预期的登录依赖 ' + name)
  }
  const wx = { createPage: (definition) => (page = definition) }
  const source = readFileSync(join(dir, 'pages-sub/user/login/login.js'), 'utf8')
  runInNewContext(source, { wx, require }, { timeout: 2000 })
  const vm = { ...page.data(), ...page.methods }
  assert.equal(vm.devMode, dev)
  await vm.onDevLogin()
  assert.equal(codes.length, dev ? 1 : 0)
  if (dev) assert.match(codes[0], /^dev-/)

  const exports = {}
  const calls = []
  const api = readFileSync(join(dir, 'features/user/api.js'), 'utf8')
  runInNewContext(
    api,
    {
      exports,
      require: (name) => {
        assert.ok(name.endsWith('/shared/api/request.js'))
        return { post: (url, data, options) => calls.push([url, data.code, options.needAuth]) }
      },
    },
    { timeout: 2000 },
  )
  await exports.UserAPI.bindPhone('test-code')
  assert.deepEqual(calls, [['/users/me/phone', 'test-code', true]])
}

if (['dist/build/mp-weixin', 'dist/mock/mp-weixin', 'dist/dev/mp-weixin'].includes(dir)) {
  const mock = dir !== 'dist/build/mp-weixin'
  await verifyLogin(dir === 'dist/dev/mp-weixin')
  await verifyPayment(mock)
  console.log(mock ? '只在确认后提交模拟付款' : '普通构建未启用模拟支付')
  console.log('开发者登录开关和手机号绑定请求检查通过')
}

console.log(
  '微信构建检查通过，' +
    routes(build).length +
    ' 个页面，' +
    (visited.size - routes(build).length) +
    ' 个组件，' +
    build.tabBar.list.length +
    ' 组导航图标',
)
