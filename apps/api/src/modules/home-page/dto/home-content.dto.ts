import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDefined, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

export class SceneTagDto {
  @IsCuid()
  productId!: string;

  /** How far across and down the photo, from 0 to 100. */
  @IsInt()
  @Min(0)
  @Max(100)
  x!: number;

  @IsInt()
  @Min(0)
  @Max(100)
  y!: number;
}

class WithPhotoDto {
  @IsOptional()
  @IsCuid()
  photoId?: string | null;

  /** Read aloud to people who can't see the photo. */
  @ValidateIf(({ photoId }: WithPhotoDto) => Boolean(photoId))
  @IsString()
  @MinLength(3, { message: "Say in a few words what the photo shows." })
  @MaxLength(200)
  photoAlt?: string;
}

export class SceneDto extends WithPhotoDto {
  /** An empty title or text keeps the usual words. */
  @IsString()
  @MaxLength(60)
  title!: string;

  @IsString()
  @MaxLength(220)
  text!: string;

  @IsArray()
  @ArrayMaxSize(4)
  @ArrayUnique(({ productId }: SceneTagDto) => productId)
  @ValidateNested({ each: true })
  @Type(() => SceneTagDto)
  tags!: SceneTagDto[];
}

export class CollectionDto extends WithPhotoDto {
  /** The last part of its web address. A new collection gets one from its title, and keeps it. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  slug?: string;

  @IsString()
  @MinLength(2, { message: "Give every collection a title." })
  @MaxLength(60)
  title!: string;

  @IsString()
  @MaxLength(220)
  text!: string;

  @IsArray()
  @ArrayMinSize(1, { message: "Add at least one product to every collection." })
  @ArrayMaxSize(24)
  @ArrayUnique()
  @IsCuid({ each: true })
  productIds!: string[];
}

export class HomeContentDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => SceneDto)
  scene!: SceneDto;

  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsCuid({ each: true })
  storeIds!: string[];

  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => CollectionDto)
  collections!: CollectionDto[];
}

export class AddPhotoDto {
  @IsString()
  @MaxLength(8_000_000, { message: "That photo is too big. Please use one under 5 MB." })
  @Matches(/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i, { message: "Please choose a PNG, JPG, WebP or GIF photo." })
  file!: string;
}

/** The change is refused when somebody else has changed the page since this revision was read. */
export class HomeRevisionDto {
  @IsInt()
  @Min(0)
  revision!: number;
}

export class SaveHomeDraftDto extends HomeRevisionDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => HomeContentDto)
  content!: HomeContentDto;
}
