import { create } from 'zustand';
import { api, resetCsrf } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import type { AdminLoginRequest } from '@/types/api';

interface Session {
  username: string;
  role: string;
}

interface AuthState {
  username: string | null;
  role: string | null;
  hydrated: boolean;
  clear: () => void;
  isAuthenticated: () => boolean;
  login: (req: AdminLoginRequest) => Promise<void>;
  logout: () => Promise<void>;
  loadSession: () => Promise<Session | null>;
}

async function readSession() {
  const { data } = await api.get<Session>('/admin/auth/session');
  if (data?.role !== 'ADMIN' || !data.username) throw new Error('未取得管理员会话');
  return { username: data.username, role: data.role };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  username: null,
  role: null,
  hydrated: false,
  clear() {
    resetCsrf();
    queryClient.clear();
    set({ username: null, role: null, hydrated: true });
  },
  isAuthenticated() {
    const { hydrated, role, username } = get();
    return hydrated && role === 'ADMIN' && Boolean(username);
  },
  async login(req) {
    await api.post('/admin/auth/cookie-login', req);
    resetCsrf();
    const session = await readSession();
    queryClient.clear();
    set({ ...session, hydrated: true });
  },
  async logout() {
    await api.post('/admin/auth/logout');
    get().clear();
  },
  async loadSession() {
    try {
      const session = await readSession();
      set({ ...session, hydrated: true });
      return session;
    } catch {
      get().clear();
      return null;
    }
  },
}));
