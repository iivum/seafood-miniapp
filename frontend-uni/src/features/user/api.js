import { get, post } from '@/shared/api/request'

const UserAPI = {
  me() {
    return get('/users/me', { needAuth: true })
  },
  bindPhone(code) {
    return post('/users/me/phone', { code }, { needAuth: true })
  },
}
export { UserAPI }
