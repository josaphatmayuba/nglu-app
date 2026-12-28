import { BadRequestException, Body, ForbiddenException, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Request, Response } from "express";
import { Throttle } from "@nestjs/throttler";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { HrAccessService } from "./hr-access.service";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import {
  awardHistories,
  awards,
  designationHistories,
  designations,
  hrCandidates,
  hrContracts,
  hrAttendances,
  hrDocuments,
  hrEmployeeRequests,
  hrExpenseRequests,
  hrLeaveRequests,
  hrPayrolls,
  hrPerformanceReviews,
  hrProjectAssignments,
  hrProjects,
  hrRecruitmentOffers,
  hrSocialDeclarations,
  hrTrainingSessions,
  hrTimesheets,
  salaryHistories,
  shifts,
} from "../database/schema";
import {
  CreateAwardDto,
  CreateAwardHistoryDto,
  CreateDesignationDto,
  CreateDesignationHistoryDto,
  CreateHrContractDto,
  CreateHrAttendanceDto,
  CreateHrDocumentDto,
  GenerateHrDocumentDto,
  CreateHrEmployeeRequestDto,
  CreateHrExpenseRequestDto,
  CreateHrLeaveRequestDto,
  CreateHrPayrollDto,
  CreateHrPerformanceReviewDto,
  CreateHrProjectAssignmentDto,
  CreateHrProjectDto,
  CreateHrCandidateDto,
  UpdateHrCandidateDto,
  ConvertCandidateDto,
  CreateCandidateEvaluationDto,
  CreateHrRecruitmentOfferDto,
  CreateHrSocialDeclarationDto,
  CreateHrTrainingSessionDto,
  CreateHrTimesheetDto,
  CreateSalaryHistoryDto,
  CreateShiftDto,
  UpdateAwardDto,
  UpdateAwardHistoryDto,
  UpdateDesignationDto,
  UpdateDesignationHistoryDto,
  UpdateHrContractDto,
  UpdateHrAttendanceDto,
  UpdateHrDocumentDto,
  UpdateHrEmployeeRequestDto,
  UpdateHrExpenseRequestDto,
  UpdateHrLeaveRequestDto,
  UpdateHrPayrollDto,
  UpdateHrPerformanceReviewDto,
  UpdateHrProjectAssignmentDto,
  UpdateHrProjectDto,
  UpdateHrRecruitmentOfferDto,
  UpdateHrSocialDeclarationDto,
  UpdateHrTrainingSessionDto,
  UpdateHrTimesheetDto,
  UpdateSalaryHistoryDto,
  UpdateShiftDto,
  HrAiChatDto,
  PayrollApprovalDto,
  CreateHrPersonalDocumentDto,
  CreateHrTaxRuleDto,
  UpdateHrTaxRuleDto,
  CreateHrPublicHolidayDto,
  UpdateHrPublicHolidayDto,
  CreateHrLeaveEntitlementDto,
  UpdateHrLeaveEntitlementDto,
} from "./dto/hr.dto";
import { HrService } from "./hr.service";

// Permissions RH (migration 0355). Les permissions historiques (designation, shift, award, salaryHistory...) restent acceptees.
const HR_READ = "readAll-hr";
const HR_CREATE = "create-hr";
const HR_UPDATE = "update-hr";
const HR_DELETE = "delete-hr";
const HR_APPROVE = "approve-hr";

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 60 } })
@ApiTags("hr")
@Controller("hr")
export class HrController {
  constructor(private readonly service: HrService) {}

