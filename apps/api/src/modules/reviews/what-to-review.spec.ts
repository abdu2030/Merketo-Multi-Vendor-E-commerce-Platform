import { ValidationPipe } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Role } from "@prisma/client";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { OptionalAuthGuard } from "../../common/guards/optional-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { createValidationException } from "../../common/validation/validation-errors";
import { BuyerReviewsController } from "./buyer-reviews.controller";
import { DecideReviewDto, ReportReviewDto } from "./dto/report-review.dto";
import { ReplyDto } from "./dto/seller-reviews.dto";
import { ReviewPhotoDto, WriteReviewDto } from "./dto/write-review.dto";
import { AdminReviewsController, ReviewReportsController } from "./reported-reviews.controller";
import { SellerReviewsController } from "./seller-reviews.controller";
import { CLOSED_NAME } from "../users/closed-account";
import { commonFit, describeReview, hasSize, publicName } from "./what-to-review";

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, exceptionFactory: createValidationException });
const problemsWith = (metatype: new () => object, value: object) =>
  pipe.transform(value, { type: "body", metatype }).then(() => [], (error) => error.getResponse().errors.map(({ field }: { field: string }) => field));

describe("what a review says", () => {
  it("shows a first name and an initial, never the whole name", () => {
    expect(["Sara Lemma Kebede", " sara  kebede ", "Sara", "ሳራ ከበደ", ""].map(publicName)).toEqual(["Sara K.", "sara K.", "Sara", "ሳራ ከ.", "A buyer"]);
    expect(["sara@example.com", "cheap.example.com now", "https://example.com", "J.R.R. Tolkien", CLOSED_NAME].map(publicName)).toEqual(["A buyer", "A buyer", "A buyer", "J.R.R. T.", "A buyer"]);
  });

  it("asks how something fits only when it was bought in a size", () => {
    expect(["Size: 42", "Colour: Blue, Shoe size: EU 42", "Sizes: M"].map(hasSize)).toEqual([true, true, true]);
    expect([null, "", "Colour: One size", "Colour: Blue, Material: Wool"].map(hasSize)).toEqual([false, false, false, false]);
  });

  it("says what was bought without the names of the options, and shows old photos too", () => {
    const review = {
      id: "review_1", rating: 5, comment: "Lovely", fit: null, usualSize: null, images: ["https://example.com/old.jpg"], reply: "Thank you!", repliedAt: new Date(1), createdAt: new Date(0),
      photos: [{ url: "https://example.com/new.jpg" }], buyer: null, orderItem: { optionLabel: "Colour: Blue, Size: UK 8 (wide)", order: { contactName: "Vera Visitor" } }
    };

    expect(describeReview(review)).toMatchObject({
      bought: "Blue, UK 8 (wide)", name: "Vera V.", photos: ["https://example.com/old.jpg", "https://example.com/new.jpg"], reply: { text: "Thank you!", writtenAt: new Date(1) }
    });
    expect(describeReview({ ...review, buyer: { fullName: "Sara Kebede" }, orderItem: null, reply: null })).toMatchObject({ bought: null, name: "Sara K.", reply: null });
  });
});

describe("how it fits", () => {
  const fitOf = (SMALL: number, AS_EXPECTED: number, LARGE: number) =>
    commonFit([{ fit: null, count: 50 }, { fit: "SMALL", count: SMALL }, { fit: "AS_EXPECTED", count: AS_EXPECTED }, { fit: "LARGE", count: LARGE }]);

  it("is what more than half of the people say, once three of them said something", () => {
    expect([fitOf(0, 2, 0), fitOf(0, 3, 0), fitOf(2, 1, 0), fitOf(1, 2, 4), fitOf(2, 2, 0), fitOf(1, 1, 1), commonFit([])]).toEqual([null, "AS_EXPECTED", "SMALL", "LARGE", null, null, null]);
  });
});

describe("what someone can send", () => {
  const review = { itemId: "cexampleitem1", rating: 5, comment: "Three weeks of daily runs, and it still looks new.", photoIds: ["cexamplephoto1"] };

  it("takes a review with or without the rest", async () => {
    expect(await problemsWith(WriteReviewDto, { ...review, photoIds: [] })).toEqual([]);
    expect(await problemsWith(WriteReviewDto, { ...review, fit: "AS_EXPECTED", usualSize: "UK 8/9" })).toEqual([]);
  });

  it.each([
    ["rating", { rating: 0 }], ["rating", { rating: 6 }], ["rating", { rating: 4.5 }], ["comment", { comment: "  Good     " }], ["comment", { comment: "a".repeat(1001) }],
    ["comment", { comment: "Cheaper at www.example.com today" }], ["comment", { comment: "Write to me@example" }], ["fit", { fit: "HUGE" }], ["usualSize", { usualSize: "a".repeat(21) }],
    ["usualSize", { usualSize: "shop.example.com" }], ["photoIds", { photoIds: ["https://example.com/photo.jpg"] }], ["photoIds", { photoIds: ["cexamplephoto1", "cexamplephoto1"] }],
    ["photoIds", { photoIds: [1, 2, 3, 4, 5].map((n) => "cexamplephoto" + n) }], ["itemId", { itemId: "nothing" }], ["status", { status: "APPROVED" }]
  ])("refuses a bad %s", async (field, change) => {
    expect(await problemsWith(WriteReviewDto, { ...review, ...change })).toContain(field);
  });

  it("takes a photo, never an address", async () => {
    expect(await problemsWith(ReviewPhotoDto, { itemId: "cexampleitem1", file: "data:image/png;base64,iVBORw0KGgo=" })).toEqual([]);
    expect(await problemsWith(ReviewPhotoDto, { itemId: "cexampleitem1", file: "https://example.com/photo.jpg" })).toEqual(["file"]);
  });

  it("takes a reply without links", async () => {
    expect(await problemsWith(ReplyDto, { text: "Thank you!" })).toEqual([]);
    expect(await Promise.all(["Hi", "a".repeat(601), "Order at fern.example.com"].map((text) => problemsWith(ReplyDto, { text })))).toEqual([["text"], ["text"], ["text"]]);
  });

  it("takes a report from a list of reasons, and a decision with a reason when words go away", async () => {
    expect(await problemsWith(ReportReviewDto, { reason: "FAKE", note: "" })).toEqual([]);
    expect(await problemsWith(ReportReviewDto, { reason: "BORING" })).toEqual(["reason"]);
    expect(await problemsWith(ReportReviewDto, { reason: "RUDE", note: "a".repeat(501) })).toEqual(["note"]);
    expect(await Promise.all(["KEEP", "PUT_BACK"].map((decision) => problemsWith(DecideReviewDto, { decision })))).toEqual([[], []]);
    expect(await Promise.all(["TAKE_DOWN", "REMOVE_REPLY"].map((decision) => problemsWith(DecideReviewDto, { decision, reason: " no " })))).toEqual([["reason"], ["reason"]]);
    expect(await problemsWith(DecideReviewDto, { decision: "DELETE" })).toEqual(["decision"]);
  });

  it("asks people with an account to sign in, and only lets sellers reply and administrators decide", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ReviewReportsController)).toEqual([OptionalAuthGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminReviewsController)).toEqual([JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminReviewsController)).toEqual([Role.ADMIN]);
    expect(Reflect.getMetadata(GUARDS_METADATA, BuyerReviewsController)).toEqual([JwtAuthGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, SellerReviewsController)).toEqual([JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, SellerReviewsController)).toEqual([Role.SELLER]);
  });
});
