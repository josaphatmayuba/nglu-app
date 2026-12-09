import { ApiProperty } from "@nestjs/swagger";
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt } from "class-validator";

export class CreateRolePermissionDto {
  @ApiProperty() @IsInt() roleId: number;

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(2000)
  @IsInt({ each: true })
  permissionId: number[];
}

export class DeleteManyRolePermissionDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(2000)
  @IsInt({ each: true })
  ids: number[];
}
