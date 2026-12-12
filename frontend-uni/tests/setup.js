import { vi, beforeEach } from 'vitest'
const values = new Map()
globalThis.uni = {
  getStorageSync: (key) => values.get(key),
  setStorageSync: (key, value) => values.set(key, value),
  removeStorageSync: (key) => values.delete(key),
  request: vi.fn(),
  showToast: vi.fn(),
  showLoading: vi.fn(),
  hideLoading: vi.fn(),
  showModal: vi.fn(),
  redirectTo: vi.fn(),
  navigateTo: vi.fn(),
  navigateBack: vi.fn(),
  switchTab: vi.fn(),
  login: vi.fn(),
}
beforeEach(() => {
  values.clear()
  vi.resetAllMocks()
})
