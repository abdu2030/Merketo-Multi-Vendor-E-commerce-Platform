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