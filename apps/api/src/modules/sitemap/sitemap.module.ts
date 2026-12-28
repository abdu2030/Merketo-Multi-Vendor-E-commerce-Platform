import { Module } from "@nestjs/common";
import { HomePageModule } from "../home-page/home-page.module";
import { PrismaModule } from "../prisma/prisma.module";
import { SitemapController } from "./sitemap.controller";
import { SitemapService } from "./sitemap.service";

@Module({
  imports: [HomePageModule, PrismaModule],
  controllers: [SitemapController],
  providers: [SitemapService]
})
export class SitemapModule {}
