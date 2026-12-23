import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ProductsModule } from "../products/products.module";
import { FollowsController } from "./follows.controller";
import { FollowsService } from "./follows.service";
import { StallsController } from "./stalls.controller";
import { StallsService } from "./stalls.service";

@Module({
  imports: [PrismaModule, ProductsModule],
  controllers: [StallsController, FollowsController],
  providers: [StallsService, FollowsService]
})
export class StallsModule {}
