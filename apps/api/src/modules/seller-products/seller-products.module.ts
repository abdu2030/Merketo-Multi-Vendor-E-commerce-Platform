import { Module } from "@nestjs/common";
import { CloudinaryModule } from "../cloudinary/cloudinary.module";
import { SellerProductsController } from "./seller-products.controller";
import { SellerProductsService } from "./seller-products.service";
import { SellerStockService } from "./seller-stock.service";

@Module({
  imports: [CloudinaryModule],
  controllers: [SellerProductsController],
  providers: [SellerProductsService, SellerStockService]
})
export class SellerProductsModule {}
