import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { loginDestination } from './redirect';
import { useLogin, type LoginError } from './queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const loginSchema = z.object({
  username: z.string().min(1, '请输入用户名'),
  password: z.string().min(1, '请输入密码'),
  remember: z.boolean().default(false),
});

type LoginFormValues = z.infer<typeof loginSchema>;

/** 本地"记住我"持久化 key。存用户名(非密码!)— 重新打开浏览器时自动填回。 */
const REMEMBER_KEY = 'seafood-admin-ui:remember-username';

/** sprint-1-closure 8.3 — 锁定状态 sessionStorage 持久化 key(会话内 refresh 不丢倒计时) */
const LOCKOUT_KEY = 'seafood-admin-ui:login-lockout';

interface LockoutState {
  /** 锁定到期时间戳(ms)。null = 未锁。 */
  until: number | null;
  scope: 'IP' | 'ACCOUNT' | 'RATE' | 'NONE';
}

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const { register, handleSubmit, formState, setError, setValue, watch } =
    useForm<LoginFormValues>({
      resolver: zodResolver(loginSchema),
      defaultValues: {
        username: readRememberedUsername() || '',
        password: '',
        remember: Boolean(readRememberedUsername()),
      },
    });
  const navigate = useNavigate();
  const location = useLocation();
  const login = useLogin();
  const remember = watch('remember');

  // sprint-1-closure 8.2 / 8.3 — 锁定状态 + 倒计时
  const [lockout, setLockout] = useState<LockoutState>(readLockout);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lockout.until == null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [lockout.until]);
  useEffect(() => {
    // 倒计时归零时自动清除锁定 + 持久化
    if (lockout.until != null && now >= lockout.until) {
      setLockout({ until: null, scope: 'NONE' });
      clearLockout();
    }
  }, [now, lockout.until]);
  const secondsLeft = lockout.until == null ? 0 : Math.max(0, Math.ceil((lockout.until - now) / 1000));
  const isLocked = secondsLeft > 0;

  const from = loginDestination(searchParams.get('from') ?? (location.state as { from?: string } | null)?.from ?? null);
  const [showHelp, setShowHelp] = useState(false);

  const onSubmit = handleSubmit(async (values) => {
    if (isLocked || login.isPending) return;
    try {
      await login.mutateAsync({ username: values.username, password: values.password });
      if (values.remember) writeRememberedUsername(values.username);
      else clearRememberedUsername();
      // 成功登录 → 清锁定状态
      setLockout({ until: null, scope: 'NONE' });
      clearLockout();
      navigate(from, { replace: true });
    } catch (err) {
      const { status, code, retryAfterSeconds } = (err ?? {}) as LoginError;
      if (status === 401) {
        setValue('password', '');
        setError('root.serverError', { message: '用户名或密码错误' });
        return;
      }
      if (status === 429 || status === 423 || code === 'AUTH_LOCKED' || code === 'ACCOUNT_LOCKED') {
        const scope = code === 'RATE_LIMITED' ? 'RATE'
          : status === 423 || code === 'ACCOUNT_LOCKED' ? 'ACCOUNT' : 'IP';
        const seconds = retryAfterSeconds ?? (scope === 'RATE' ? 60 : 900);
        const currentTime = Date.now();
        const next: LockoutState = { until: currentTime + seconds * 1000, scope };
        setNow(currentTime);
        setLockout(next);
        writeLockout(next);
        return;
      }
      const message = err instanceof Error ? err.message : '登录失败';
      setError('root.serverError', { message });
    }
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>欢迎回来</CardTitle>
          <CardDescription>请使用管理员账号登录</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="username">用户名</Label>
              <Input
                id="username"
                type="text"
                autoComplete="username"
                disabled={isLocked}
                aria-invalid={Boolean(formState.errors.username)}
                {...register('username')}
              />
              {formState.errors.username ? (
                <p className="text-sm text-error" role="alert">
                  {formState.errors.username.message}
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">密码</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                disabled={isLocked}
                aria-invalid={Boolean(formState.errors.password)}
                {...register('password')}
              />
              {formState.errors.password ? (
                <p className="text-sm text-error" role="alert">
                  {formState.errors.password.message}
                </p>
              ) : null}
            </div>
            {/* 2.14:记住我(checkbox 状态受控 watch,勾选变更触发 username 持久化) */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="remember"
                  checked={Boolean(remember)}
                  onCheckedChange={(v) => setValue('remember', Boolean(v))}
                  disabled={isLocked}
                />
                <Label
                  htmlFor="remember"
                  className="cursor-pointer text-sm text-muted"
                >
                  记住用户名
                </Label>
              </div>
              <button
                type="button"
                className="text-sm text-muted underline-offset-2 hover:underline"
                aria-expanded={showHelp}
                onClick={() => setShowHelp(!showHelp)}
              >
                忘记密码？
              </button>
            </div>
            {showHelp && <p className="text-sm text-muted" role="status">
              请联系系统管理员重置后台登录密码。
            </p>}
            {formState.errors.root?.serverError ? (
              <p className="text-sm text-error" role="alert">
                {formState.errors.root.serverError.message}
              </p>
            ) : null}
            {isLocked ? (
              <p className="text-sm text-error" role="status" aria-live="polite">
                {lockout.scope === 'RATE' ? '请求过于频繁，请稍后重试，'
                  : lockout.scope === 'IP' ? '当前 IP 已被锁定，' : '当前账户已被锁定，'}
                剩余 {Math.floor(secondsLeft / 60)} 分 {secondsLeft % 60} 秒
              </p>
            ) : null}
            <Button
              type="submit"
              className="w-full"
              disabled={formState.isSubmitting || login.isPending || isLocked}
            >
              {login.isPending ? '登录中…' : isLocked ? `${lockout.scope === 'RATE' ? '请稍候' : '锁定中'} (${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')})` : '登录'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function readRememberedUsername(): string | undefined {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeRememberedUsername(username: string) {
  try {
    localStorage.setItem(REMEMBER_KEY, username);
  } catch {
    /* localStorage 不可用时 silently skip */
  }
}

function clearRememberedUsername() {
  try {
    localStorage.removeItem(REMEMBER_KEY);
  } catch {
    /* silently skip */
  }
}

// sprint-1-closure 8.3 — 锁定状态 sessionStorage helpers(会话内 refresh 保留)

function readLockout(): LockoutState {
  try {
    const raw = sessionStorage.getItem(LOCKOUT_KEY);
    if (!raw) return { until: null, scope: 'NONE' };
    const parsed = JSON.parse(raw) as LockoutState;
    if (parsed.until != null && parsed.until > Date.now()) {
      return parsed;
    }
    return { until: null, scope: 'NONE' };
  } catch {
    return { until: null, scope: 'NONE' };
  }
}

function writeLockout(s: LockoutState) {
  try {
    sessionStorage.setItem(LOCKOUT_KEY, JSON.stringify(s));
  } catch {
    /* silently skip */
  }
}

function clearLockout() {
  try {
    sessionStorage.removeItem(LOCKOUT_KEY);
  } catch {
    /* silently skip */
  }
}

export default LoginPage;
