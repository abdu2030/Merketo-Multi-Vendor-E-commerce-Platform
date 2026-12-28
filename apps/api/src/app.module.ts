import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AppController } from "./app.controller";
import { SecurityLoggingModule } from "./common/logging/security-logging.module";
import { validateEnv } from "./config/env.validation";
import { AdminCategoriesModule } from "./modules/admin-categories/admin-categories.module";
import { AdminDashboardModule } from "./modules/admin-dashboard/admin-dashboard.module";
import { AdminOrdersModule } from "./modules/admin-orders/admin-orders.module";
import { AdminSellerApplicationsModule } from "./modules/admin-seller-applications/admin-seller-applications.module";
import { AdminProductsModule } from "./modules/admin-products/admin-products.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CartModule } from "./modules/cart/cart.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { ChatsModule } from "./modules/chats/chats.module";
import { CheckoutModule } from "./modules/checkout/checkout.module";
import { DeliveryModule } from "./modules/delivery/delivery.module";
import { DiscountsModule } from "./modules/discounts/discounts.module";
import { HomePageModule } from "./modules/home-page/home-page.module";
import { JobsModule } from "./modules/jobs/jobs.module";
import { MailModule } from "./modules/mail/mail.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PayoutsModule } from "./modules/payouts/payouts.module";
import { PrismaModule } from "./modules/prisma/prisma.module";
import { ProblemsModule } from "./modules/problems/problems.module";
import { ProductsModule } from "./modules/products/products.module";
import { ReturnsModule } from "./modules/returns/returns.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { SalePricesModule } from "./modules/sale-prices/sale-prices.module";
import { SavedModule } from "./modules/saved/saved.module";
import { SellerApplicationsModule } from "./modules/seller-applications/seller-applications.module";
import { SellerDashboardModule } from "./modules/seller-dashboard/seller-dashboard.module";
import { SellerOrdersModule } from "./modules/seller-orders/seller-orders.module";
import { SellerProductsModule } from "./modules/seller-products/seller-products.module";
import { SellerUploadsModule } from "./modules/seller-uploads/seller-uploads.module";
import { SitemapModule } from "./modules/sitemap/sitemap.module";
import { StallsModule } from "./modules/stalls/stalls.module";
import { StockAlertsModule } from "./modules/stock-alerts/stock-alerts.module";
import { FeesModule } from "./modules/fees/fees.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { TaxModule } from "./modules/tax/tax.module";
import { TeamModule } from "./modules/team/team.module";
import { UsersModule } from "./modules/users/users.module";
import { VisitsModule } from "./modules/visits/visits.module";

const nodeEnv = process.env.NODE_ENV?.trim() || "development";

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [`.env.${nodeEnv}`, ".env"],
      isGlobal: true,
      validate: validateEnv
    }),
    PrismaModule,
    SecurityLoggingModule,
    MailModule,
    JobsModule,
    AuthModule,
    CartModule,
    ChatsModule,
    CheckoutModule,
    DeliveryModule,
    DiscountsModule,
    NotificationsModule,
    OrdersModule,
    PayoutsModule,
    ProblemsModule,
    ReturnsModule,
    CategoriesModule,
    AdminCategoriesModule,
    AdminDashboardModule,
    AdminOrdersModule,
    AdminSellerApplicationsModule,
    AdminProductsModule,
    ReviewsModule,
    SalePricesModule,
    SellerApplicationsModule,
    SellerDashboardModule,
    SellerOrdersModule,
    SellerProductsModule,
    ProductsModule,
    HomePageModule,
    StallsModule,
    SavedModule,
    StockAlertsModule,
    SitemapModule,
    SellerUploadsModule,
    FeesModule,
    ReportsModule,
    TaxModule,
    TeamModule,
    UsersModule,
    VisitsModule
  ],
  controllers: [AppController]
})
export class AppModule {}
