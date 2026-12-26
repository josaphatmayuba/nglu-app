import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { EntryDetailService } from "./entry-detail.service";
import { ExchangeService } from "./exchange.service";
import { LedgerController } from "./ledger.controller";
import { LedgerService } from "./ledger.service";
import { ManualApprovalService } from "./manual-approval.service";
import { TreasuryResolver } from "./treasury-resolver";
import { TreasuryService } from "./treasury.service";

@Module({
  imports: [DatabaseModule],
  controllers: [LedgerController],
  providers: [LedgerService, EntryDetailService, ManualApprovalService, ExchangeService, TreasuryResolver, TreasuryService],
  exports: [LedgerService, ExchangeService, TreasuryResolver, TreasuryService],
})
export class LedgerModule {}
