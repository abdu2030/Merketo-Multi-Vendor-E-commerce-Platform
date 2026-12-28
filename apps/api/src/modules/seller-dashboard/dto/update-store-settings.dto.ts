import { AwningColor } from "@prisma/client";
import { IsEnum, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class UpdateStoreSettingsDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  description?: string;

  /** For this and everything below, null takes away what was there. */
  @IsOptional()
  @IsString()
  @MinLength(7)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(10)
  bio?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  deliveryNote?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  returnsNote?: string | null;

  @IsOptional()
  @IsEnum(AwningColor, { message: "Choose one of the colours." })
  awningColor?: AwningColor | null;
}
