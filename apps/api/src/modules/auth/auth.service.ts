import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, RefreshToken, Role, User } from "@prisma/client";
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "crypto";
import { SecurityLoggerService } from "../../common/logging/security-logger.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { VerifyEmailDto } from "./dto/verify-email.dto";
import { EmailActionRateLimitService } from "./email-action-rate-limit.service";
import { JwtTokenService } from "./jwt-token.service";
import { LoginRateLimitService } from "./login-rate-limit.service";
import { PasswordService } from "./password.service";

import { adminAuthenticator } from "./admin-mfa";

type PublicUser = {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  phone: string | null;
  createdAt: Date;
};

type CreateSessionOptions = {
  adminMfaBinding?: string;
  tokenStore?: Prisma.TransactionClient;
  refreshToken?: string;
  refreshTokenId?: string;
  familyId?: string;
};

// How long a replaced refresh token still works, for browsers that left before the reply arrived.
const REPLACED_TOKEN_GRACE_MS = 60_000;

const SIGN_IN_CODE_MINUTES = 10;

/** Marks the sessions of support staff that began with a code from an email, in the place of an administrator's authenticator. */
const EMAILED_CODE = "emailed-code";

const DUMMY_BCRYPT_HASH = "$2b$12$C7cD7YV6kzF5lz7K7n9zSOFZctq0pG6fMEx04lXtiAY7JUTbaYJTW";

@Injectable()
export class AuthService {
  constructor(
    private readonly config: ConfigService,
    private readonly jwtTokenService: JwtTokenService,
    private readonly passwordService: PasswordService,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly loginRateLimit: LoginRateLimitService,
    private readonly emailQueue: EmailQueueService,
    private readonly emailActionRateLimit: EmailActionRateLimitService,
    private readonly securityLogger: SecurityLoggerService = new SecurityLoggerService()
  ) {}

  async register(dto: RegisterDto) {
    const email = normalizeEmail(dto.email);
    const existingUser = await this.prisma.user.findUnique({ where: { email } });

    if (existingUser) {
      throw new ConflictException("Registration could not be completed.");
    }

    const verificationToken = this.generateEmailVerificationToken();
    const verificationTtlHours = this.emailVerificationTokenTtlHours();
    const user = await this.prisma.user.create({
      data: {
        fullName: dto.fullName.trim(),
        email,
        phone: dto.phone?.trim(),
        role: Role.BUYER,
        passwordHash: await this.passwordService.hashPassword(dto.password),
        emailVerificationTokenHash: this.hashEmailVerificationToken(verificationToken),
        emailVerificationTokenExpiresAt: new Date(Date.now() + verificationTtlHours * 60 * 60 * 1000)
      }
    });

    const session = await this.createSession(user);

    await this.emailQueue.enqueue(`email-verification-${user.id}`, {
      kind: "email-verification",
      to: user.email,
      recipientName: user.fullName,
      actionUrl: this.buildEmailVerificationUrl(verificationToken),
      expiresInHours: verificationTtlHours
    });

    await this.notifications.create({
      userId: user.id,
      title: "Welcome to Velabro",
      message: "Your marketplace account is ready. Discover products or start building your storefront.",
      idempotencyKey: `user-welcome-${user.id}`,
      emailTemplate: "welcome"
    });

    return {
      ...session,
      verificationToken: this.shouldExposeEmailVerificationTokenForTesting() ? verificationToken : undefined
    };
  }

