import { request } from '@/shared/api/request'

const STORAGE_KEY = 'feature_flags'
const API_PATH = '/featureflags'
function isEnabled(flagKey) {
  const flags = uni.getStorageSync(STORAGE_KEY)
  if (!flags || !Array.isArray(flags)) return false
  const flag = flags.find((f) => f.flagKey === flagKey)
  return flag ? flag.enabled === true : false
}
async function refreshFlags() {
  try {
    const flags = await request({ url: API_PATH, method: 'GET' })
    uni.setStorageSync(STORAGE_KEY, flags)
  } catch (e) {}
}
export { isEnabled, refreshFlags }
