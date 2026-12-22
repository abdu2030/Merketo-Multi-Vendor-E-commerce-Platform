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
  requestWithRetries,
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
  /** The person asked to sign out, and the API hasn’t confirmed it yet. */
  isSigningOut: boolean;
  retrySession: () => void;
  signIn: (input: LoginInput) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshCurrentSession: () => Promise<AuthSession | null>;
};

const LEGACY_ACCESS_TOKEN_KEY = "multivendor.accessToken";
const LEGACY_REFRESH_TOKEN_KEY = "multivendor.refreshToken";
const USER_KEY = "multivendor.user";
// Only the API can end a session. This remembers to finish a sign-out after a reload or on a later visit.
const SIGNING_OUT_KEY = "multivendor.signingOut";

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSessionUnknown, setIsSessionUnknown] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const checking = useRef<AbortController | null>(null);

  const settleSession = useCallback((nextUser: AuthUser | null, nextAccessToken: string | null) => {
    // Signing in or out answers the question, so a request that is still trying must not undo it.
    checking.current?.abort();
    setAccessToken(nextAccessToken);
    setUser(nextUser);
    setIsSessionUnknown(false);
    setIsSigningOut(false);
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
    localStorage.removeItem(SIGNING_OUT_KEY);
    settleSession(null, null);
  }, [settleSession]);

  const refreshCurrentSession = useCallback(async () => {
    const check = checking.current;
    const session = await requestRefreshSession();

    // Signing out meanwhile starts a new check, and must win.
    if (checking.current !== check) {
      return null;
    }

    persistSession(session);

    return session;
  }, [persistSession]);

  const checkSession = useCallback(async () => {
    const check = new AbortController();
    checking.current?.abort();
    checking.current = check;
    const mustSignOut = localStorage.getItem(SIGNING_OUT_KEY) !== null;
    setIsSigningOut(mustSignOut);
    setIsLoading(true);

    try {
      if (mustSignOut) {
        await requestWithRetries(logout, check.signal);

        if (!check.signal.aborted) {
          clearSession();
        }

        return;
      }

      const session = await requestWithRetries(requestRefreshSession, check.signal);

      if (!check.signal.aborted) {
        persistSession(session);
      }
    } catch (error) {
      if (check.signal.aborted) {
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

    void checkSession();
  }, [checkSession]);

  const retrySession = useCallback(() => void checkSession(), [checkSession]);

  const startSession = useCallback(
    (session: AuthSession) => {
      // The new cookie has replaced the one an unfinished sign-out was about.
      localStorage.removeItem(SIGNING_OUT_KEY);
      persistSession(session);
    },
    [persistSession]
  );

  const signIn = useCallback(
    async (input: LoginInput) => {
      startSession(await login(input));
    },
    [startSession]
  );

  const signUp = useCallback(
    async (input: RegisterInput) => {
      startSession(await register(input));
    },
    [startSession]
  );

  const signOut = useCallback(async () => {
    localStorage.setItem(SIGNING_OUT_KEY, "true");
    localStorage.removeItem(USER_KEY);
    setAccessToken(null);
    setUser(null);
    await checkSession();
  }, [checkSession]);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      refreshToken: null,
      isLoading,
      isSessionUnknown,
      isSigningOut,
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
      isSigningOut,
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
