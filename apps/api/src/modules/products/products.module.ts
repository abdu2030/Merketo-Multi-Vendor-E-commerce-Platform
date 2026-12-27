import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { EmptySearchCleaner } from "./empty-search-cleaner.service";
import { ProductsController } from "./products.controller";
import { ProductsService } from "./products.service";
import { SearchController } from "./search.controller";

@Module({
  imports: [PrismaModule],
  controllers: [ProductsController, SearchController],
  providers: [EmptySearchCleaner, ProductsService],
  exports: [ProductsService]
})
export class ProductsModule {}
