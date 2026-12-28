import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { EmailQueueService } from "../jobs/email-queue.service";
import { MailService } from "../mail/mail.service";
import { PrismaService } from "../prisma/prisma.service";
import { describeOption, nameWithOption } from "../products/product-options";
import { buildOnSaleWhere, buildPublicVisibilityWhere } from "../products/products.service";
import { AskForStockAlertDto } from "./dto/ask-for-stock-alert.dto";

// Anyone can type any address, so nobody can line up a flood of emails for someone else.
const MOST_FOR_ONE_ADDRESS = 20;
const MOST_AT_ONCE = 200;
const FORGET_AFTER_MS = 365 * 24 * 60 * 60_000;

@Injectable()
export class StockAlertsService {
  private readonly logger = new Logger(StockAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emails: EmailQueueService,
    private readonly mail: MailService
  ) {}

  /** Says nothing about what else this address has asked for, because anyone can type it. */
  async ask({ email, productId, variantId }: AskForStockAlertDto) {
    const product = await this.prisma.product.findFirst({
      where: { ...buildPublicVisibilityWhere(), id: productId },
      select: { stockQuantity: true, variants: { where: { id: variantId ?? "" }, select: { stockQuantity: true } } }
    });
    const wanted = variantId ? product?.variants[0] : product;

    if (!wanted) {
      throw new NotFoundException("Product was not found.");
    }

    if (wanted.stockQuantity > 0) {
      throw new ConflictException("Good news: it’s back in stock already. Reload this page to buy it.");
    }

    if ((await this.prisma.stockAlert.count({ where: { email } })) >= MOST_FOR_ONE_ADDRESS) {
      throw new ConflictException("This address is waiting for too many things already. Please try again later.");
    }

    await this.prisma.stockAlert.createMany({ data: { email, productId, variantId }, skipDuplicates: true });

    return { isWaiting: true };
  }

  /** Looks at what is in stock now instead of at each sale, return or change that could have brought it back. */
  async sendDue() {
    await this.prisma.stockAlert.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - FORGET_AFTER_MS) } } });

    // Keep them for when there is a way to send them.
    if (!this.mail.isConfigured()) {
      return;
    }

    const inStock = { stockQuantity: { gt: 0 } };
    const due = await this.prisma.stockAlert.findMany({
      where: { product: buildOnSaleWhere(), OR: [{ variantId: null, product: inStock }, { variant: inStock }] },
      orderBy: { createdAt: "asc" },
      take: MOST_AT_ONCE,
      select: {
        id: true,
        email: true,
        product: { select: { title: true, slug: true, optionNames: true, store: { select: { name: true } } } },
        variant: { select: { optionValues: true } }
      }
    });

    for (const { email, id, product, variant } of due) {
      try {
        // The id belongs to this request, so a second try after a crash doesn't send a second email.
        const isAccepted = await this.emails.enqueue(`stock-alert-${id}`, {
          kind: "back-in-stock",
          to: email,
          recipientName: "",
          productTitle: nameWithOption(product.title, variant && describeOption(product.optionNames, variant.optionValues)),
          productSlug: product.slug,
          storeName: product.store.name
        });

        if (isAccepted) {
          await this.prisma.stockAlert.deleteMany({ where: { id } });
        }
      } catch {
        // One bad address must not stop the others.
        this.logger.error(`Stock alert ${id} could not be sent. Trying again on the next run.`);
      }
    }
  }
}
