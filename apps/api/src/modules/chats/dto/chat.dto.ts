import { applyDecorators } from "@nestjs/common";
import { ChatReportReason } from "@prisma/client";
import { IsEnum, IsIn, IsOptional, Matches, ValidateIf } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { IsOptionalText, IsText, NO_LINKS, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";
import { PageQueryDto } from "../../stalls/dto/page-query.dto";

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

export class ReportChatDto {
  @IsEnum(ChatReportReason, { message: "Choose what is wrong." })
  reason!: ChatReportReason;

  @IsOptionalText(500, "Keep it to 500 characters or fewer.")
  note?: string;
}

export class ListReportedChatsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(["closed"])
  show?: "closed";
}

export const CHAT_DECISIONS = ["KEEP", "CLOSE", "OPEN"] as const;
export type ChatDecision = (typeof CHAT_DECISIONS)[number];

export class DecideChatDto {
  @IsIn(CHAT_DECISIONS)
  decision!: ChatDecision;

  /** For both sides. */
  @ValidateIf(({ decision }: DecideChatDto) => decision === "CLOSE")
  @IsText(5, 600, "Write 5 to 600 characters.")
  reason?: string;
}

export class MarkReadDto {
  /** The newest message that is on their screen. What came after it stays unread. */
  @IsCuid()
  messageId!: string;
}
