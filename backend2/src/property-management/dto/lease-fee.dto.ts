import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from "class-validator";

export class CreateLeaseFeeDto {
  @ApiPropertyOptional({ enum: ["syndic", "other"], default: "other" })
  @IsOptional()
  @IsIn(["syndic", "other"])
  kind?: "syndic" | "other";

  @ApiPropertyOptional({ example: "Syndic" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e12)
  amount: number;

  @ApiPropertyOptional({ description: "Devise ; defaut = devise du bail (obligatoirement celle du bail pour le syndic)." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  currencyId?: number;

  @ApiPropertyOptional({ enum: ["monthly", "quarterly", "semiannual", "annual", "one_time"], default: "monthly" })
  @IsOptional()
  @IsIn(["monthly", "quarterly", "semiannual", "annual", "one_time"])
  frequency?: string;

  @ApiPropertyOptional({ example: "2026-01-01", description: "Defaut = debut du bail." })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ description: "Fonds syndic du batiment ; defaut = le fonds actif unique couvrant le bien du bail." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  fundId?: number;
}

export class UpdateLeaseFeeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: "Refuse si des paiements existent (fixer endDate puis creer un nouveau frais)." })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e12)
  amount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((o) => o.endDate != null)
  @IsDateString()
  endDate?: string | null;

  @ApiPropertyOptional({ description: "false = desactivation (jamais de suppression)." })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SplitSyndicDto {
  @ApiProperty({ example: 400 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e12)
  syndicAmount: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  feeId: number;

  @ApiProperty({ example: "Paiement 6400 = 6000 loyer + 400 syndic" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;

  @ApiPropertyOptional({ default: true, description: "true (defaut) = apercu sans ecriture." })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class SyndicPaymentDto {
  @ApiProperty({ example: 50, description: "Montant syndic encaisse (2 decimales max), plafonne au syndic restant du." })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e12)
  amount: number;

  @ApiProperty({ example: "2026-12-03" })
  @IsDateString()
  paymentDate: string;

  @ApiPropertyOptional({ default: "cash" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  method?: string;

  @ApiPropertyOptional({ description: "Doit etre la devise du syndic (sinon 400 CURRENCY_MISMATCH) ; defaut = devise du bail." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  currencyId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ description: "Frais syndic cible (defaut : echeances les plus anciennes d abord)." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  feeId?: number;
}

export class VoidSyndicPaymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}
