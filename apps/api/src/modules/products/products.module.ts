import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ProductsController } from "./products.controller";
import { ProductsService } from "./products.service";
import { SearchController } from "./search.controller";

@Module({
  imports: [PrismaModule],
  controllers: [ProductsController, SearchController],
  providers: [ProductsService],
  exports: [ProductsService]
})
export class ProductsModule {}
