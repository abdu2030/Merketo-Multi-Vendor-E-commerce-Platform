import { ValidationPipe } from "@nestjs/common";
import { GUARDS_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Role } from "@prisma/client";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { createValidationException } from "../../common/validation/validation-errors";
import { PhotoDto } from "../../common/validation/photo.dto";
import { AnswerReturnDto, AskForReturnDto, SendBackDto } from "./dto/return.dto";
import { AdminReturnsController, BuyerReturnsController, SellerReturnsController, VisitorReturnsController } from "./returns.controller";

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, exceptionFactory: createValidationException });
const problemsWith = (metatype: new () => object, value: object) =>
  pipe.transform(value, { type: "body", metatype }).then(() => [], (error) => error.getResponse().errors.map(({ field }: { field: string }) => field));

describe("Returns", () => {
  it("lets only the right people in", () => {
    expect([AdminReturnsController, BuyerReturnsController, SellerReturnsController, VisitorReturnsController].map((controller) => [
      Reflect.getMetadata(PATH_METADATA, controller),
      Reflect.getMetadata(GUARDS_METADATA, controller),
      Reflect.getMetadata(ROLES_KEY, controller)
    ])).toEqual([
      ["admin/returns", [JwtAuthGuard, RolesGuard], [Role.ADMIN]],
      ["orders/:orderId/returns", [JwtAuthGuard], undefined],
      ["seller/returns", [JwtAuthGuard, RolesGuard], [Role.SELLER]],
      // Whoever has the secret link from the email, and only for that order.
      ["visitor-orders/:linkKey/returns", undefined, undefined]
    ]);
  });

  it("checks what a buyer sends", async () => {
    const wish = { storeId: "cstore00001", items: [{ itemId: "citem000001", quantity: 1 }], reason: "FAULTY", note: "It broke. Bole Road 14/2 is where it was.", photoIds: ["cphoto00001"], amountCents: 100 };

    expect(await problemsWith(AskForReturnDto, wish)).toEqual([]);
    expect(await problemsWith(AskForReturnDto, { ...wish, note: "  " })).toEqual([]);

    for (const [field, value] of Object.entries({
      storeId: "../x", items: [], reason: "LATE", note: "See www.example.com", photoIds: ["https://example.com/a.jpg"], amountCents: 0, status: "REFUNDED"
    })) {
      expect(await problemsWith(AskForReturnDto, { ...wish, [field]: value })).toEqual([field]);
    }

    expect(await problemsWith(AskForReturnDto, { ...wish, items: [{ itemId: "citem000001", quantity: 0.5 }] })).toHaveLength(1);
    expect(await problemsWith(AskForReturnDto, { ...wish, photoIds: ["cphoto00001", "cphoto00002", "cphoto00003", "cphoto00004", "cphoto00005"] })).toEqual(["photoIds"]);
  });

  it("keeps links out of what goes in an email, on both sides", async () => {
    const answer = { how: "SEND_BACK", status: "ASKED", text: "Fern & Clay, Bole Road 14/2, Addis Ababa. Write the order number on it." };

    expect(await problemsWith(AnswerReturnDto, answer)).toEqual([]);
    expect(await problemsWith(AnswerReturnDto, { ...answer, how: "GIVE_BACK" })).toEqual(["how"]);
    expect(await problemsWith(AnswerReturnDto, { ...answer, text: "Pay at evil.example first" })).toEqual(["text"]);
    expect(await problemsWith(SendBackDto, { courier: "DHL", trackingNumber: "" })).toEqual([]);
    expect(await problemsWith(SendBackDto, { courier: "https://evil.example" })).toEqual(["courier"]);
  });

  it("takes a photo itself, and never an address to fetch one from", async () => {
    expect(await problemsWith(PhotoDto, { file: "data:image/png;base64,iVBORw0KGgo=" })).toEqual([]);

    for (const file of ["https://example.com/a.png", "http://169.254.169.254/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGI+", ""]) {
      expect(await problemsWith(PhotoDto, { file })).toEqual(["file"]);
    }
  });
});
