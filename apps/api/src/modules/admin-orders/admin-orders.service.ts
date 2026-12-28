import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, Prisma, RefundDecider } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { buyerOf, contactSelect } from "../orders/order-buyer";
import { isClosed, lockOrder } from "../orders/order-status";
import { formatOrderDetail, orderDetailSelect, OrderDetailRecord } from "../orders/orders.service";
import { moveParcel, stepDatesSelect } from "../orders/parcel-steps";
import { PrismaService } from "../prisma/prisma.service";
import { describeLeft, stuckRefund } from "../refunds/what-is-left";
import { checkStaysSent } from "../returns/stays-sent";
import { answersFor, lastAddressOf, needsMarketplace } from "../returns/what-can-come-back";
import { hideClosedAddress } from "../users/closed-account";
import { ListAdminOrdersQueryDto } from "./dto/list-admin-orders-query.dto";
import { UpdateAdminOrderStatusDto } from "./dto/update-admin-order-status.dto";

const ORDERS_ON_A_PAGE = 30;

@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService
  ) {}

  async getAll({ page = 1, refunds, returns, search, status }: ListAdminOrdersQueryDto) {
    const text = { contains: search, mode: "insensitive" as const };
    const where: Prisma.OrderWhereInput = {
      status,
      refunds: refunds ? { some: stuckRefund } : undefined,
      returns: returns ? { some: needsMarketplace() } : undefined,
      OR: search ? [{ orderNumber: text }, { contactEmail: text }, { contactName: text }, { buyer: { OR: [{ email: text }, { fullName: text }] } }] : undefined
    };
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: [{ placedAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * ORDERS_ON_A_PAGE,
        take: ORDERS_ON_A_PAGE,
        select: adminOrderListSelect
      }),
      this.prisma.order.count({ where })
    ]);

    return {
      orders: orders.map(formatAdminOrderListItem),
      total,
      pages: Math.max(1, Math.ceil(total / ORDERS_ON_A_PAGE))
    };
  }

  async getOne(orderId: string) {
    const [order, stuck, waiting] = await Promise.all([
      this.prisma.order.findUnique({ where: { id: orderId }, select: adminOrderDetailSelect }),
      this.prisma.refund.findMany({ where: { orderId, ...stuckRefund }, select: { id: true } }),
      this.prisma.orderReturn.findMany({ where: { orderId, ...needsMarketplace() }, select: { id: true } })
    ]);

    if (!order) {
      throw new NotFoundException("Order was not found.");
    }

    const detail = formatAdminOrderDetail(order);
    const returns = await Promise.all(
      detail.returns.map(async (one) => ({
        ...one,
        answers: answersFor(RefundDecider.ADMIN, one),
        needsUs: waiting.some(({ id }) => id === one.id),
        /** Where this stall told its last buyer to send something. */
        sendBackTo: (await this.prisma.orderReturn.findFirst(lastAddressOf(one.storeId)))?.answer ?? null
      }))
    );

    return { ...detail, returns, stuckRefundIds: stuck.map(({ id }) => id) };
  }

  /** Support staff look things up. They don't decide anything, and don't need the payment company's number. */
  async getOneForSupport(orderId: string) {
    const { payment, returns, ...order } = await this.getOne(orderId);

    return {
      ...order,
      payment: payment && { ...payment, providerRef: undefined },
      returns: returns.map((one) => ({ ...one, answers: [], sendBackTo: null })),
      stuckRefundIds: []
    };
  }

  async updateStatus(orderId: string, adminUserId: string, dto: UpdateAdminOrderStatusDto) {
    const nextStatus = normalizeOptionalStatus(dto.status);

    if (!nextStatus) {
      throw new BadRequestException("Order status is required.");
    }

    if (isClosed(nextStatus)) {
      throw new BadRequestException("To cancel or refund an order, give the buyer their money back.");
    }

    const reason = dto.reason?.trim() || null;

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          orderNumber: true,
          buyerId: true,
          status: true,
          items: { select: { id: true, sellerFulfillmentStatus: true, ...stepDatesSelect } }
        }
      });

      if (!order) {
        throw new NotFoundException("Order was not found.");
      }

      // What was cancelled is back on sale, and its money went back.
      const open = order.items.filter((item) => !isClosed(item.sellerFulfillmentStatus));

      if (!open.length) {
        throw new ConflictException("Everything in this order was cancelled or refunded.");
      }

      await checkStaysSent(tx, open.map(({ id }) => id), nextStatus);

      for (const item of open) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: { ...moveParcel(item.sellerFulfillmentStatus, nextStatus, item), sellerFulfillmentStatus: nextStatus }
        });
      }

      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
        select: adminOrderDetailSelect
      });

      await this.auditLogs.create({
        actorUserId: adminUserId,
        action: "ORDER_STATUS_UPDATED",
        entity: "Order",
        entityId: orderId,
        metadata: {
          orderNumber: order.orderNumber,
          buyerId: order.buyerId,
          previousStatus: order.status,
          newStatus: nextStatus,
          reason
        }
      }, tx);

      return updatedOrder;
    });

    return formatAdminOrderDetail(updatedOrder);
  }
}

