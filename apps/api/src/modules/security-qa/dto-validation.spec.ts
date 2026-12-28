import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { ProductStatus, Role } from "@prisma/client";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { createValidationException } from "../../common/validation/validation-errors";
import { RegisterDto } from "../auth/dto/register.dto";
import { AddCartItemDto } from "../cart/dto/add-cart-item.dto";
import { BuyAgainDto } from "../cart/dto/buy-again.dto";
import { CreateVisitorCheckoutDto } from "../checkout/dto/create-visitor-checkout.dto";
import { CreateSellerProductDto } from "../seller-products/dto/create-seller-product.dto";
import { ListProductsQueryDto } from "../products/dto/list-products-query.dto";
import { UpdateSellerProductDto } from "../seller-products/dto/update-seller-product.dto";
import { UpdateStoreSettingsDto } from "../seller-dashboard/dto/update-store-settings.dto";

describe("DTO validation and mass-assignment protection", () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: createValidationException
  });

  it("rejects unknown protected properties on registration", async () => {
    await expect(validate(RegisterDto, {
      fullName: "Buyer One",
      email: "buyer@example.com",
      password: "StrongPass123",
      role: Role.ADMIN,
      isAdmin: true,
      passwordHash: "hash"
    })).rejects.toMatchObject({
      response: {
        errors: expect.arrayContaining([
          expect.objectContaining({ field: "role" }),
          expect.objectContaining({ field: "isAdmin" }),
          expect.objectContaining({ field: "passwordHash" })
        ])
      }
    });
  });

  it("takes only an email, a name and an address from someone who pays without an account", async () => {
    const details = { email: " Visitor@Example.com ", fullName: " Vera Visitor ", line1: "Test Street 1", city: "Addis Ababa", country: "Ethiopia" };

    await expect(validate(CreateVisitorCheckoutDto, details)).resolves.toMatchObject({ email: "visitor@example.com", fullName: "Vera Visitor" });

    for (const [field, value] of Object.entries({ email: "visitor@", fullName: " ", line1: undefined, city: "", country: 7, userId: "buyer_1", amountCents: 1 })) {
      await expect(validate(CreateVisitorCheckoutDto, { ...details, [field]: value })).rejects.toMatchObject({
        response: { errors: [expect.objectContaining({ field })] }
      });
    }
  });

  it("says what is wrong with an address in one plain sentence for each field", async () => {
    const typed = { email: "visitor@example.com", fullName: "Vera Visitor", line1: " Test Street 1 ", line2: " ", city: "Addis Ababa", country: "ET", phone: " +1 (555) 010-0100 " };
    const problemsWith = (changed: object) => validate(CreateVisitorCheckoutDto, { ...typed, ...changed }).catch((error) => error.getResponse().errors);

    await expect(problemsWith({})).resolves.toMatchObject({ line1: "Test Street 1", line2: undefined, country: "Ethiopia", phone: "+1 (555) 010-0100" });
    await expect(problemsWith({ phone: "" })).resolves.toMatchObject({ phone: undefined });
    await expect(problemsWith({ line1: "    ", city: undefined, country: "", phone: "call me" })).resolves.toEqual([
      { field: "line1", messages: ["Enter your address, in 5 to 120 characters."] },
      { field: "city", messages: ["Enter your city, in 2 to 80 characters."] },
      { field: "country", messages: ["Choose a country from the list."] },
      { field: "phone", messages: ["Enter the whole phone number, with 7 to 15 digits and no letters."] }
    ]);

    for (const phone of ["(+251) 911 234 567", "+1 - (555) 123-4567", "030/1234567", "+49 30 1234567."]) {
      await expect(problemsWith({ phone })).resolves.toMatchObject({ phone });
    }

    await expect(problemsWith({ phone: "\u202a+1\u00a0555\u00a0010\u00a00100\u202c" })).resolves.toMatchObject({ phone: "+1 555 010 0100" });

    for (const phone of ["123456", `1${" ".repeat(500)}234567`, "1".repeat(16), "+1 555 0100 ext. 5", 5550100, ["5550100"]]) {
      await expect(problemsWith({ phone })).resolves.toEqual([expect.objectContaining({ field: "phone" })]);
    }
  });

  it("keeps links out of the names that we print in emails", async () => {
    const [account, visitor] = [
      { fullName: "Buyer One", email: "buyer@example.com", password: "StrongPass123" },
      { fullName: "Vera Visitor", email: "visitor@example.com", line1: "Test Street 1", city: "Addis Ababa", country: "Ethiopia" }
    ];

    for (const fullName of ["Win at prize.example", "https://prize", "me@prize"]) {
      for (const problems of [validate(RegisterDto, { ...account, fullName }), validate(CreateVisitorCheckoutDto, { ...visitor, fullName })]) {
        await expect(problems).rejects.toMatchObject({ response: { errors: [expect.objectContaining({ field: "fullName" })] } });
      }
    }

    for (const fullName of ["Dr. J. R. Haile", "ሐና ኃይሌ", "Ana-María O’Neill"]) {
      await expect(validate(RegisterDto, { ...account, fullName })).resolves.toMatchObject({ fullName });
    }
  });

  it("takes only plain text to find an order that someone buys again", async () => {
    await expect(validate(BuyAgainDto, { linkKey: "a-key" })).resolves.toMatchObject({ linkKey: "a-key" });

    for (const [field, value] of [["linkKey", { not: null }], ["linkKey", ["a-key"]], ["linkKey", ""], ["orderId", { not: null }], ["orderId", "1"], ["buyerId", "buyer_1"]] as const) {
      await expect(validate(BuyAgainDto, { [field]: value })).rejects.toMatchObject({ response: { errors: [expect.objectContaining({ field })] } });
    }
  });

  it("rejects malformed UUID/CUID route identifiers", () => {
    const parseCuidPipe = new ParseCuidPipe();

    expect(() => parseCuidPipe.transform("not-a-uuid")).toThrow(BadRequestException);
    expect(() => parseCuidPipe.transform("550e8400-e29b-41d4-a716-446655440000")).toThrow(BadRequestException);
  });

  it("rejects a negative cart quantity", async () => {
    await expect(validate(AddCartItemDto, {
      productId: "clx1234567890abcdef123456",
      quantity: -1
    })).rejects.toMatchObject({
      response: {
        errors: expect.arrayContaining([expect.objectContaining({ field: "quantity" })])
      }
    });
  });

  it("rejects an invalid product price", async () => {
    await expect(validate(CreateSellerProductDto, {
      categoryId: "clx1234567890abcdef123456",
      title: "Valid Product",
      description: "This product description is long enough.",
      priceCents: 0,
      stockQuantity: 5
    })).rejects.toMatchObject({
      response: {
        errors: expect.arrayContaining([expect.objectContaining({ field: "priceCents" })])
      }
    });
  });

  it("rejects invalid role and status enum values", async () => {
    await expect(validate(RegisterDto, {
      fullName: "Buyer One",
      email: "buyer@example.com",
      password: "StrongPass123",
      role: "SUPER_ADMIN"
    })).rejects.toMatchObject({
      response: {
        errors: expect.arrayContaining([expect.objectContaining({ field: "role" })])
      }
    });

    await expect(validate(UpdateSellerProductDto, {
      status: "PAID"
    })).rejects.toMatchObject({
      response: {
        errors: expect.arrayContaining([expect.objectContaining({ field: "status" })])
      }
    });
  });

  it("only takes prices in dollars", async () => {
    await expect(validate(UpdateSellerProductDto, { currency: "USD" })).resolves.toMatchObject({ currency: "USD" });

    for (const currency of ["!!!", "US", "ETB", "eur"]) {
      await expect(validate(UpdateSellerProductDto, { currency })).rejects.toMatchObject({
        response: { errors: expect.arrayContaining([expect.objectContaining({ field: "currency" })]) }
      });
    }
  });

  it("prevents users from updating protected fields", async () => {
    await expect(validate(UpdateStoreSettingsDto, {
      name: "Updated Store",
      ownerId: "clx1234567890abcdef123456",
      vendorId: "clx1234567890abcdef123456",
      commissionRate: 1,
      paymentStatus: "PAID",
      createdAt: "2026-07-13T00:00:00.000Z",
      updatedAt: "2026-07-13T00:00:00.000Z"
    })).rejects.toMatchObject({
      response: {
        errors: expect.arrayContaining([
          expect.objectContaining({ field: "ownerId" }),
          expect.objectContaining({ field: "vendorId" }),
          expect.objectContaining({ field: "commissionRate" }),
          expect.objectContaining({ field: "paymentStatus" }),
          expect.objectContaining({ field: "createdAt" }),
          expect.objectContaining({ field: "updatedAt" })
        ])
      }
    });
  });

  it("accepts explicitly allowed seller product fields only", async () => {
    await expect(validate(UpdateSellerProductDto, {
      title: "Updated Product",
      description: "This updated product description is long enough.",
      status: ProductStatus.DRAFT,
      priceCents: 2500,
      stockQuantity: 2
    })).resolves.toMatchObject({
      title: "Updated Product",
      status: ProductStatus.DRAFT,
      priceCents: 2500,
      stockQuantity: 2
    });
  });

  it("takes a number that is too large for the database as the largest one, and refuses what isn't a number", async () => {
    await expect(validate(ListProductsQueryDto, { page: "99999999999999999999", minPriceCents: "1e99", maxPriceCents: "99999999999" })).resolves.toMatchObject({
      page: 10_000,
      minPriceCents: 2_147_483_647,
      maxPriceCents: 2_147_483_647
    });
    await expect(validate(ListProductsQueryDto, {})).resolves.toMatchObject({ page: 1 });

    for (const query of [{ page: "abc" }, { page: "0" }, { page: "-1e99" }, { maxPriceCents: "-5" }]) {
      await expect(validate(ListProductsQueryDto, query)).rejects.toThrow(BadRequestException);
    }
  });

  function validate<T extends object>(metatype: new () => T, value: Record<string, unknown>) {
    return pipe.transform(value, { type: "body", metatype });
  }
});