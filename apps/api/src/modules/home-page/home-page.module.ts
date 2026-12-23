import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { CloudinaryModule } from "../cloudinary/cloudinary.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ProductsModule } from "../products/products.module";
import { AdminHomePageController } from "./admin-home-page.controller";
import { AdminHomePageService } from "./admin-home-page.service";
import { HomePageController } from "./home-page.controller";
import { HomePageService } from "./home-page.service";

@Module({
  imports: [PrismaModule, ProductsModule, CloudinaryModule, AuditLogsModule],
  controllers: [HomePageController, AdminHomePageController],
  providers: [HomePageService, AdminHomePageService],
  exports: [HomePageService]
})
export class HomePageModule {}
