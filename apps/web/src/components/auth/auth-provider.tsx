"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  AuthSession,
  AuthUser,
  LoginInput,
  RegisterInput,
  isSessionRejected,
  logout,
  refreshSession as requestRefreshSession,
  restoreSession,
  login,
  register
} from "@/lib/auth";

type AuthState = {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: null;
  isLoading: boolean;
  /** The API couldn’t say whether the session is still valid, so nobody is shown as signed in or out. */
  isSessionUnknown: boolean;
  retrySession: () => void;
  signIn: (input: LoginInput) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshCurrentSession: () => Promise<AuthSession | null>;
};

const LEGACY_ACCESS_TOKEN_KEY = "multivendor.accessToken";
const LEGACY_REFRESH_TOKEN_KEY = "multivendor.refreshToken";
const USER_KEY = "multivendor.user";

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSessionUnknown, setIsSessionUnknown] = useState(false);
  const restoring = useRef<AbortController | null>(null);

  const settleSession = useCallback((nextUser: AuthUser | null, nextAccessToken: string | null) => {
    // Signing in or out answers the question, so a renewal that is still trying must not undo it.
    restoring.current?.abort();
    setAccessToken(nextAccessToken);
    setUser(nextUser);
    setIsSessionUnknown(false);
    setIsLoading(false);
  }, []);

  const persistSession = useCallback((session: AuthSession) => {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    localStorage.setItem(USER_KEY, JSON.stringify(session.user));
    settleSession(session.user, session.accessToken);
  }, [settleSession]);

  const clearSession = useCallback(() => {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    settleSession(null, null);
  }, [settleSession]);

  const refreshCurrentSession = useCallback(async () => {
    const session = await requestRefreshSession();
    persistSession(session);

    return session;
  }, [persistSession]);

  const restoreCurrentSession = useCallback(async () => {
    const attempt = new AbortController();
    restoring.current?.abort();
    restoring.current = attempt;
    setIsLoading(true);

    try {
      const session = await restoreSession(attempt.signal);

      if (!attempt.signal.aborted) {
        persistSession(session);
      }
    } catch (error) {
      if (attempt.signal.aborted) {
        return;
      }

      if (isSessionRejected(error)) {
        clearSession();
        return;
      }

      setUser(null);
      setIsSessionUnknown(true);
      setIsLoading(false);
    }
  }, [clearSession, persistSession]);

  useEffect(() => {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);

    try {
      const storedUser = localStorage.getItem(USER_KEY);

      if (storedUser) {
        setUser(JSON.parse(storedUser) as AuthUser);
      }
    } catch {
      localStorage.removeItem(USER_KEY);
    }

    void restoreCurrentSession();
  }, [restoreCurrentSession]);

  const retrySession = useCallback(() => void restoreCurrentSession(), [restoreCurrentSession]);

  const signIn = useCallback(
    async (input: LoginInput) => {
      persistSession(await login(input));
    },
    [persistSession]
  );

  const signUp = useCallback(
    async (input: RegisterInput) => {
      persistSession(await register(input));
    },
    [persistSession]
  );

  const signOut = useCallback(async () => {
    clearSession();
    await logout().catch(() => undefined);
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      refreshToken: null,
      isLoading,
      isSessionUnknown,
      retrySession,
      signIn,
      signUp,
      signOut,
      refreshCurrentSession
    }),
    [
      accessToken,
      isLoading,
      isSessionUnknown,
      refreshCurrentSession,
      retrySession,
      signIn,
      signOut,
      signUp,
      user
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
}
