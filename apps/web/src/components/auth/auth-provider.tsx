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
import { ApiError, setTokenKeeper } from "@/lib/api";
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
import { keepTypedDetails } from "@/lib/checkout";
import { forgetViewed } from "@/lib/viewed";

type AuthState = {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: null;
  isLoading: boolean;
  /** The API couldn’t say whether the session is still valid, so nobody is shown as signed in or out. */
  isSessionUnknown: boolean;
  /** The person asked to sign out, and the API hasn’t confirmed it yet. */
  isSigningOut: boolean;
  /** The API ended the session while the person was using the site. */
  hasSessionEnded: boolean;
  retrySession: () => void;
  signIn: (input: LoginInput) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshCurrentSession: () => Promise<AuthSession | null>;
  /** For someone who changed their own details. */
  keepUser: (user: AuthUser) => void;
};

/** One sign-in. Pages only ever see `token`, because many of them load their data again when it changes. */
type SignedIn = {
  token: string;
  latest: string;
  userId: string;
  /** Stops when the person signs out, or signs in again. */
  over: AbortController;
  renewal: Promise<string> | null;
};

const signedOutError = () => new ApiError("You’ve been signed out. Please sign in again.", 401);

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
  const [hasSessionEnded, setHasSessionEnded] = useState(false);
  const checking = useRef<AbortController | null>(null);
  const signedIn = useRef<SignedIn | null>(null);

  const replaceToken = useCallback((session: AuthSession | null) => {
    signedIn.current?.over.abort();
    signedIn.current = session && {
      token: session.accessToken,
      latest: session.accessToken,
      userId: session.user.id,
      over: new AbortController(),
      renewal: null
    };
    setAccessToken(session?.accessToken ?? null);
  }, []);

  const settleSession = useCallback((session: AuthSession | null) => {
    // Signing in or out answers the question, so a request that is still trying must not undo it.
    checking.current?.abort();
    replaceToken(session);
    setUser(session?.user ?? null);
    setIsSessionUnknown(false);
    setIsSigningOut(false);
    setHasSessionEnded(false);
    setIsLoading(false);
  }, [replaceToken]);

  const persistSession = useCallback((session: AuthSession) => {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    localStorage.setItem(USER_KEY, JSON.stringify(session.user));
    settleSession(session);
  }, [settleSession]);

  const clearSession = useCallback(() => {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(SIGNING_OUT_KEY);
    settleSession(null);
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
      // What a visitor typed at checkout may be someone else's address.
      keepTypedDetails(null);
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
    // The next person on this device shouldn't see what this one looked at.
    forgetViewed();
    keepTypedDetails(null);
    replaceToken(null);
    setUser(null);
    await checkSession();
  }, [checkSession, replaceToken]);

  const keepUser = useCallback((changed: AuthUser) => {
    // They may have signed out while it was being saved.
    if (signedIn.current?.userId === changed.id) {
      localStorage.setItem(USER_KEY, JSON.stringify(changed));
      setUser(changed);
    }
  }, []);

  const renewSignIn = useCallback(async (current: SignedIn) => {
    // Another tab couldn’t finish signing out, so this one must not keep the session going.
    if (localStorage.getItem(SIGNING_OUT_KEY) !== null) {
      void signOut();
      throw signedOutError();
    }

    const session = await requestWithRetries(requestRefreshSession, current.over.signal).catch((error) => {
      if (current.over.signal.aborted) {
        throw signedOutError();
      }

      if (isSessionRejected(error)) {
        clearSession();
        setHasSessionEnded(true);
        throw signedOutError();
      }

      throw new Error("The marketplace isn’t answering. Wait a minute, then try again.");
    });

    if (current.over.signal.aborted) {
      throw signedOutError();
    }

    // Tabs share one sign-in. Never do for one person what another person asked for.
    if (session.user.id !== current.userId) {
      persistSession(session);
      throw new Error("Someone else has signed in on this browser. Check whose account this is, then try again.");
    }

    current.latest = session.accessToken;
    localStorage.setItem(USER_KEY, JSON.stringify(session.user));
    setUser((known) => (JSON.stringify(known) === JSON.stringify(session.user) ? known : session.user));

    return session.accessToken;
  }, [clearSession, persistSession, signOut]);

  useEffect(() => {
    setTokenKeeper({
      latest: (token) => (signedIn.current?.token === token ? signedIn.current.latest : token),
      renew: async (token, refused) => {
        const current = signedIn.current;

        if (current?.token !== token) {
          throw signedOutError();
        }

        // Another request has already renewed it.
        if (current.latest !== refused) {
          return current.latest;
        }

        current.renewal ??= renewSignIn(current).finally(() => {
          current.renewal = null;
        });

        return current.renewal;
      }
    });

    return () => setTokenKeeper(null);
  }, [renewSignIn]);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      refreshToken: null,
      isLoading,
      isSessionUnknown,
      isSigningOut,
      hasSessionEnded,
      retrySession,
      signIn,
      signUp,
      signOut,
      refreshCurrentSession,
      keepUser
    }),
    [
      accessToken,
      hasSessionEnded,
      isLoading,
      isSessionUnknown,
      isSigningOut,
      keepUser,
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
