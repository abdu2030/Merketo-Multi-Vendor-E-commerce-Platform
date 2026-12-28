import { ApiError, apiRequest } from "./api";

export type AuthUser = {
  id: string;
  fullName: string;
  email: string;
  role: "BUYER" | "PENDING_SELLER" | "SELLER" | "ADMIN" | "SUPPORT";
  phone?: string | null;
  createdAt?: string;
};

export type AuthSession = {
  user: AuthUser;
  accessToken: string;
  refreshToken?: string;
};

export type RegisterInput = {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
};

export type LoginInput = {
  otp?: string;
  email: string;
  password: string;
};

export function register(input: RegisterInput) {
  return apiRequest<AuthSession>("/auth/register", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function login(input: LoginInput) {
  return apiRequest<AuthSession>("/auth/login", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function refreshSession() {
  return apiRequest<AuthSession>("/auth/refresh", {
    method: "POST",
    body: JSON.stringify({})
  });
}

export function getProfile(accessToken: string) {
  return apiRequest<AuthUser>("/users/profile", { token: accessToken });
}

/** An empty phone number takes the old one away. */
export function updateProfile(accessToken: string, changed: { fullName: string; phone: string }) {
  return apiRequest<AuthUser>("/users/profile", {
    method: "PUT",
    token: accessToken,
    body: JSON.stringify(changed)
  });
}

/** For good. The password is there because someone who finds an open computer mustn’t be able to do this. */
export function closeAccount(accessToken: string, password: string) {
  return apiRequest<void>("/users/profile/close", { method: "POST", token: accessToken, body: JSON.stringify({ password }) });
}

const RETRY_PAUSES_MS = [1000, 4000];
const LONGEST_PAUSE_MS = 10_000;

/** Renews or ends the session, trying again for a few seconds if the API doesn’t give a clear answer. */
export async function requestWithRetries<T>(request: () => Promise<T>, signal: AbortSignal) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      const pause = RETRY_PAUSES_MS[attempt];
      const requested = error instanceof ApiError ? error.retryAfterMs : 0;

      if (pause === undefined || requested > LONGEST_PAUSE_MS || isSessionRejected(error)) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, Math.max(pause, requested)));
      signal.throwIfAborted();
    }
  }
}

/** Only a 401 means the person is signed out. Any other failure says nothing about the session. */
export function isSessionRejected(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

export function logout() {
  return apiRequest<{ loggedOut: boolean }>("/auth/logout", {
    method: "POST",
    body: JSON.stringify({})
  });
}

export function logoutAll() {
  return apiRequest<{ loggedOut: boolean }>("/auth/logout-all", {
    method: "POST"
  });
}

export function requestPasswordReset(email: string) {
  return apiRequest<{ accepted: boolean }>("/auth/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ email })
  });
}

export function resetPassword(token: string, newPassword: string) {
  return apiRequest<{ reset: boolean }>("/auth/password-reset/confirm", {
    method: "POST",
    body: JSON.stringify({ token, newPassword })
  });
}

export function requestEmailVerification(email: string) {
  return apiRequest<{ accepted: boolean }>("/auth/email-verification/request", {
    method: "POST",
    body: JSON.stringify({ email })
  });
}

export function confirmEmail(token: string) {
  return apiRequest<{ verified: boolean }>("/auth/email-verification/confirm", {
    method: "POST",
    body: JSON.stringify({ token })
  });
}

// The API answers 401 to an expired or used link, and rejects the token field if the link was cut short.
export function isBadEmailLink(error: unknown) {
  return error instanceof ApiError &&
    (error.status === 401 || error.fields.some(({ field }) => field === "token"));
}

export function getMe(accessToken: string) {
  return apiRequest<AuthUser>("/auth/me", {
    token: accessToken
  });
}