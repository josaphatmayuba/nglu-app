import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { FundMovementsQueryDto } from "../real-estate-funds/dto/fund.dto";
import { FundsService } from "../real-estate-funds/funds.service";
import { CreateSyndicDeclarationDto, RejectSyndicDeclarationDto, SyndicFundSettingsDto } from "./dto/syndic-declaration.dto";
import { CurrentSyndicAccess, CurrentSyndicPermissions, SyndicFundGuard, assertApprover, type SyndicFundAccess } from "./syndic-fund.guard";
import { SyndicDeclarationsService } from "./syndic-declarations.service";

// Espace gestionnaire syndic + validation par l organisation. Aucune permission propertyManagement ici :
// le role Gestionnaire syndic n a que readAll/create-syndicFund. Les fonds visibles sont fixes par SyndicFundGuard.
@Throttle({ default: { ttl: 60000, limit: 60 } })
@ApiTags("property-management-syndic")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, SyndicFundGuard)
@Controller("property-management/syndic")
export class SyndicManagerController {
  constructor(
    private readonly declarations: SyndicDeclarationsService,
    private readonly funds: FundsService,
  ) {}

  @ApiOperation({ summary: "Mes droits syndic (pour choisir l ecran : espace gestionnaire seul ou application complete)" })
  @Get("me")
  async me(@CurrentSyndicPermissions() p: { isSystem: boolean; perms: string[] }, @CurrentSyndicAccess() access: SyndicFundAccess) {
    const has = (n: string) => p.isSystem || p.perms.includes(n);
    const hasDomus = p.isSystem || p.perms.some((x) => x.endsWith("-propertyManagement"));
    const canRead = has("readAll-syndicFund");
    const canDeclare = has("create-syndicFund");
    return {
      canRead,
      canDeclare,
      canApprove: has("approve-syndicFund"),
      canManage: has("update-syndicFund"),
      hasDomus,
      managerOnly: canRead && canDeclare && !hasDomus,
      fundIds: access.all ? null : access.fundIds,
      currencies: canRead ? await this.declarations.activeCurrencies() : [],
    };
  }

  @ApiOperation({ summary: "Mes fonds syndic (ou tous pour un approbateur) avec solde par devise" })
  @Permissions("readAll-syndicFund")
  @Get("funds")
  myFunds(@CurrentOrg() orgId: number, @CurrentSyndicAccess() access: SyndicFundAccess) {
    return this.declarations.myFunds(orgId, access);
  }

  @ApiOperation({ summary: "Comptes pouvant etre gestionnaire d un fonds" })
  @Permissions("update-syndicFund")
  @Get("managers")
  managers(@CurrentOrg() orgId: number) {
    return this.declarations.managers(orgId);
  }

  @Permissions("readAll-syndicFund")
  @Get("funds/:fundId/movements")
  movements(@Param("fundId", ParseIntPipe) fundId: number, @Query() query: FundMovementsQueryDto, @CurrentOrg() orgId: number) {
    return this.funds.movements(fundId, query, orgId);
  }

  @ApiOperation({ summary: "Locataires du fonds : syndic du / paye / restant (jamais de loyer)" })
  @Permissions("readAll-syndicFund")
  @Get("funds/:fundId/tenants")
  tenants(@Param("fundId", ParseIntPipe) fundId: number, @CurrentOrg() orgId: number) {
    return this.declarations.tenants(fundId, orgId);
  }

  @ApiOperation({ summary: "Declarer un syndic recu, une depense ou un paiement du personnel (multipart, justificatif = champ proof)" })
  @Permissions("create-syndicFund")
  @UseInterceptors(FileInterceptor("proof", {
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
      if (allowed.includes(file.mimetype)) cb(null, true);
      else cb(new BadRequestException("Type de fichier non autorise. Formats acceptes : JPEG, PNG, WebP, PDF."), false);
    },
  }))
  @Post("funds/:fundId/declarations")
  declare(
    @Param("fundId", ParseIntPipe) fundId: number,
    @Body() body: CreateSyndicDeclarationDto,
    @UploadedFile() proof: any,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.declarations.create(fundId, body, orgId, userId, proof);
  }

  @ApiOperation({ summary: "Reglages du fonds : gestionnaire (1 seul) et validation requise" })
  @Permissions("update-syndicFund")
  @Patch("funds/:fundId/settings")
  settings(@Param("fundId", ParseIntPipe) fundId: number, @Body() body: SyndicFundSettingsDto, @CurrentOrg() orgId: number) {
    return this.funds.update(fundId, { managerUserId: body.managerUserId, requireApproval: body.requireApproval }, orgId);
  }

  @ApiOperation({ summary: "Declarations (filtre status, fundId) : les miennes, ou toutes pour un approbateur" })
  @Permissions("readAll-syndicFund")
  @Get("declarations")
  list(
    @Query("status") status: string | undefined,
    @Query("fundId") fundId: string | undefined,
    @CurrentOrg() orgId: number,
    @CurrentSyndicAccess() access: SyndicFundAccess,
  ) {
    return this.declarations.list(orgId, access, { status: status || undefined, fundId: fundId ? Number(fundId) : undefined });
  }

  @ApiOperation({ summary: "Justificatif d une declaration" })
  @Permissions("readAll-syndicFund")
  @Get("declarations/:id/proof")
  async proof(
    @Param("id", ParseIntPipe) id: number,
    @CurrentOrg() orgId: number,
    @CurrentSyndicAccess() access: SyndicFundAccess,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.declarations.proofFile(id, orgId, access);
    res.set({
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${file.originalName.replace(/["\\\r\n]/g, "")}"`,
      "Cache-Control": "private, no-store",
      ...(file.contentLength ? { "Content-Length": String(file.contentLength) } : {}),
    });
    return new StreamableFile(file.body);
  }

  @ApiOperation({ summary: "Approuver une declaration (idempotent) : applique les vrais chemins compta/fonds" })
  @Permissions("approve-syndicFund")
  @Post("declarations/:id/approve")
  approve(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentUserId() userId: number, @CurrentSyndicAccess() access: SyndicFundAccess) {
    assertApprover(access);
    return this.declarations.approve(id, orgId, userId);
  }

  @ApiOperation({ summary: "Rejeter une declaration (motif obligatoire), sans aucun effet comptable" })
  @Permissions("approve-syndicFund")
  @Post("declarations/:id/reject")
  reject(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: RejectSyndicDeclarationDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentSyndicAccess() access: SyndicFundAccess,
  ) {
    assertApprover(access);
    return this.declarations.reject(id, body.reason, orgId, userId);
  }
}
