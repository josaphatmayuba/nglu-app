import { Module } from "@nestjs/common";
import { DomusPropertyGuard } from "../auth/guards/domus-property.guard";
import { DatabaseModule } from "../database/database.module";
import { LedgerModule } from "../ledger/ledger.module";
import { FundsController } from "./funds.controller";
import { FundsService } from "./funds.service";

// Fonds syndic : module autonome (depend seulement de Database + Ledger) pour pouvoir etre
// importe plus tard par PropertyManagement et HR sans dependance circulaire.
@Module({
  imports: [DatabaseModule, LedgerModule],
  controllers: [FundsController],
  providers: [FundsService, DomusPropertyGuard],
  exports: [FundsService],
})
export class RealEstateFundsModule {}