  @Permissions(HR_READ)
  @Get("staff-overview")
  staffOverview(@CurrentOrg() orgId: number) {
    return this.service.staffOverview(orgId);
  }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("designation")
@Controller("designation")
export class DesignationController {
  constructor(private readonly service: HrService) {}

  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listDesignations(q, orgId); }
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findDesignation(id, orgId); }
  @Permissions("create-designation", HR_CREATE)
  @Post() create(@Body() body: CreateDesignationDto, @Query() q: Record<string, string>, @CurrentOrg() orgId: number) {
    if (q["query"] === "createmany") return Promise.all([body].map((item) => this.service.createDesignation(item, orgId)));
    return this.service.createDesignation(body, orgId);
  }
  @Permissions("update-designation", HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateDesignationDto, @CurrentOrg() orgId: number) { return this.service.updateDesignation(id, body, orgId); }
  @Permissions("update-designation", HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateDesignationDto, @CurrentOrg() orgId: number) { return this.service.updateDesignation(id, body, orgId); }
  @Permissions("delete-designation", HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(designations, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("shift")
@Controller("shift")
export class ShiftController {
  constructor(private readonly service: HrService) {}

  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listShifts(q, orgId); }
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findShift(id, orgId); }
  @Permissions("create-shift", HR_CREATE)
  @Post() create(@Body() body: CreateShiftDto, @CurrentOrg() orgId: number) { return this.service.createShift(body, orgId); }
  @Permissions("update-shift", HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateShiftDto, @CurrentOrg() orgId: number) { return this.service.updateShift(id, body, orgId); }
  @Permissions("update-shift", HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateShiftDto, @CurrentOrg() orgId: number) { return this.service.updateShift(id, body, orgId); }
  @Permissions("delete-shift", HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(shifts, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-attendances")
@Controller("hr/attendances")
export class HrAttendanceController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listAttendances(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Permissions(HR_READ)
  @Get("summary") summary(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.attendanceSummary(q, orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findAttendance(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Post() async create(@Body() body: CreateHrAttendanceDto, @CurrentOrg() orgId: number, @Req() req: Request) {
    const me = this.access.actorId(req);
    // Sans droit de creation RH : saisie uniquement pour soi-meme, sans statut/decision imposes.
    const input = (await this.access.can(req, HR_CREATE)) ? body : ({ ...body, userId: me ?? undefined, status: undefined } as typeof body);
    return this.service.createAttendance(input, orgId);
  }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrAttendanceDto, @CurrentOrg() orgId: number) { return this.service.updateAttendance(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrAttendanceDto, @CurrentOrg() orgId: number) { return this.service.updateAttendance(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrAttendances, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("award")
@Controller("award")
export class AwardController {
  constructor(private readonly service: HrService) {}

  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listAwards(q, orgId); }
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findAward(id, orgId); }
  @Permissions("create-award", HR_CREATE)
  @Post() create(@Body() body: CreateAwardDto, @CurrentOrg() orgId: number) { return this.service.createAward(body, orgId); }
  @Permissions("update-award", HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateAwardDto, @CurrentOrg() orgId: number) { return this.service.updateAward(id, body, orgId); }
  @Permissions("update-award", HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateAwardDto, @CurrentOrg() orgId: number) { return this.service.updateAward(id, body, orgId); }
  @Permissions("delete-award", HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(awards, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("designation-history")
@Controller("designation-history")
export class DesignationHistoryController {
  constructor(private readonly service: HrService) {}

  @Permissions("readAll-designationHistory", HR_READ)
  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listDesignationHistory(q, orgId); }
  @Permissions("readAll-designationHistory", HR_READ)
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findDesignationHistory(id, orgId); }
  @Permissions("create-designationHistory", HR_CREATE)
  @Post() create(@Body() body: CreateDesignationHistoryDto, @CurrentOrg() orgId: number) { return this.service.createDesignationHistory(body, orgId); }
  @Permissions("update-designationHistory", HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateDesignationHistoryDto, @CurrentOrg() orgId: number) { return this.service.updateDesignationHistory(id, body, orgId); }
  @Permissions("delete-designationHistory", HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(designationHistories, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("salary-history")
@Controller("salary-history")
export class SalaryHistoryController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listSalaryHistory(await this.access.scopeQuery(req, q, "readAll-salaryHistory", HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findSalaryHistory(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, "readAll-salaryHistory", HR_READ); return row; }
  @Permissions("create-salaryHistory", HR_CREATE)
  @Post() create(@Body() body: CreateSalaryHistoryDto, @CurrentOrg() orgId: number) { return this.service.createSalaryHistory(body, orgId); }
  @Permissions("approve-salaryHistory", HR_APPROVE)
  @Post(":id/approve") approve(@Param("id", ParseIntPipe) id: number, @Body() body: { comment?: string }, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.approveSalary(id, body?.comment, orgId, this.access.actorId(req) ?? undefined); }
  @Permissions("update-salaryHistory", HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateSalaryHistoryDto, @CurrentOrg() orgId: number) { return this.service.updateSalaryHistory(id, body, orgId); }
  @Permissions("delete-salaryHistory", HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(salaryHistories, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-payrolls")
@Controller("hr/payrolls")
export class HrPayrollController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  // Id de l'utilisateur authentifié (JWT), source fiable pour les approbations.
  private actorId(req: Request): number | null {
    const sub = (req as unknown as { user?: { sub?: number } }).user?.sub;
    return typeof sub === "number" ? sub : null;
  }

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listPayrolls(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Permissions(HR_READ)
  @Get("summary") summary(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.payrollSummary(q, orgId); }
  @Permissions(HR_READ)
  @Get("generate") generate(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.generatePayroll(q, orgId); }
  @Permissions(HR_CREATE)
  @Post("generate-month") generateMonth(@Body() body: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.generateMonthPayrolls(body ?? {}, orgId); }
  @Permissions(HR_UPDATE)
  @Post(":id/send-email") sendEmail(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.sendPayrollByEmail(id, orgId); }
  @Get(":id/html") async html(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request, @Res() res: Response) {
    const payroll = await this.service.findPayroll(id, orgId);
    await this.access.assertOwnOrCan(req, (payroll as any).userId, HR_READ);
    const html = await this.service.payrollPdfHtml(id, orgId);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `inline; filename="fiche-paie-${id}.html"`);
    res.send(html);
  }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findPayroll(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrPayrollDto, @CurrentOrg() orgId: number) { return this.service.createPayroll(body, orgId); }
  @Permissions(HR_UPDATE)
  @Post(":id/submit") submit(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.submitPayroll(id, this.actorId(req) ?? body.approvedBy, orgId); }
  @Post(":id/approve") async approve(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @Req() req: Request, @CurrentOrg() orgId: number) { return this.service.approvePayroll(id, this.actorId(req) ?? body.approvedBy, body.comment, orgId, await this.access.can(req, HR_APPROVE)); }
  @Post(":id/reject") async reject(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @Req() req: Request, @CurrentOrg() orgId: number) { return this.service.rejectPayroll(id, this.actorId(req) ?? body.approvedBy, body.comment, orgId, await this.access.can(req, HR_APPROVE)); }
  @Permissions(HR_APPROVE)
  @Post(":id/pay") pay(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.markPayrollPaid(id, this.actorId(req) ?? body.approvedBy, orgId, body.paymentMethod); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrPayrollDto, @CurrentOrg() orgId: number) { return this.service.updatePayroll(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrPayrollDto, @CurrentOrg() orgId: number) { return this.service.updatePayroll(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.deletePayroll(id, orgId, this.actorId(req)); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-projects")
@Controller("hr/projects")
export class HrProjectController {
  constructor(private readonly service: HrService) {}

  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listProjects(q, orgId); }
  @Permissions(HR_READ)
  @Get("report") report(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.projectAnalytics(q, orgId); }
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findProject(id, orgId); }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrProjectDto, @CurrentOrg() orgId: number) { return this.service.createProject(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrProjectDto, @CurrentOrg() orgId: number) { return this.service.updateProject(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrProjectDto, @CurrentOrg() orgId: number) { return this.service.updateProject(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrProjects, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-project-assignments")
@Controller("hr/project-assignments")
export class HrProjectAssignmentController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listProjectAssignments(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findProjectAssignment(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrProjectAssignmentDto, @CurrentOrg() orgId: number) { return this.service.createProjectAssignment(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrProjectAssignmentDto, @CurrentOrg() orgId: number) { return this.service.updateProjectAssignment(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrProjectAssignmentDto, @CurrentOrg() orgId: number) { return this.service.updateProjectAssignment(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrProjectAssignments, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("award-history")
@Controller("award-history")
export class AwardHistoryController {
  constructor(private readonly service: HrService) {}

  @Permissions("readAll-awardHistory", HR_READ)
  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listAwardHistory(q, orgId); }
  @Permissions("readAll-awardHistory", HR_READ)
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findAwardHistory(id, orgId); }
  @Permissions("create-awardHistory", HR_CREATE)
  @Post() create(@Body() body: CreateAwardHistoryDto, @CurrentOrg() orgId: number) { return this.service.createAwardHistory(body, orgId); }
  @Permissions("update-awardHistory", HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateAwardHistoryDto, @CurrentOrg() orgId: number) { return this.service.updateAwardHistory(id, body, orgId); }
  @Permissions("delete-awardHistory", HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(awardHistories, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-leave-requests")
@Controller("hr/leave-requests")
export class HrLeaveRequestController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listLeaveRequests(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Permissions(HR_READ)
  @Get("summary") summary(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.leaveSummary(q, orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findLeaveRequest(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Post() async create(@Body() body: CreateHrLeaveRequestDto, @CurrentOrg() orgId: number, @Req() req: Request) {
    const me = this.access.actorId(req);
    // Sans droit de creation RH : saisie uniquement pour soi-meme, sans statut/decision imposes.
    const input = (await this.access.can(req, HR_CREATE)) ? body : ({ ...body, userId: me ?? undefined, status: undefined } as typeof body);
    return this.service.createLeaveRequest(input, orgId);
  }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrLeaveRequestDto, @CurrentOrg() orgId: number) { return this.service.updateLeaveRequest(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrLeaveRequestDto, @CurrentOrg() orgId: number) { return this.service.updateLeaveRequest(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteLeaveRequest(id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-contracts")
@Controller("hr/contracts")
export class HrContractController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listContracts(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findContract(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrContractDto, @CurrentOrg() orgId: number) { return this.service.createContract(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrContractDto, @CurrentOrg() orgId: number) { return this.service.updateContract(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrContractDto, @CurrentOrg() orgId: number) { return this.service.updateContract(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrContracts, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-documents")
@Controller("hr/documents")
export class HrDocumentController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  private actorId(req: Request): number | null {
    const sub = (req as unknown as { user?: { sub?: number } }).user?.sub;
    return typeof sub === "number" ? sub : null;
  }

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listDocuments(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Permissions(HR_READ)
  @Get("summary") summary(@CurrentOrg() orgId: number) { return this.service.documentSummary(orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findDocument(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrDocumentDto, @CurrentOrg() orgId: number) { return this.service.createDocument(body, orgId); }
  @Permissions(HR_CREATE)
  @Post("generate") generate(@Body() body: GenerateHrDocumentDto, @CurrentOrg() orgId: number) { return this.service.generateDocument(body, orgId); }
  @Permissions(HR_UPDATE)
  @Post(":id/send-email") sendEmail(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.sendDocumentByEmail(id, orgId); }
  @Permissions(HR_UPDATE)
  @Post(":id/submit") submit(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @Req() req: Request, @CurrentOrg() orgId: number) { return this.service.submitDocument(id, this.actorId(req) ?? body.approvedBy, orgId); }
  @Permissions(HR_APPROVE)
  @Post(":id/approve") approve(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @Req() req: Request, @CurrentOrg() orgId: number) { return this.service.approveDocument(id, this.actorId(req) ?? body.approvedBy, body.comment, orgId); }
  @Permissions(HR_APPROVE)
  @Post(":id/reject") reject(@Param("id", ParseIntPipe) id: number, @Body() body: PayrollApprovalDto, @Req() req: Request, @CurrentOrg() orgId: number) { return this.service.rejectDocument(id, this.actorId(req) ?? body.approvedBy, body.comment, orgId); }
  @Permissions(HR_APPROVE)
  @Post(":id/sign") sign(@Param("id", ParseIntPipe) id: number, @Body() body: { signedBy: string }, @CurrentOrg() orgId: number) { return this.service.signDocument(id, body.signedBy, orgId); }
  @Get(":id/verify") async verify(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const doc = await this.service.findDocument(id, orgId); await this.access.assertOwnOrCan(req, (doc as any).userId, HR_READ); return this.service.verifyDocumentSignature(id, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrDocumentDto, @CurrentOrg() orgId: number) { return this.service.updateDocument(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrDocumentDto, @CurrentOrg() orgId: number) { return this.service.updateDocument(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrDocuments, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-expense-requests")
@Controller("hr/expense-requests")
export class HrExpenseRequestController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listExpenseRequests(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findExpenseRequest(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Post() async create(@Body() body: CreateHrExpenseRequestDto, @CurrentOrg() orgId: number, @Req() req: Request) {
    const me = this.access.actorId(req);
    // Sans droit de creation RH : saisie uniquement pour soi-meme, sans statut/decision imposes.
    const input = (await this.access.can(req, HR_CREATE)) ? body : ({ ...body, userId: me ?? undefined, status: undefined } as typeof body);
    return this.service.createExpenseRequest(input, orgId);
  }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrExpenseRequestDto, @CurrentOrg() orgId: number) { return this.service.updateExpenseRequest(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrExpenseRequestDto, @CurrentOrg() orgId: number) { return this.service.updateExpenseRequest(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrExpenseRequests, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-social-declarations")
@Controller("hr/social-declarations")
export class HrSocialDeclarationController {
  constructor(private readonly service: HrService) {}

  @Permissions(HR_READ)
  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listSocialDeclarations(q, orgId); }
  @Permissions(HR_READ)
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findSocialDeclaration(id, orgId); }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrSocialDeclarationDto, @CurrentOrg() orgId: number) { return this.service.createSocialDeclaration(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrSocialDeclarationDto, @CurrentOrg() orgId: number) { return this.service.updateSocialDeclaration(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrSocialDeclarationDto, @CurrentOrg() orgId: number) { return this.service.updateSocialDeclaration(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrSocialDeclarations, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-performance-reviews")
@Controller("hr/performance-reviews")
export class HrPerformanceReviewController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listPerformanceReviews(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findPerformanceReview(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrPerformanceReviewDto, @CurrentOrg() orgId: number) { return this.service.createPerformanceReview(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrPerformanceReviewDto, @CurrentOrg() orgId: number) { return this.service.updatePerformanceReview(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrPerformanceReviewDto, @CurrentOrg() orgId: number) { return this.service.updatePerformanceReview(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrPerformanceReviews, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-training-sessions")
@Controller("hr/training-sessions")
export class HrTrainingSessionController {
  constructor(private readonly service: HrService) {}

  @Permissions(HR_READ)
  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listTrainingSessions(q, orgId); }
  @Permissions(HR_READ)
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findTrainingSession(id, orgId); }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrTrainingSessionDto, @CurrentOrg() orgId: number) { return this.service.createTrainingSession(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrTrainingSessionDto, @CurrentOrg() orgId: number) { return this.service.updateTrainingSession(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrTrainingSessionDto, @CurrentOrg() orgId: number) { return this.service.updateTrainingSession(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrTrainingSessions, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-timesheets")
@Controller("hr/timesheets")
export class HrTimesheetController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listTimesheets(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findTimesheet(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Post() async create(@Body() body: CreateHrTimesheetDto, @CurrentOrg() orgId: number, @Req() req: Request) {
    const me = this.access.actorId(req);
    // Sans droit de creation RH : saisie uniquement pour soi-meme, sans statut/decision imposes.
    const input = (await this.access.can(req, HR_CREATE)) ? body : ({ ...body, userId: me ?? undefined, status: undefined } as typeof body);
    return this.service.createTimesheet(input, orgId);
  }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrTimesheetDto, @CurrentOrg() orgId: number) { return this.service.updateTimesheet(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrTimesheetDto, @CurrentOrg() orgId: number) { return this.service.updateTimesheet(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrTimesheets, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-employee-requests")
@Controller("hr/employee-requests")
export class HrEmployeeRequestController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  @Get() async list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number, @Req() req: Request) { return this.service.listEmployeeRequests(await this.access.scopeQuery(req, q, HR_READ), orgId); }
  @Get(":id") async one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) { const row = await this.service.findEmployeeRequest(id, orgId); await this.access.assertOwnOrCan(req, (row as any).userId, HR_READ); return row; }
  @Post() async create(@Body() body: CreateHrEmployeeRequestDto, @CurrentOrg() orgId: number, @Req() req: Request) {
    const me = this.access.actorId(req);
    // Sans droit de creation RH : saisie uniquement pour soi-meme, sans statut/decision imposes.
    const input = (await this.access.can(req, HR_CREATE)) ? body : ({ ...body, userId: me ?? undefined, status: undefined } as typeof body);
    return this.service.createEmployeeRequest(input, orgId);
  }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrEmployeeRequestDto, @CurrentOrg() orgId: number) { return this.service.updateEmployeeRequest(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrEmployeeRequestDto, @CurrentOrg() orgId: number) { return this.service.updateEmployeeRequest(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrEmployeeRequests, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-recruitment-offers")
@Controller("hr/recruitment-offers")
export class HrRecruitmentOfferController {
  constructor(private readonly service: HrService) {}

  @Permissions(HR_READ)
  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listRecruitmentOffers(q, orgId); }
  @Permissions(HR_READ)
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findRecruitmentOffer(id, orgId); }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrRecruitmentOfferDto, @CurrentOrg() orgId: number) { return this.service.createRecruitmentOffer(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrRecruitmentOfferDto, @CurrentOrg() orgId: number) { return this.service.updateRecruitmentOffer(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrRecruitmentOfferDto, @CurrentOrg() orgId: number) { return this.service.updateRecruitmentOffer(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrRecruitmentOffers, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("hr-candidates")
@Controller("hr/candidates")
export class HrCandidateController {
  constructor(private readonly service: HrService) {}

  @Permissions(HR_READ)
  @Get("summary") summary(@CurrentOrg() orgId: number) { return this.service.candidateSummary(orgId); }
  @Permissions(HR_READ)
  @Get() list(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listCandidates(q, orgId); }
  @Permissions(HR_READ)
  @Get(":id") one(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findCandidate(id, orgId); }
  @Permissions(HR_CREATE)
  @Post() create(@Body() body: CreateHrCandidateDto, @CurrentOrg() orgId: number) { return this.service.createCandidate(body, orgId); }
  @Permissions(HR_UPDATE)
  @Put(":id") update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrCandidateDto, @CurrentOrg() orgId: number) { return this.service.updateCandidate(id, body, orgId); }
  @Permissions(HR_UPDATE)
  @Patch(":id") patch(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrCandidateDto, @CurrentOrg() orgId: number) { return this.service.updateCandidate(id, body, orgId); }
  @Permissions(HR_CREATE)
  @Post(":id/convert") convert(@Param("id", ParseIntPipe) id: number, @Body() body: ConvertCandidateDto, @CurrentOrg() orgId: number) { return this.service.convertCandidateToEmployee(id, body, orgId); }

  @Permissions(HR_CREATE)
  @Post(":id/upload")
  @UseInterceptors(FileInterceptor("file", {
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
      allowed.includes(file.mimetype) ? cb(null, true) : cb(new BadRequestException("Format non autorisé. Formats acceptés : JPEG, PNG, WebP, PDF."), false);
    },
  }))
  upload(@Param("id", ParseIntPipe) id: number, @UploadedFile() file: any, @Body("kind") kind: string, @CurrentOrg() orgId: number) {
    if (!file) throw new BadRequestException("Aucun fichier reçu.");
    return this.service.uploadCandidateFile(id, file, kind || "cv", orgId);
  }

  @Permissions(HR_READ)
  @Get(":id/files/:kind")
  async candidateFile(
    @Param("id", ParseIntPipe) id: number,
    @Param("kind") kind: string,
    @CurrentOrg() orgId: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.service.candidateFileFile(id, kind, orgId);
    res.set({
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${file.originalName.replace(/["\\\r\n]/g, "")}"`,
      "Cache-Control": "private, no-store",
      ...(file.contentLength ? { "Content-Length": String(file.contentLength) } : {}),
    });
    return new StreamableFile(file.body);
  }

  @Permissions(HR_READ)
  @Get(":id/evaluations") listEvaluations(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.listCandidateEvaluations(id, orgId); }
  @Permissions(HR_CREATE)
  @Post(":id/evaluations") createEvaluation(@Param("id", ParseIntPipe) id: number, @Body() body: CreateCandidateEvaluationDto, @CurrentOrg() orgId: number) { return this.service.createCandidateEvaluation(id, body, orgId); }
  @Permissions(HR_DELETE)
  @Delete(":id/evaluations/:evalId") deleteEvaluation(@Param("id", ParseIntPipe) id: number, @Param("evalId", ParseIntPipe) evalId: number, @CurrentOrg() orgId: number) { return this.service.deleteCandidateEvaluation(id, evalId, orgId); }

  @Permissions(HR_DELETE)
  @Delete(":id") delete(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteRow(hrCandidates, id, orgId); }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 20 } })
@ApiTags("hr-ai")
@Controller("hr/ai")
export class HrAiController {
  constructor(private readonly service: HrService) {}

  @Permissions(HR_READ)
  @Get("context") context(@CurrentOrg() orgId: number) { return this.service.aiContext(orgId); }
  @Permissions(HR_READ)
  @Post("chat") chat(@Body() body: HrAiChatDto, @Req() req: Request, @CurrentOrg() orgId: number) {
    const sub = (req as unknown as { user?: { sub?: number } }).user?.sub;
    return this.service.aiChat(body.message, body.context, typeof sub === "number" ? sub : null, orgId);
  }
}

@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Throttle({ default: { ttl: 60000, limit: 20 } })
@ApiTags("hr-employees")
@Controller("hr/employees")
export class HrEmployeesController {
  constructor(private readonly service: HrService, private readonly access: HrAccessService) {}

  // Self-service : l'employe agit sur ses propres donnees ; sinon la permission RH est requise.
  private async assertSelfOr(req: Request, userId: number, perm: string) {
    if (this.access.actorId(req) === userId) return;
    if (!(await this.access.can(req, perm))) throw new ForbiddenException("Missing permission.");
  }

  @Post(":id/photo")
  @UseInterceptors(FileInterceptor("photo", {
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ["image/jpeg", "image/png", "image/webp"];
      allowed.includes(file.mimetype) ? cb(null, true) : cb(new BadRequestException("Format non autorisé. Formats acceptés : JPEG, PNG, WebP."), false);
    },
  }))
  async uploadPhoto(@Param("id", ParseIntPipe) id: number, @UploadedFile() file: any, @CurrentOrg() orgId: number, @Req() req: Request) {
    await this.assertSelfOr(req, id, HR_UPDATE);
    if (!file) throw new BadRequestException("Aucun fichier reçu.");
    return this.service.uploadEmployeePhoto(id, file, orgId);
  }

  @Get(":id/photo")
  async employeePhotoFile(
    @Param("id", ParseIntPipe) id: number,
    @CurrentOrg() orgId: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.service.employeePhotoFile(id, orgId);
    res.set({
      "Content-Type": file.mimeType,
      "Cache-Control": "private, max-age=300",
      ...(file.contentLength ? { "Content-Length": String(file.contentLength) } : {}),
    });
    return new StreamableFile(file.body);
  }

  @Get(":id/personal-documents")
  async listDocs(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @Req() req: Request) {
    await this.access.assertOwnOrCan(req, id, HR_READ);
    return this.service.listPersonalDocuments(id, orgId);
  }

  @Post(":id/personal-documents")
  @UseInterceptors(FileInterceptor("file", {
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
      allowed.includes(file.mimetype) ? cb(null, true) : cb(new BadRequestException("Format non autorisé. Formats acceptés : JPEG, PNG, WebP, PDF."), false);
    },
  }))
  async uploadDoc(
    @Param("id", ParseIntPipe) id: number,
    @UploadedFile() file: any,
    @Body() body: CreateHrPersonalDocumentDto,
    @CurrentOrg() orgId: number,
    @Req() req: Request,
  ) {
    await this.assertSelfOr(req, id, HR_CREATE);
    if (!file) throw new BadRequestException("Aucun fichier reçu.");
    return this.service.createPersonalDocument(file, { ...body, userId: id }, orgId);
  }

  @Get("personal-documents/:docId/file")
  async personalDocumentFile(
    @Param("docId", ParseIntPipe) docId: number,
    @CurrentOrg() orgId: number,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.access.assertOwnOrCan(req, await this.service.personalDocumentOwner(docId, orgId), HR_READ);
    const file = await this.service.personalDocumentFile(docId, orgId);
    res.set({
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${file.originalName.replace(/["\\\r\n]/g, "")}"`,
      "Cache-Control": "private, no-store",
      ...(file.contentLength ? { "Content-Length": String(file.contentLength) } : {}),
    });
    return new StreamableFile(file.body);
  }

  @Permissions(HR_DELETE)
  @Delete("personal-documents/:docId")
  deleteDoc(@Param("docId", ParseIntPipe) docId: number, @CurrentOrg() orgId: number) {
    return this.service.deletePersonalDocument(docId, orgId);
  }

  @Permissions(HR_READ)
  @Get("tax-rules")
  listTaxRules(@CurrentOrg() orgId: number) { return this.service.listTaxRules(orgId); }

  @Permissions(HR_READ)
  @Get("tax-rules/:id")
  findTaxRule(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findTaxRule(id, orgId); }

  @Permissions(HR_UPDATE)
  @Post("tax-rules")
  createTaxRule(@Body() body: CreateHrTaxRuleDto, @CurrentOrg() orgId: number) { return this.service.createTaxRule(body, orgId); }

  @Permissions(HR_UPDATE)
  @Patch("tax-rules/:id")
  updateTaxRule(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrTaxRuleDto, @CurrentOrg() orgId: number) { return this.service.updateTaxRule(id, body, orgId); }

  @Permissions(HR_UPDATE)
  @Delete("tax-rules/:id")
  deleteTaxRule(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteTaxRule(id, orgId); }

  @Get("public-holidays")
  listPublicHolidays(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listPublicHolidays(q, orgId); }

  @Get("public-holidays/:id")
  findPublicHoliday(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findPublicHoliday(id, orgId); }

  @Permissions(HR_UPDATE)
  @Post("public-holidays")
  createPublicHoliday(@Body() body: CreateHrPublicHolidayDto, @CurrentOrg() orgId: number) { return this.service.createPublicHoliday(body, orgId); }

  @Permissions(HR_UPDATE)
  @Patch("public-holidays/:id")
  updatePublicHoliday(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrPublicHolidayDto, @CurrentOrg() orgId: number) { return this.service.updatePublicHoliday(id, body, orgId); }

  @Permissions(HR_UPDATE)
  @Delete("public-holidays/:id")
  deletePublicHoliday(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deletePublicHoliday(id, orgId); }

  @Get("leave-entitlements")
  listLeaveEntitlements(@Query() q: Record<string, string>, @CurrentOrg() orgId: number) { return this.service.listLeaveEntitlements(q, orgId); }

  @Get("leave-entitlements/:id")
  findLeaveEntitlement(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.findLeaveEntitlement(id, orgId); }

  @Permissions(HR_UPDATE)
  @Post("leave-entitlements")
  createLeaveEntitlement(@Body() body: CreateHrLeaveEntitlementDto, @CurrentOrg() orgId: number) { return this.service.createLeaveEntitlement(body, orgId); }

  @Permissions(HR_UPDATE)
  @Patch("leave-entitlements/:id")
  updateLeaveEntitlement(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateHrLeaveEntitlementDto, @CurrentOrg() orgId: number) { return this.service.updateLeaveEntitlement(id, body, orgId); }

  @Permissions(HR_UPDATE)
  @Delete("leave-entitlements/:id")
  deleteLeaveEntitlement(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) { return this.service.deleteLeaveEntitlement(id, orgId); }

  @Permissions(HR_READ)
  @Get("payroll-lock-stage")
  getPayrollLockStage(@CurrentOrg() orgId: number) { return this.service.getPayrollLockStage(orgId); }

  @Permissions(HR_UPDATE)
  @Post("payroll-lock-stage")
  setPayrollLockStage(@Body("stage") stage: string, @CurrentOrg() orgId: number) { return this.service.setPayrollLockStage(stage, orgId); }
}
