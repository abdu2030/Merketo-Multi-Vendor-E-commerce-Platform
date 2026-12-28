import { apiRequest } from "./api";

export function askForStockAlert(input: { email: string; productId: string; variantId?: string }) {
  return apiRequest<{ isWaiting: true }>("/stock-alerts", { method: "POST", body: JSON.stringify(input) });
}
