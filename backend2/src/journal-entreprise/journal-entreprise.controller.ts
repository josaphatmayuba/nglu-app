import {
  Body, Controller, Delete, Get, Param, ParseIntPipe,
  Patch, Post, Put, Query, Res, UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import {
  CreateJournalEventDto, UpdateJournalEventDto, QueryJournalEventsDto,
  CreateJournalTaskDto, UpdateJournalTaskDto, QueryJournalTasksDto,
  CreateAttachmentDto, UpdateJournalSettingsDto,
} from "./dto/journal.dto";
import { JournalEntrepriseService } from "./journal-entreprise.service";

@ApiTags("journal-entreprise")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("journal-entreprise")
export class JournalEntrepriseController {
  constructor(private readonly svc: JournalEntrepriseService) {}

  // ── Dashboard ──────────────────────────────────────────────────────────────
  @Get("dashboard")
  @ApiOperation({ summary: "Tableau de bord Journal" })
  getDashboard(@CurrentOrg() orgId: number) {
    return this.svc.getDashboard(orgId);
  }

  // ── Événements ─────────────────────────────────────────────────────────────
  @Get("events")
  @ApiOperation({ summary: "Liste des événements" })
  findEvents(@Query() query: QueryJournalEventsDto, @CurrentOrg() orgId: number) {
    return this.svc.findEvents(query, orgId);
  }

  @Get("events/calendar")
  @ApiOperation({ summary: "Événements du mois (vue calendrier)" })
  getCalendar(@Query("year") year: string, @Query("month") month: string, @CurrentOrg() orgId: number) {
    return this.svc.getCalendar(parseInt(year, 10), parseInt(month, 10), orgId);
  }

  @Get("events/:id")
  @ApiOperation({ summary: "Détail d'un événement" })
  findEvent(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.svc.findEvent(id, orgId);
  }

  @Post("events")
  @ApiOperation({ summary: "Créer un événement" })
  createEvent(@Body() dto: CreateJournalEventDto, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.createEvent(dto, orgId, userId);
  }

  @Put("events/:id")
  @ApiOperation({ summary: "Modifier un événement" })
  updateEvent(@Param("id", ParseIntPipe) id: number, @Body() dto: UpdateJournalEventDto, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.updateEvent(id, dto, orgId, userId);
  }

  @Delete("events/:id")
  @ApiOperation({ summary: "Supprimer un événement (soft delete)" })
  deleteEvent(@Param("id", ParseIntPipe) id: number, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.deleteEvent(id, orgId, userId);
  }

  @Patch("events/:id/pin")
  @ApiOperation({ summary: "Épingler un événement" })
  pinEvent(@Param("id", ParseIntPipe) id: number, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.pinEvent(id, true, orgId, userId);
  }

  @Patch("events/:id/unpin")
  @ApiOperation({ summary: "Désépingler un événement" })
  unpinEvent(@Param("id", ParseIntPipe) id: number, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.pinEvent(id, false, orgId, userId);
  }

  // ── Pièces jointes ─────────────────────────────────────────────────────────
  @Get("events/:id/attachments")
  @ApiOperation({ summary: "Pièces jointes d'un événement" })
  getAttachments(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.svc.getAttachments(id, orgId);
  }

  @Post("events/:id/attachments")
  @ApiOperation({ summary: "Ajouter une pièce jointe" })
  addAttachment(@Param("id", ParseIntPipe) id: number, @Body() dto: CreateAttachmentDto, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.addAttachment(id, dto, orgId, userId);
  }

  @Delete("attachments/:id")
  @ApiOperation({ summary: "Supprimer une pièce jointe" })
  deleteAttachment(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.svc.deleteAttachment(id, orgId);
  }

  // ── Tâches ─────────────────────────────────────────────────────────────────
  @Get("tasks")
  @ApiOperation({ summary: "Liste des tâches" })
  findTasks(@Query() query: QueryJournalTasksDto, @CurrentOrg() orgId: number) {
    return this.svc.findTasks(query, orgId);
  }

  @Get("tasks/:id")
  @ApiOperation({ summary: "Détail d'une tâche" })
  findTask(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.svc.findTask(id, orgId);
  }

  @Post("tasks")
  @ApiOperation({ summary: "Créer une tâche" })
  createTask(@Body() dto: CreateJournalTaskDto, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.createTask(dto, orgId, userId);
  }

  @Put("tasks/:id")
  @ApiOperation({ summary: "Modifier une tâche" })
  updateTask(@Param("id", ParseIntPipe) id: number, @Body() dto: UpdateJournalTaskDto, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.updateTask(id, dto, orgId, userId);
  }

  @Patch("tasks/:id/toggle")
  @ApiOperation({ summary: "Cocher / décocher une tâche" })
  toggleTask(@Param("id", ParseIntPipe) id: number, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.toggleTask(id, orgId, userId);
  }

  @Delete("tasks/:id")
  @ApiOperation({ summary: "Supprimer une tâche (soft delete)" })
  deleteTask(@Param("id", ParseIntPipe) id: number, @CurrentUserId() userId: number, @CurrentOrg() orgId: number) {
    return this.svc.deleteTask(id, orgId, userId);
  }

  // ── Export ─────────────────────────────────────────────────────────────────
  @Get("export/csv")
  @ApiOperation({ summary: "Exporter les événements en CSV" })
  async exportCsv(@Query() query: QueryJournalEventsDto, @CurrentOrg() orgId: number, @Res() res: Response) {
    const csv = await this.svc.exportEvents(query, "csv", orgId);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="journal-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csv);
  }

  @Get("export/json")
  @ApiOperation({ summary: "Exporter les événements en JSON" })
  async exportJson(@Query() query: QueryJournalEventsDto, @CurrentOrg() orgId: number) {
    return this.svc.exportEvents(query, "json", orgId);
  }

  // ── Audit ──────────────────────────────────────────────────────────────────
  @Get("audit")
  @ApiOperation({ summary: "Journal d'audit" })
  getAuditLog(@Query("q") q: string, @Query("limit") limit: string, @Query("offset") offset: string, @CurrentOrg() orgId: number) {
    return this.svc.getAuditLog({ q, limit: limit ? parseInt(limit, 10) : 30, offset: offset ? parseInt(offset, 10) : 0 }, orgId);
  }

  // ── Paramètres ─────────────────────────────────────────────────────────────
  @Get("settings")
  @ApiOperation({ summary: "Paramètres du journal" })
  getSettings(@CurrentOrg() orgId: number) {
    return this.svc.getSettings(orgId);
  }

  @Put("settings")
  @ApiOperation({ summary: "Mettre à jour les paramètres" })
  updateSettings(@Body() dto: UpdateJournalSettingsDto, @CurrentOrg() orgId: number) {
    return this.svc.updateSettings(dto, orgId);
  }
}
