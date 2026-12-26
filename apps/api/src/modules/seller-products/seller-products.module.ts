import { Module } from "@nestjs/common";
import { CloudinaryModule } from "../cloudinary/cloudinary.module";
import { SellerProductsController } from "./seller-products.controller";
import { SellerProductsService } from "./seller-products.service";

@Module({
  imports: [CloudinaryModule],
  controllers: [SellerProductsController],
  providers: [SellerProductsService]
})
export class SellerProductsModule {}
