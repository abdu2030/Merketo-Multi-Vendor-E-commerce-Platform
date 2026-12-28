import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import nodemailer, { Transporter } from "nodemailer";
import { renderDatabaseAwayEmail, renderMoneyAlertEmail, renderProblemAlertEmail } from "./alert-templates";
import { isClosedAddress } from "../users/closed-account";
import {
  renderAccountClosedEmail,
  renderBackInStockEmail,
  renderChatEmail,
  renderEmailVerificationEmail,
  renderJoinedTeamEmail,
  renderNotificationEmail,
  renderOrderConfirmationEmail,
  renderOrderLinksEmail,
  renderOrderRefundEmail,
  renderOrderReturnEmail,
  renderPasswordResetEmail,
  renderPayoutAccountEmail,
  renderPayoutEmail,
  renderReviewNewsEmail,
  renderSellerDecisionEmail,
  renderSellerNewOrderEmail,
  renderSellerOrderRefundEmail,
  renderSellerOrderReturnEmail,
  renderShippingUpdateEmail,
  renderSignInCodeEmail,
  renderStallOpenEmail,
  renderWelcomeEmail
} from "./email-templates";
import { ChatNews, QueuedEmailJob, SendMailOptions } from "./mail.types";

const emailAddressPattern = /^[^\s@<>"'(),;:\\[\]]+@[^\s@<>"'(),;:\\[\]]+\.[^\s@<>"'(),;:\\[\]]+$/;

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Transporter;
  private readonly fromAddress?: string;
  private readonly fromName: string;
  private readonly frontendUrl: string;

  constructor(private readonly config: ConfigService) {
    const user = config.get<string>("GMAIL_USER")?.trim();
    const appPassword = config.get<string>("GMAIL_APP_PASSWORD")?.replace(/\s/g, "");

    this.fromAddress = user;
    this.fromName = config.get<string>("GMAIL_FROM_NAME")?.trim() || "Velabro";
    this.frontendUrl = (config.get<string>("FRONTEND_URL")?.trim() || "http://localhost:3000").replace(/\/$/, "");

    if (!user || !appPassword) {
      this.logger.warn("Gmail SMTP is not configured; email delivery is disabled.");
      return;
    }

    const port = Number(config.get("GMAIL_SMTP_PORT") ?? 465);
    const secure = config.get<boolean>("GMAIL_SMTP_SECURE") ?? port === 465;

    this.transporter = nodemailer.createTransport({
      host: config.get<string>("GMAIL_SMTP_HOST")?.trim() || "smtp.gmail.com",
      port,
      secure,
      auth: {
        user,
        pass: appPassword
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000
    });
  }

  isConfigured() {
    return Boolean(this.transporter && this.fromAddress);
  }

  async sendQueuedEmail(job: QueuedEmailJob, options: SendMailOptions = {}) {
    // An old order can still get news, but nobody is there to read it.
    if (isClosedAddress(job.to)) {
      return false;
    }

    const template = this.renderQueuedEmail(job);

    return this.send(job.to, template, options);
  }

  async onModuleDestroy() {
    this.transporter?.close();
  }

  private renderQueuedEmail(job: QueuedEmailJob) {
    switch (job.kind) {
      case "welcome":
        return renderWelcomeEmail({
          recipientName: job.recipientName,
          marketplaceUrl: this.frontendUrl
        });
      case "notification":
        return renderNotificationEmail({
          recipientName: job.recipientName,
          title: job.title,
          message: job.message,
          dashboardUrl: `${this.frontendUrl}/dashboard`,
          visitorUrl: job.forVisitor ? this.frontendUrl : undefined
        });
      case "password-reset":
        return renderPasswordResetEmail({
          recipientName: job.recipientName,
          resetUrl: job.actionUrl,
          expiresInMinutes: job.expiresInMinutes
        });
      case "sign-in-code":
        return renderSignInCodeEmail({ ...job, resetUrl: `${this.frontendUrl}/password-reset` });
      case "joined-team":
        return renderJoinedTeamEmail({ ...job, signInUrl: `${this.frontendUrl}/login` });
      case "account-closed":
        return renderAccountClosedEmail({ ...job, marketplaceUrl: this.frontendUrl });
      case "email-verification":
        return renderEmailVerificationEmail({
          recipientName: job.recipientName,
          verificationUrl: job.actionUrl,
          expiresInHours: job.expiresInHours
        });
      case "seller-decision":
        return renderSellerDecisionEmail({
          recipientName: job.recipientName,
          storeName: job.storeName,
          decision: job.decision,
          reason: job.reason,
          sellerDashboardUrl: `${this.frontendUrl}/dashboard/seller/status`
        });
      case "order-confirmation":
        return renderOrderConfirmationEmail({
          recipientName: job.recipientName,
          orderNumber: job.orderNumber,
          items: job.items,
          itemCount: job.itemCount,
          deliveryCents: job.deliveryCents,
          discount: job.discount,
          taxCents: job.taxCents,
          totalCents: job.totalCents,
          currency: job.currency,
          days: job.days,
          orderUrl: this.buyerOrderUrl(job),
          forVisitor: Boolean(job.linkKey)
        });
      case "seller-new-order":
        return renderSellerNewOrderEmail({
          recipientName: job.recipientName,
          storeName: job.storeName,
          orderNumber: job.orderNumber,
          items: job.items,
          itemCount: job.itemCount,
          deliveryCents: job.deliveryCents,
          discount: job.discount,
          totalCents: job.totalCents,
          currency: job.currency,
          days: job.days,
          orderUrl: `${this.frontendUrl}/dashboard/seller/orders`
        });
      case "shipping-update":
        return renderShippingUpdateEmail({
          recipientName: job.recipientName,
          orderNumber: job.orderNumber,
          storeName: job.storeName,
          items: job.items ?? (job.productTitle ? [job.productTitle] : []),
          status: job.status,
          isCorrection: job.isCorrection,
          courier: job.courier,
          trackingNumber: job.trackingNumber,
          trackingPage: job.trackingPage,
          orderUrl: this.buyerOrderUrl(job),
          forVisitor: Boolean(job.linkKey)
        });
      case "order-refund":
        return renderOrderRefundEmail({ ...job, orderUrl: this.buyerOrderUrl(job), forVisitor: Boolean(job.linkKey) });
      case "seller-order-refund":
        return renderSellerOrderRefundEmail({ ...job, orderUrl: `${this.frontendUrl}/dashboard/seller/orders` });
      case "order-return":
        return renderOrderReturnEmail({ ...job, orderUrl: this.buyerOrderUrl(job), forVisitor: Boolean(job.linkKey) });
      case "seller-order-return":
        return renderSellerOrderReturnEmail({ ...job, returnsUrl: `${this.frontendUrl}/dashboard/seller/returns` });
      case "review-news":
        return renderReviewNewsEmail({
          ...job,
          orderUrl: job.orderId ? this.buyerOrderUrl({ ...job, orderId: job.orderId }) : `${this.frontendUrl}/dashboard/orders`,
          forVisitor: Boolean(job.linkKey)
        });
      case "chat-closed":
      case "chat-message":
        return renderChatEmail({ ...job, chatUrl: this.chatUrl(job), forVisitor: Boolean(job.linkKey) });
      case "stall-open":
        return renderStallOpenEmail({ ...job, stallUrl: `${this.frontendUrl}/stalls/${encodeURIComponent(job.storeSlug)}` });
      case "payout-account":
        return renderPayoutAccountEmail({ ...job, payoutsUrl: `${this.frontendUrl}/dashboard/seller/payouts`, resetUrl: `${this.frontendUrl}/password-reset` });
      case "database-away":
        return renderDatabaseAwayEmail({ ...job, shopUrl: this.frontendUrl });
      case "money-alert":
        return renderMoneyAlertEmail({ ...job, workUrl: `${this.frontendUrl}/dashboard/admin?show=money` });
      case "problem-alert":
        return renderProblemAlertEmail({ ...job, problemsUrl: `${this.frontendUrl}/dashboard/admin/problems` });
      case "payout":
        return renderPayoutEmail({ ...job, payoutsUrl: `${this.frontendUrl}/dashboard/seller/payouts` });
      case "order-links":
        return renderOrderLinksEmail({
          recipientName: job.recipientName,
          orders: job.orders.map(({ linkKey, orderNumber, placedAt }) => ({ orderNumber, placedAt, url: `${this.frontendUrl}/orders/${linkKey}` }))
        });
      case "back-in-stock":
        return renderBackInStockEmail({
          recipientName: job.recipientName,
          productTitle: job.productTitle,
          storeName: job.storeName,
          productUrl: `${this.frontendUrl}/products/${encodeURIComponent(job.productSlug)}`
        });
    }
  }

  private chatUrl({ chatId, forStall, linkKey }: ChatNews) {
    const pages = forStall ? "dashboard/seller" : linkKey ? `orders/${linkKey}` : "dashboard";

    return `${this.frontendUrl}/${pages}/messages/${chatId}`;
  }

  private buyerOrderUrl({ linkKey, orderId }: { linkKey?: string; orderId: string }) {
    return linkKey ? `${this.frontendUrl}/orders/${linkKey}` : `${this.frontendUrl}/dashboard/orders/${orderId}`;
  }

  private async send(
    to: string,
    email: { subject: string; text: string; html: string },
    options: SendMailOptions
  ) {
    if (!this.transporter || !this.fromAddress) {
      return false;
    }

    const recipient = normalizeEmailAddress(to);
    const fromAddress = normalizeEmailAddress(this.fromAddress);
    const fromName = validateHeaderValue(this.fromName, "from name");
    const subject = validateHeaderValue(email.subject, "subject");

    try {
      const info = await this.transporter.sendMail({
        from: {
          name: fromName,
          address: fromAddress
        },
        to: recipient,
        subject,
        text: email.text,
        html: email.html
      });
      this.logger.log(`Email ${info.messageId} sent to ${maskEmail(recipient)}.`);
      return true;
    } catch {
      this.logger.error(`Email delivery to ${maskEmail(recipient)} failed.`);

      if (options.throwOnError) {
        throw new Error("Email delivery failed.");
      }

      return false;
    }
  }
}

function normalizeEmailAddress(value: string) {
  const email = value.trim().toLowerCase();

  if (/[\r\n]/.test(value) || !emailAddressPattern.test(email)) {
    throw new Error("Invalid email recipient address.");
  }

  return email;
}

function validateHeaderValue(value: string, field: string) {
  const headerValue = value.trim();

  if (!headerValue || /[\r\n]/.test(headerValue)) {
    throw new Error(`Invalid email ${field}.`);
  }

  return headerValue;
}

function maskEmail(email: string) {
  const [localPart, domain] = email.split("@");

  if (!localPart || !domain) {
    return "invalid-address";
  }

  return `${localPart.slice(0, 2)}***@${domain}`;
}
