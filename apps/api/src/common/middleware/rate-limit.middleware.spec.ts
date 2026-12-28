import { Logger } from "@nestjs/common";
import { Request, Response } from "express";
import { createRateLimitMiddleware } from "./rate-limit.middleware";

describe("The request limit", () => {
  it("refuses everyone while Redis doesn't answer, and says so in the log, because the administrators have to know", async () => {
    const error = jest.spyOn(Logger.prototype, "error").mockImplementation();
    const next = jest.fn();
    const response = { json: jest.fn(), setHeader: jest.fn(), status: jest.fn().mockReturnThis() };
    const shared = { configured: true, increment: () => Promise.reject(new Error("Command timed out")) };

    await createRateLimitMiddleware({ max: 10, shared, windowMs: 60_000 })({ ip: "203.0.113.9", originalUrl: "/api/products" } as Request, response as unknown as Response, next);

    expect(response.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("Redis"));
  });
});
