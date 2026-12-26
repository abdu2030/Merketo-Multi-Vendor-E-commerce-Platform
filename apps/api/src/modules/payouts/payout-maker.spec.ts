import { PayoutMaker } from "./payout-maker.service";
import { PayoutsModule } from "./payouts.module";

/** What it makes is tested with a real database, in tests/payouts.cjs. */
describe("PayoutMaker", () => {
  afterEach(() => jest.useRealTimers());

  it("looks for payouts to make when the API starts, and every hour after that", async () => {
    jest.useFakeTimers();
    const findMany = jest.fn().mockResolvedValue([]);
    const maker = new PayoutMaker({ store: { findMany } } as never);

    maker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(findMany).toHaveBeenCalledTimes(1);

    // One hour without the database doesn't stop the next ones.
    findMany.mockRejectedValueOnce(new Error("The database is away."));
    await jest.advanceTimersByTimeAsync(2 * 60 * 60_000);
    expect(findMany).toHaveBeenCalledTimes(3);

    maker.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(findMany).toHaveBeenCalledTimes(3);
  });

  it("runs with the rest of the API", () => {
    expect(Reflect.getMetadata("providers", PayoutsModule)).toContain(PayoutMaker);
  });
});
