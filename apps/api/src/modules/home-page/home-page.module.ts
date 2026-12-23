import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ProductsModule } from "../products/products.module";
import { HomePageController } from "./home-page.controller";
import { HomePageService } from "./home-page.service";

@Module({
  imports: [PrismaModule, ProductsModule],
  controllers: [HomePageController],
  providers: [HomePageService]
})
export class HomePageModule {}