  async login(dto: LoginDto) {
    const email = normalizeEmail(dto.email);

    this.loginRateLimit.assertCanAttempt(email);

    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordHash = user?.passwordHash ?? DUMMY_BCRYPT_HASH;
    const passwordMatches = await this.passwordService.verifyPassword(dto.password, passwordHash);

    if (!user || !passwordMatches) {
      this.loginRateLimit.recordFailedAttempt(email);
      this.securityLogger.log("LOGIN_FAILURE", {
        email,
        reason: user ? "invalid_password" : "unknown_email"
      });
      throw new UnauthorizedException("Invalid email or password.");
    }

    if (user.role === Role.ADMIN) {
      const factor = adminAuthenticator(this.config, user.id);
      const now = Date.now();
      const delta = dto.otp && factor ? factor.totp.validate({ token: dto.otp, timestamp: now, window: 1 }) : null;
      if (!factor || delta === null) {
        if (dto.otp) this.loginRateLimit.recordFailedAttempt(email);
        throw new UnauthorizedException("An administrator authenticator code is required.");
      }

      const step = Math.floor(now / 30_000) + delta;
      const session = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.user.updateMany({
          where: { id: user.id, role: Role.ADMIN, passwordHash, OR: [{ adminTotpLastStep: null }, { adminTotpLastStep: { lt: step } }] },
          data: { adminTotpLastStep: step }
        });
        if (claimed.count !== 1) throw new UnauthorizedException("Use the next authenticator code.");
        return this.createSession(user, { tokenStore: tx, adminMfaBinding: factor.binding });
      });
      this.loginRateLimit.clear(email);
      return session;
    }

    const session = user.role === Role.SUPPORT ? await this.signInWithEmailedCode(user, dto.otp) : await this.createSession(user);

    this.loginRateLimit.clear(email);
    return session;
  }

  /** Support staff see the orders of every buyer, so their password isn't enough. */
  private async signInWithEmailedCode(user: User, code?: string) {
    if (!code) {
      await this.sendSignInCode(user);
      throw new UnauthorizedException("We emailed you a code. Enter it to sign in.");
    }

    // Count it before we look, so that many guesses at the same moment don't all get a turn.
    this.loginRateLimit.assertCanAttempt(user.email);
    this.loginRateLimit.recordFailedAttempt(user.email);

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: user.id, role: Role.SUPPORT, passwordHash: user.passwordHash, signInCodeHash: this.hashSignInCode(code), signInCodeExpiresAt: { gt: new Date() } },
        data: { signInCodeHash: null, signInCodeExpiresAt: null }
      });

      if (!count) {
        throw new UnauthorizedException("That code is wrong, or too old. Check it, or ask for a new one.");
      }

      this.emailActionRateLimit.clear("sign-in-code", user.email);
      return this.createSession(user, { tokenStore: tx, adminMfaBinding: EMAILED_CODE });
    });
  }

  private async sendSignInCode(user: User) {
    try {
      this.emailActionRateLimit.assertCanSend("sign-in-code", user.email);
    } catch (error) {
      // They may have opened the page again while they read the last one.
      if (user.signInCodeExpiresAt && user.signInCodeExpiresAt > new Date()) {
        throw new UnauthorizedException("Use the newest code that we emailed you. You can ask for another one in a few minutes.");
      }

      throw error;
    }

    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const expiresAt = new Date(Date.now() + SIGN_IN_CODE_MINUTES * 60_000);

    // The newest code is the only one that works.
    await this.prisma.user.update({ where: { id: user.id }, data: { signInCodeHash: this.hashSignInCode(code), signInCodeExpiresAt: expiresAt } });
    await this.emailQueue.enqueue(`sign-in-code-${user.id}-${expiresAt.getTime()}`, {
      kind: "sign-in-code",
      to: user.email,
      recipientName: user.fullName,
      code,
      expiresInMinutes: SIGN_IN_CODE_MINUTES
    });
  }

  async requestPasswordReset(emailInput: string) {
    const email = normalizeEmail(emailInput);

    this.emailActionRateLimit.assertCanSend("password-reset", email);

    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      return passwordResetAccepted();
    }

    const resetToken = this.generateResetToken();
    const resetTokenTtlMinutes = this.passwordResetTokenTtlMinutes();

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        resetTokenHash: this.hashResetToken(resetToken),
        resetTokenExpiresAt: new Date(Date.now() + resetTokenTtlMinutes * 60 * 1000)
      }
    });

    await this.emailQueue.enqueue(`password-reset-${user.id}-${this.hashResetToken(resetToken).slice(0, 16)}`, {
      kind: "password-reset",
      to: user.email,
      recipientName: user.fullName,
      actionUrl: this.buildPasswordResetUrl(resetToken),
      expiresInMinutes: resetTokenTtlMinutes
    });

    return {
      ...passwordResetAccepted(),
      resetToken: this.shouldExposeResetTokenForTesting() ? resetToken : undefined
    };
  }

  async requestEmailVerification(emailInput: string) {
    const email = normalizeEmail(emailInput);

    this.emailActionRateLimit.assertCanSend("email-verification", email);

    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.emailVerifiedAt) {
      return emailVerificationAccepted();
    }

    const verificationToken = this.generateEmailVerificationToken();
    const verificationTtlHours = this.emailVerificationTokenTtlHours();

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerificationTokenHash: this.hashEmailVerificationToken(verificationToken),
        emailVerificationTokenExpiresAt: new Date(Date.now() + verificationTtlHours * 60 * 60 * 1000)
      }
    });

    // The queue drops an id it has already seen, so each new link needs an id of its own.
    const queueId = `email-verification-${user.id}-${this.hashEmailVerificationToken(verificationToken).slice(0, 16)}`;
    await this.emailQueue.enqueue(queueId, {
      kind: "email-verification",
      to: user.email,
      recipientName: user.fullName,
      actionUrl: this.buildEmailVerificationUrl(verificationToken),
      expiresInHours: verificationTtlHours
    });

    return {
      ...emailVerificationAccepted(),
      verificationToken: this.shouldExposeEmailVerificationTokenForTesting() ? verificationToken : undefined
    };
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const tokenHash = this.hashEmailVerificationToken(dto.token);
    const now = new Date();
    const user = await this.prisma.user.findFirst({
      where: { emailVerificationTokenHash: tokenHash },
      select: {
        id: true,
        emailVerificationTokenExpiresAt: true
      }
    });

    if (!user || !user.emailVerificationTokenExpiresAt || user.emailVerificationTokenExpiresAt <= now) {
      throw new UnauthorizedException("Invalid or expired email verification token.");
    }

    const update = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        emailVerificationTokenHash: tokenHash,
        emailVerificationTokenExpiresAt: { gt: now },
        emailVerifiedAt: null
      },
      data: {
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationTokenExpiresAt: null
      }
    });

    if (update.count !== 1) {
      throw new UnauthorizedException("Invalid or expired email verification token.");
    }

    return { verified: true };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.hashResetToken(dto.token);
    const now = new Date();
    const user = await this.prisma.user.findFirst({
      where: { resetTokenHash: tokenHash },
      select: {
        id: true,
        email: true,
        resetTokenExpiresAt: true
      }
    });

    if (!user || !user.resetTokenExpiresAt || user.resetTokenExpiresAt <= now) {
      throw new UnauthorizedException("Invalid or expired password reset token.");
    }

    const passwordHash = await this.passwordService.hashPassword(dto.newPassword);

    await this.prisma.$transaction(async (tx) => {
      const update = await tx.user.updateMany({
        where: {
          id: user.id,
          resetTokenHash: tokenHash,
          resetTokenExpiresAt: { gt: now }
        },
        data: {
          passwordHash,
          resetTokenHash: null,
          resetTokenExpiresAt: null
        }
      });

      if (update.count !== 1) {
        throw new UnauthorizedException("Invalid or expired password reset token.");
      }

      await this.revokeUserRefreshTokens(user.id, tx);
    });

    // Wrong guesses and codes that someone else asked for before the reset shouldn't keep the owner out with the new password.
    this.loginRateLimit.clear(user.email);
    this.emailActionRateLimit.clear("sign-in-code", user.email);

    return { reset: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException("User account was not found.");
    }

    const passwordMatches = await this.passwordService.verifyPassword(dto.currentPassword, user.passwordHash);

    if (!passwordMatches) {
      throw new UnauthorizedException("Invalid current password.");
    }

    const passwordHash = await this.passwordService.hashPassword(dto.newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetTokenHash: null,
          resetTokenExpiresAt: null
        }
      });
      await this.revokeUserRefreshTokens(user.id, tx);
    });

    return { changed: true };
  }

  /** For a change that nobody should be able to make by finding a computer that is still signed in. */
  async confirmPassword(userId: string, password: string) {
    // Counted apart from signing in, so that someone who guesses here doesn't keep the owner out.
    const attempts = `confirm:${userId}`;

    this.loginRateLimit.assertCanAttempt(attempts);
    // Counted before we know the answer, or many guesses at the same moment would all get one.
    this.loginRateLimit.recordFailedAttempt(attempts);

    const { passwordHash } = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });

    if (!(await this.passwordService.verifyPassword(password, passwordHash))) {
      throw new ForbiddenException("That isn’t your password.");
    }

    this.loginRateLimit.clear(attempts);
  }

  async refresh(refreshToken: string) {
    const tokenHash = this.hashRefreshToken(refreshToken);

    const session = await this.prisma.$transaction(async (tx) => {
      await this.lockSessions(tx, tokenHash);

      const now = new Date();
      const storedToken = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true }
      });

      if (!storedToken) {
        this.securityLogger.log("REFRESH_TOKEN_REUSE", {
          reason: "unknown_token_hash"
        });
        return null;
      }

      // Someone can sign in at the very moment that the account closes.
      if (storedToken.user.closedAt) {
        return null;
      }

      const replacement = await this.findUnusedReplacement(tx, refreshToken, storedToken, now);

      if (!replacement && (storedToken.revokedAt || storedToken.replacedByTokenId)) {
        await this.revokeFamily(tx, storedToken.familyId, now);
        this.securityLogger.log("REFRESH_TOKEN_REUSE", {
          reason: storedToken.revokedAt ? "revoked_token" : "rotated_token",
          userId: storedToken.userId,
          refreshTokenId: storedToken.id,
          familyId: storedToken.familyId
        });
        return null;
      }

      if (!replacement && storedToken.expiresAt <= now) {
        await tx.refreshToken.update({
          where: { id: storedToken.id },
          data: { revokedAt: now, lastUsedAt: now }
        });
        return null;
      }

      const adminMfaBinding = storedToken.user.role === Role.ADMIN || storedToken.user.role === Role.SUPPORT ? storedToken.adminMfaBinding : null;
      if (storedToken.user.role === Role.ADMIN &&
          (!adminMfaBinding || adminAuthenticator(this.config, storedToken.userId)?.binding !== adminMfaBinding)) {
        throw new UnauthorizedException("Sign in with your administrator authenticator.");
      }

      // They may have signed in with only a password before they joined the team.
      if (storedToken.user.role === Role.SUPPORT && adminMfaBinding !== EMAILED_CODE) {
        throw new UnauthorizedException("Sign in with a code from your email.");
      }

      if (replacement) {
        this.securityLogger.log("REFRESH_TOKEN_RETRY", {
          userId: storedToken.userId,
          refreshTokenId: storedToken.id,
          familyId: storedToken.familyId
        }, "log");
        return this.buildSession(storedToken.user, replacement.id, replacement.refreshToken, adminMfaBinding ?? undefined);
      }

      const nextTokenId = randomUUID();
      const rotation = await tx.refreshToken.updateMany({
        where: {
          id: storedToken.id,
          revokedAt: null,
          replacedByTokenId: null
        },
        data: {
          revokedAt: now,
          replacedByTokenId: nextTokenId,
          lastUsedAt: now
        }
      });

      if (rotation.count !== 1) {
        await this.revokeFamily(tx, storedToken.familyId, now);
        this.securityLogger.log("REFRESH_TOKEN_REUSE", {
          reason: "rotation_race",
          userId: storedToken.userId,
          refreshTokenId: storedToken.id,
          familyId: storedToken.familyId
        });
        return null;
      }

      return this.createSession(storedToken.user, {
        tokenStore: tx,
        adminMfaBinding: adminMfaBinding ?? undefined,
        refreshToken: this.nextRefreshToken(refreshToken, nextTokenId),
        refreshTokenId: nextTokenId,
        familyId: storedToken.familyId
      });
    });

    // Throwing inside the transaction would undo the revocation.
    if (!session) {
      throw new UnauthorizedException("Invalid refresh token.");
    }

    return session;
  }

  async logout(refreshToken: string) {
    const tokenHash = this.hashRefreshToken(refreshToken);

    await this.prisma.$transaction(async (tx) => {
      await this.lockSessions(tx, tokenHash);

      const storedToken = await tx.refreshToken.findUnique({ where: { tokenHash }, select: { familyId: true } });

      // The browser may still hold a replaced token, so end every token from this sign-in.
      if (storedToken) {
        await this.revokeFamily(tx, storedToken.familyId, new Date());
      }
    });

    return { loggedOut: true };
  }

  async logoutAll(userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
      await this.revokeUserRefreshTokens(userId, tx);
    });

    return { loggedOut: true };
  }

  // Renewals and sign-outs for one person take turns. Otherwise a renewal that is still being
  // saved could outlive a sign-out. Password changes take the same lock by updating the user.
  private async lockSessions(tx: Prisma.TransactionClient, tokenHash: string) {
    await tx.$queryRaw`
      SELECT "users"."id" FROM "users"
      JOIN "refresh_tokens" ON "refresh_tokens"."userId" = "users"."id"
      WHERE "refresh_tokens"."tokenHash" = ${tokenHash}
      FOR NO KEY UPDATE OF "users"`;
  }

  // A replaced token is accepted again only briefly, and only while nobody has used its replacement.
  private async findUnusedReplacement(
    tx: Prisma.TransactionClient,
    refreshToken: string,
    storedToken: RefreshToken,
    now: Date
  ) {
    const { replacedByTokenId, revokedAt } = storedToken;

    if (!replacedByTokenId || !revokedAt || now.getTime() - revokedAt.getTime() >= REPLACED_TOKEN_GRACE_MS) {
      return null;
    }

    const nextRefreshToken = this.nextRefreshToken(refreshToken, replacedByTokenId);
    const replacement = await tx.refreshToken.findFirst({
      where: {
        id: replacedByTokenId,
        tokenHash: this.hashRefreshToken(nextRefreshToken),
        revokedAt: null,
        expiresAt: { gt: now }
      },
      select: { id: true }
    });

    return replacement && { id: replacement.id, refreshToken: nextRefreshToken };
  }

  private revokeFamily(tx: Prisma.TransactionClient, familyId: string, revokedAt: Date) {
    return tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt }
    });
  }

  private async createSession(user: User, options: CreateSessionOptions = {}) {
    const sessionId = options.refreshTokenId ?? randomUUID();
    const refreshToken = options.refreshToken ?? this.generateRefreshToken();
    const tokenStore = options.tokenStore ?? this.prisma;
    const refreshTokenTtlDays = Number(this.config.get("JWT_REFRESH_TOKEN_TTL_DAYS") ?? 30);

    await tokenStore.refreshToken.create({
      data: {
        id: sessionId,
        userId: user.id,
        adminMfaBinding: options.adminMfaBinding,
        tokenHash: this.hashRefreshToken(refreshToken),
        familyId: options.familyId ?? randomUUID(),
        expiresAt: new Date(Date.now() + refreshTokenTtlDays * 24 * 60 * 60 * 1000)
      }
    });

    return this.buildSession(user, sessionId, refreshToken, options.adminMfaBinding);
  }

  private buildSession(user: User, sessionId: string, refreshToken: string, adminMfaBinding?: string) {
    return {
      user: this.toPublicUser(user),
      accessToken: this.jwtTokenService.signAccessToken({
        id: user.id,
        role: user.role,
        sessionId,
        adminMfaBinding
      }),
      refreshToken
    };
  }

  private toPublicUser(user: User): PublicUser {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      phone: user.phone,
      createdAt: user.createdAt
    };
  }

  private revokeUserRefreshTokens(userId: string, tx: Prisma.TransactionClient | PrismaService = this.prisma) {
    return tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  private hashRefreshToken(refreshToken: string) {
    return createSecretHash(refreshToken, this.getSecret("JWT_REFRESH_SECRET"));
  }

  private hashResetToken(resetToken: string) {
    return createSecretHash(resetToken, this.getSecret("JWT_REFRESH_SECRET"));
  }

  private hashEmailVerificationToken(token: string) {
    return createSecretHash(token, this.getSecret("JWT_REFRESH_SECRET"));
  }

  private hashSignInCode(code: string) {
    return createSecretHash(code, this.getSecret("JWT_REFRESH_SECRET"));
  }

  private getSecret(key: string) {
    const secret = this.config.get<string>(key);

    if (!secret) {
      throw new Error(`${key} is required.`);
    }

    return secret;
  }

  private generateRefreshToken() {
    return randomBytes(48).toString("base64url");
  }

  // The same token always leads to the same replacement, so tabs and retries end up with one cookie
  // whatever order the replies arrive in. Working it out needs the old token and the server secret.
  private nextRefreshToken(refreshToken: string, nextTokenId: string) {
    return createHmac("sha384", this.getSecret("JWT_REFRESH_SECRET"))
      .update(`next-refresh-token:${nextTokenId}:${refreshToken}`)
      .digest("base64url");
  }

  private generateResetToken() {
    return randomBytes(48).toString("base64url");
  }

  private generateEmailVerificationToken() {
    return randomBytes(48).toString("base64url");
  }

  private passwordResetTokenTtlMinutes() {
    return Math.min(Number(this.config.get("PASSWORD_RESET_TOKEN_TTL_MINUTES") ?? 30), 60);
  }

  private emailVerificationTokenTtlHours() {
    return Math.min(Number(this.config.get("EMAIL_VERIFICATION_TOKEN_TTL_HOURS") ?? 24), 24);
  }

  private buildPasswordResetUrl(token: string) {
    return `${this.frontendUrl()}/password-reset?token=${encodeURIComponent(token)}`;
  }

  private buildEmailVerificationUrl(token: string) {
    return `${this.frontendUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  }

  private frontendUrl() {
    return (this.config.get<string>("FRONTEND_URL")?.trim() || "http://localhost:3000").replace(/\/$/, "");
  }

  private shouldExposeResetTokenForTesting() {
    return this.config.get<string>("NODE_ENV") === "test";
  }

  private shouldExposeEmailVerificationTokenForTesting() {
    return this.config.get<string>("NODE_ENV") === "test";
  }
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function createSecretHash(value: string, secret: string) {
  return createHash("sha256").update(`${value}.${secret}`).digest("hex");
}

function passwordResetAccepted() {
  return { accepted: true };
}

function emailVerificationAccepted() {
  return { accepted: true };
}
