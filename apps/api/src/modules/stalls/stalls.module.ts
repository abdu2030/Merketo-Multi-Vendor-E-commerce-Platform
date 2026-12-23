import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ProductsModule } from "../products/products.module";
import { StallsController } from "./stalls.controller";
import { StallsService } from "./stalls.service";

@Module({
  imports: [PrismaModule, ProductsModule],
  controllers: [StallsController],
  providers: [StallsService]
})
export class StallsModule {}
