import { Module } from "@nestjs/common";
import { DomusPropertyGuard } from "../auth/guards/domus-property.guard";
import { DatabaseModule } from "../database/database.module";
import { LedgerModule } from "../ledger/ledger.module";
import { OwnerRemittanceController } from "./owner-remittance.controller";
import { OwnerRemittanceService } from "./owner-remittance.service";

@Module({
  imports: [DatabaseModule, LedgerModule],
  controllers: [OwnerRemittanceController],
  providers: [OwnerRemittanceService, DomusPropertyGuard],
  exports: [OwnerRemittanceService],
})
export class OwnerRemittanceModule {}
