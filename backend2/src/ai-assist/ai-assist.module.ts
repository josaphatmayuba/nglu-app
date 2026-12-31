import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { AiAssistController } from "./ai-assist.controller";
import { AiAssistService } from "./ai-assist.service";

@Module({ imports: [DatabaseModule], controllers: [AiAssistController], providers: [AiAssistService] })
export class AiAssistModule {}
