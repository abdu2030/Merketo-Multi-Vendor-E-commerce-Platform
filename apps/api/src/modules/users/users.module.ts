import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { CloseAccountService } from "./close-account.service";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [UsersController],
  providers: [CloseAccountService, UsersService]
})
export class UsersModule {}
