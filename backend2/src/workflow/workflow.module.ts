import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { LedgerModule } from "../ledger/ledger.module";
import { PendingApprovalsService } from "./pending-approvals.service";
import { WorkflowController } from "./workflow.controller";
import { WorkflowService } from "./workflow.service";

@Module({
  imports: [DatabaseModule, LedgerModule],
  controllers: [WorkflowController],
  providers: [WorkflowService, PendingApprovalsService],
  exports: [WorkflowService],
})
export class WorkflowModule {}
