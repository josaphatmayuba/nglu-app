import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class RemittancePropertyShareDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  propertyId: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999999999)
  amount: number;
}

export class CreateOwnerRemittanceDto {
  @ApiProperty({ example: "2026-11-30" })
  @IsDateString()
  date: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  currency_id: number;

  @ApiProperty({ description: "Montant remis au proprietaire (2 decimales max)." })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999999999)
  amount: number;

  @ApiPropertyOptional({ description: "Part gardee par le gestionnaire (information, ne change pas le reste)." })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999999)
  kept_amount?: number;

  @ApiProperty({ example: "cash" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  payment_method: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @ApiPropertyOptional({ type: [RemittancePropertyShareDto], description: "Repartition par maison ; la somme doit egaler amount." })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RemittancePropertyShareDto)
  properties?: RemittancePropertyShareDto[];
}

export class VoidOwnerRemittanceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}
