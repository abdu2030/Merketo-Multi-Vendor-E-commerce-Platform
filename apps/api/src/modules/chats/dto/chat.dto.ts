import { applyDecorators } from "@nestjs/common";
import { IsOptional, Matches } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { IsText, NO_LINKS, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";

/** We print it in an email too. */
const IsMessage = () => applyDecorators(IsText(1, 2000, "Write a message, in 2,000 characters or fewer."), Matches(WITHOUT_LINKS, { message: NO_LINKS }));

export class WriteDto {
  @IsMessage()
  text!: string;
}

export class WriteToStallDto extends WriteDto {
  @IsCuid({ message: "Choose the stall to write to." })
  storeId!: string;
}

export class ReadChatDto {
  /** The oldest message that is on the page already. */
  @IsOptional()
  @IsCuid()
  before?: string;
}

export class MarkReadDto {
  /** The newest message that is on their screen. What came after it stays unread. */
  @IsCuid()
  messageId!: string;
}
