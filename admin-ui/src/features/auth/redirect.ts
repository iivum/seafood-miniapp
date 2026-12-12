// 只允许跳回已注册的后台页面，防止跳往站外或再次进入登录页。
export function loginDestination(from: string | null) {
  return from && /^\/admin\/(?:dashboard|products|orders(?:\/[\w-]+)?|refunds|banners)(?:\?[^#\\]*)?$/.test(from)
    ? from
    : '/admin/dashboard';
}