const adminOrderListSelect = {
  id: true,
  orderNumber: true,
  status: true,
  subtotalCents: true,
  shippingCents: true,
  taxCents: true,
  discountCents: true,
  discountCode: true,
  discountStoreId: true,
  taxBasisPoints: true,
  totalCents: true,
  placedAt: true,
  createdAt: true,
  ...contactSelect,
  buyer: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true
    }
  },
  _count: {
    select: { items: true }
  },
  payment: {
    select: {
      id: true,
      provider: true,
      status: true,
      amountCents: true,
      currency: true,
      createdAt: true
    }
  }
} as const;

const adminOrderDetailSelect = {
  ...adminOrderListSelect,
  ...orderDetailSelect,
  payment: {
    select: {
      ...orderDetailSelect.payment.select,
      providerRef: true
    }
  }
} as const;

type AdminOrderListRecord = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  discountCode: string | null;
  discountStoreId: string | null;
  taxBasisPoints: number | null;
  totalCents: number;
  placedAt: Date;
  createdAt: Date;
  contactName: string | null;
  contactEmail: string | null;
  buyer: { id: string; fullName: string; email: string; phone: string | null } | null;
  _count: { items: number };
  payment: {
    id: string;
    provider: string;
    status: string;
    amountCents: number;
    currency: string;
    createdAt: Date;
  } | null;
};

type AdminOrderDetailRecord = Omit<AdminOrderListRecord, "payment"> & Omit<OrderDetailRecord, "payment"> & {
  payment: (NonNullable<OrderDetailRecord["payment"]> & { providerRef: string }) | null;
};

function formatAdminOrderListItem(order: AdminOrderListRecord) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    totals: formatTotals(order),
    /** The marketplace pays for it when there is no stall. */
    discount: order.discountCode ? { cents: order.discountCents, code: order.discountCode, storeId: order.discountStoreId } : null,
    taxBasisPoints: order.taxBasisPoints,
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    buyer: hideClosedAddress(buyerOf(order)),
    itemCount: order._count.items,
    payment: order.payment
  };
}

/** What the buyer sees, and what only an administrator does. */
function formatAdminOrderDetail(order: AdminOrderDetailRecord) {
  const stores = new Map(order.items.map(({ store }) => [store.id, store]));

  return {
    ...formatAdminOrderListItem(order),
    ...formatOrderDetail(order),
    payment: order.payment,
    /** Each stall's part of the order, and what the buyer still can get back from it. */
    parts: [...stores.values()].map((store) => ({ store, left: describeLeft(order, store.id) }))
  };
}

function formatTotals(order: {
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  payment: { currency: string } | null;
}) {
  return {
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    taxCents: order.taxCents,
    discountCents: order.discountCents,
    totalCents: order.totalCents,
    currency: order.payment?.currency ?? "USD"
  };
}

function normalizeOptionalStatus(status?: OrderStatus) {
  if (!status) {
    return undefined;
  }

  if (!Object.values(OrderStatus).includes(status)) {
    throw new BadRequestException("Invalid order status.");
  }

  return status;
}
