/** What the marketplace keeps of the price of a thing, in hundredths of a percent. It takes nothing of what a stall charges for delivery. The web app says the same number in lib/brand.ts. */
export const FEE_BASIS_POINTS = 1_000;

export const feeOn = (soldCents: number) => Math.round((soldCents * FEE_BASIS_POINTS) / 10_000);
