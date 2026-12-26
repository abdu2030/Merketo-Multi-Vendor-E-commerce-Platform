import { ValidationPipe } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Role } from "@prisma/client";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { PauseStallDto } from "../seller-dashboard/dto/pause-stall.dto";
import { SellerDashboardController } from "../seller-dashboard/seller-dashboard.controller";
import { findPause, withPause } from "./stall-pause";

const pausedAt = new Date("2026-12-20T15:00:00.000Z");
const reopensOn = new Date("2027-01-10");

describe("a stall on a break", () => {
  it("is closed until its day starts, in UTC", () => {
    expect(findPause({ pausedAt, reopensOn }, new Date("2027-01-09T23:59:59.999Z"))).toEqual({ reopensOn: "2027-01-10" });
    expect(findPause({ pausedAt, reopensOn }, new Date("2027-01-10T00:00:00.000Z"))).toBeNull();
  });

  it("stays closed when the seller doesn't know the day yet, and is open when nobody closed it", () => {
    expect(findPause({ pausedAt, reopensOn: null }, new Date("2030-01-01"))).toEqual({ reopensOn: null });
    expect(withPause({ id: "cstore0001", pausedAt: null, reopensOn: null })).toEqual({ id: "cstore0001", pause: null });
  });

  it("is for sellers only, and only about their own stall", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SellerDashboardController)).toEqual([JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, SellerDashboardController)).toEqual([Role.SELLER]);

    const pauses = { open: jest.fn(), pause: jest.fn() };
    const controller = new SellerDashboardController({} as never, pauses as never, {} as never);
    const user = { id: "cuser00001" } as never;
    controller.pauseStall(user, { reopensOn: null });
    controller.openStall(user);
    expect([pauses.pause.mock.calls[0][0], pauses.open.mock.calls[0][0]]).toEqual(["cuser00001", "cuser00001"]);
  });

  it("takes a day, or none at all", async () => {
    const check = (body: object) => new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }).transform(body, { type: "body", metatype: PauseStallDto });

    await expect(check({ reopensOn: "2027-01-10" })).resolves.toBeTruthy();
    await expect(check({ reopensOn: null })).resolves.toBeTruthy();
    await expect(check({})).resolves.toBeTruthy();
    await expect(check({ reopensOn: "next week" })).rejects.toThrow();
    await expect(check({ reopensOn: "2027-01-10T12:00:00Z" })).rejects.toThrow();
  });
});
