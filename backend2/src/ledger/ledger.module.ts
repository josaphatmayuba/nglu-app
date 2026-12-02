import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { ExchangeService } from "./exchange.service";
import { LedgerController } from "./ledger.controller";
import { LedgerService } from "./ledger.service";
import { TreasuryResolver } from "./treasury-resolver";
import { TreasuryService } from "./treasury.service";

@Module({
  imports: [DatabaseModule],
  controllers: [LedgerController],
  providers: [LedgerService, ExchangeService, TreasuryResolver, TreasuryService],
  exports: [LedgerService, ExchangeService, TreasuryResolver, TreasuryService],
})
export class LedgerModule {}
