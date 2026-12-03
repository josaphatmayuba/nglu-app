import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from "class-validator";
import { FUND_PAYMENT_METHODS } from "../../real-estate-funds/dto/fund.dto";
import { PROPERTY_EXPENSE_CATEGORIES } from "./property-management.dto";

export const SYNDIC_DECLARATION_KINDS = ["tenant_syndic", "expense", "staff_payment"] as const;
export type SyndicDeclarationKind = (typeof SYNDIC_DECLARATION_KINDS)[number];

/** Corps multipart (champ fichier : proof) ou JSON. Le montant reste une chaine decimale exacte (jamais arrondi). */
export class CreateSyndicDeclarationDto {
  @ApiProperty({ enum: SYNDIC_DECLARATION_KINDS })
  @IsIn(SYNDIC_DECLARATION_KINDS as unknown as string[])
  kind: SyndicDeclarationKind;

  @ApiProperty({ example: "50.00" })
  @Transform(({ value }) => (value == null ? value : String(value).trim().replace(",", ".")))
  @Matches(/^\d{1,13}(\.\d{1,2})?$/, { message: "Montant invalide (2 decimales maximum)." })
  amount: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  currencyId: number;

  @ApiProperty({ example: "2026-12-03" })
  @IsDateString()
  declaredDate: string;

  @ApiPropertyOptional({ enum: FUND_PAYMENT_METHODS })
  @IsOptional()
  @IsIn(FUND_PAYMENT_METHODS as unknown as string[])
  paymentMethod?: string;

  @ApiPropertyOptional({ description: "Obligatoire pour tenant_syndic." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  leaseId?: number;

  @ApiPropertyOptional({ description: "staff_payment : depense modele recurrente du fonds (la declaration devient la charge du mois)." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  templateId?: number;

  @ApiPropertyOptional({ description: "expense / staff_payment : bien couvert (obligatoire si le fonds couvre plusieurs biens)." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  propertyId?: number;

  @ApiPropertyOptional({ enum: PROPERTY_EXPENSE_CATEGORIES })
  @IsOptional()
  @IsIn(PROPERTY_EXPENSE_CATEGORIES as unknown as string[])
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  vendorName?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description: string;
}

export class RejectSyndicDeclarationDto {
  @ApiProperty({ description: "Motif obligatoire." })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class SyndicFundSettingsDto {
  @ApiPropertyOptional({ description: "Gestionnaire du fonds (0/null = aucun)." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  managerUserId?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))
  requireApproval?: boolean;
}
