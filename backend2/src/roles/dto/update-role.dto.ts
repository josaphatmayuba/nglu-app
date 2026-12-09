import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

export class UpdateRoleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(255) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(["true", "false"]) status?: string;
}

export class UpdateRoleStatusDto {
  @ApiProperty({ enum: ["true", "false"] }) @IsIn(["true", "false"]) status: string;
}

export class DeleteManyRolesDto {
  @ApiProperty({ type: [Number] }) @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) ids: number[];
}
