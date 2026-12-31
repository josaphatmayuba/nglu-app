import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export const FUND_SCOPES = ["property", "shared"] as const;
export const FUND_MANUAL_SOURCE_TYPES = ["opening", "owner_deposit", "adjustment"] as const;
export const FUND_PAYMENT_METHODS = ["cash", "bank", "mobile_money", "other"] as const;

export class CreateFundDto {
  @ApiProperty({ example: "Syndic Tour Verte" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({ enum: FUND_SCOPES })
  @IsIn(FUND_SCOPES as unknown as string[])
  scope: "property" | "shared";

  @ApiPropertyOptional({ description: "Obligatoire si scope = property." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  propertyId?: number;

  @ApiPropertyOptional({ type: [Number], description: "Biens couverts si scope = shared." })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  propertyIds?: number[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowNegative?: boolean;
}

export class UpdateFundDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: "Sous-caisse du fonds (sous-compte Asset dont le nom commence par Caisse, ex. Caisse syndic Montfleury). Modifiable seulement tant que le fonds n a aucun mouvement actif." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  treasurySubAccountId?: number;

  @ApiPropertyOptional({ description: "Gestionnaire syndic du fonds (1 seul ; 0/null = aucun). Compte utilisateur de la meme organisation avec le role Gestionnaire syndic." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  managerUserId?: number | null;

  @ApiPropertyOptional({ description: "Les declarations du gestionnaire attendent l approbation (defaut oui)." })
  @IsOptional()
  @IsBoolean()
  requireApproval?: boolean;

  @ApiPropertyOptional({ description: "Decouvert autorise : une depense peut laisser le solde du fonds sous zero." })
  @IsOptional()
  @IsBoolean()
  allowNegative?: boolean;
}

export class SetFundPropertiesDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(500)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  propertyIds: number[];
}

export class CreateFundMovementDto {
  @ApiProperty({ enum: FUND_MANUAL_SOURCE_TYPES })
  @IsIn(FUND_MANUAL_SOURCE_TYPES as unknown as string[])
  sourceType: "opening" | "owner_deposit" | "adjustment";

  @ApiProperty({ enum: ["credit", "debit"] })
  @IsIn(["credit", "debit"])
  direction: "credit" | "debit";

  @ApiProperty({ example: 150.5 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999999999)
  amount: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  currencyId: number;

  @ApiProperty({ enum: FUND_PAYMENT_METHODS })
  @IsIn(FUND_PAYMENT_METHODS as unknown as string[])
  paymentMethod: "cash" | "bank" | "mobile_money" | "other";

  @ApiProperty({ example: "2026-11-30" })
  @IsDateString()
  date: string;

  @ApiPropertyOptional({ description: "Bien concerne (sinon ligne commune)." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  propertyId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class VoidFundMovementDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}

export class FundMovementsQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) propertyId?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) sourceType?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}
