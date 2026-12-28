import { create } from 'zustand';
import { useNotesStore } from './notesStore';
import type { AuthUser } from '../../shared/api/client';

const USER_KEY = 'mini-blog-user';

type AuthState = {
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  user: null, // Cached local identity is not trusted until GET /auth/me succeeds.
  setUser: (user) => {
    if (useAuthStore.getState().user?.id !== user?.id) useNotesStore.getState().setNotes([]);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
    set({ user });
  },
}));
