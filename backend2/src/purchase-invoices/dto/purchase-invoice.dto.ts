import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";

export class PurchaseInvoiceProductItemDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  productId: number;

  @ApiProperty({ example: 10 })
  @IsNumber()
  @Min(0)
  productQuantity: number;

  @ApiProperty({ example: 50 })
  @IsNumber()
  @Min(0)
  productUnitPurchasePrice: number;

  @ApiPropertyOptional({ example: 60 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  productUnitSalePrice?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  tax?: number;
}

export class PurchasePaymentItemDto {
  @ApiProperty({ example: 500 })
  @IsNumber()
  @Min(0)
  amount: number;

  @ApiPropertyOptional({ example: 1, description: "subAccount id for payment type (default 1 = cash)" })
  @IsOptional()
  @IsInt()
  paymentType?: number;
}

export class CreatePurchaseInvoiceDto {
  @ApiProperty({ example: "2024-01-15" })
  @IsString()
  @IsNotEmpty()
  date: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  supplierId: number;

  @ApiPropertyOptional({ example: 16, description: "Currency id. Defaults to the company's appSetting.currencyId when omitted." })
  @IsOptional()
  @IsInt()
  @Min(1)
  currencyId?: number;

  @ApiPropertyOptional({ type: [PurchaseInvoiceProductItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseInvoiceProductItemDto)
  purchaseInvoiceProduct?: PurchaseInvoiceProductItemDto[];

  @ApiPropertyOptional({ type: [PurchasePaymentItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchasePaymentItemDto)
  paidAmount?: PurchasePaymentItemDto[];

  @ApiPropertyOptional({ example: "PI-001" })
  @IsOptional()
  @IsString()
  invoiceMemoNo?: string;

  @ApiPropertyOptional({ example: "SUP-001" })
  @IsOptional()
  @IsString()
  supplierMemoNo?: string;

  @ApiPropertyOptional({ example: "Purchase note" })
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreatePaymentPurchaseInvoiceDto {
  @ApiProperty({ example: "2024-01-15" })
  @IsString()
  @IsNotEmpty()
  date: string;

  @ApiProperty({ example: 500 })
  @IsNumber()
  @Min(0)
  amount: number;

  @ApiProperty({ example: "P_XXXXXXXXXXXXX" })
  @IsString()
  @IsNotEmpty()
  purchaseInvoiceId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({ example: 1, description: "Sous-compte de tresorerie de l organisation (sinon paymentMethod, sinon Cash)." })
  @IsOptional()
  @IsInt()
  paymentType?: number;

  @ApiPropertyOptional({ example: "cash", description: "Moyen de paiement : cash | bank | mobile_money (defaut Cash)." })
  @IsOptional()
  @IsString()
  paymentMethod?: string;
}

/** Corps historique du CRM : POST /payment-purchase-invoice (un paiement par element de paidAmount). */
export class LegacySupplierPaymentDto {
  @ApiPropertyOptional({ example: "P_XXXXXXXXXXXXX" })
  @IsOptional()
  @Type(() => String)
  @IsString()
  purchaseInvoiceNo?: string;

  @ApiPropertyOptional({ example: "P_XXXXXXXXXXXXX" })
  @IsOptional()
  @IsString()
  purchaseInvoiceId?: string;

  @ApiPropertyOptional({ example: "2026-12-01T10:00:00.000Z" })
  @IsOptional()
  @IsString()
  date?: string;

  @ApiPropertyOptional({ type: [PurchasePaymentItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchasePaymentItemDto)
  paidAmount?: PurchasePaymentItemDto[];

  @ApiPropertyOptional({ example: 500 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  paymentType?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
