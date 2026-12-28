import { IsString, Matches, MaxLength } from "class-validator";

export class PhotoDto {
  /** Only the photo itself. We never fetch an address that a buyer gives us. */
  @IsString()
  @MaxLength(8_000_000)
  @Matches(/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i, { message: "Choose a PNG, JPG, WEBP or GIF photo." })
  file!: string;
}
