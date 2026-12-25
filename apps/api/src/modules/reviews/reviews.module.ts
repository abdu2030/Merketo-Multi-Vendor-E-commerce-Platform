import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { CloudinaryModule } from "../cloudinary/cloudinary.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { OrdersModule } from "../orders/orders.module";
import { PrismaModule } from "../prisma/prisma.module";
import { BuyerReviewsController, VisitorReviewsController } from "./buyer-reviews.controller";
import { BuyerReviewsService } from "./buyer-reviews.service";
import { ReviewsController } from "./reviews.controller";
import { ReviewsService } from "./reviews.service";

@Module({
  imports: [AuditLogsModule, CloudinaryModule, NotificationsModule, OrdersModule, PrismaModule],
  controllers: [BuyerReviewsController, ReviewsController, VisitorReviewsController],
  providers: [BuyerReviewsService, ReviewsService]
})
export class ReviewsModule {}
