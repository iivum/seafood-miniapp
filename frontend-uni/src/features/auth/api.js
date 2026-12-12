import { post } from '@/shared/api/request'

const AuthAPI = {
  wechatLogin(payload) {
    return post('/auth/wechat-login', payload)
  },
}
export { AuthAPI }
