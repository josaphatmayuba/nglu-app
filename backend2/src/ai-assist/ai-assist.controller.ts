import { BadRequestException, Body, Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { AI_APPS, AiApp, AiAssistService } from "./ai-assist.service";

@Controller("ai-assist")
@UseGuards(JwtAuthGuard)
export class AiAssistController {
  constructor(private readonly service: AiAssistService) {}

  /** Reformule une phrase libre en commande de l'assistant local. Aucune donnee lue ni ecrite. */
  @Post("rewrite")
  @HttpCode(200)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  rewrite(@Body() body: { app?: string; question?: string; catalog?: string }) {
    const app = String(body?.app || "") as AiApp;
    if (!AI_APPS.includes(app)) throw new BadRequestException("App inconnue.");
    if (typeof body?.question !== "string" || !body.question.trim()) throw new BadRequestException("Question vide.");
    if (body.question.length > 500) throw new BadRequestException("Question trop longue (500 caracteres max).");
    if (body.catalog != null && typeof body.catalog !== "string") throw new BadRequestException("Catalogue invalide.");
    return this.service.rewrite(app, body.question, body.catalog || "");
  }
}
