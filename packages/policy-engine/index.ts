export const policy = {
  version: "uk-sandbox-v1",
  effective: "2025-01-01",
  currency: "GBP",
  feePayer: "none",
} as const;
export type FeePolicy = {
  payer: "buyer" | "seller" | "none";
  amount: number;
  limit: number;
  buyerFeeOutsideCeiling: boolean;
};
export function calculateFees(
  price: number,
  ceiling: number,
  config: FeePolicy,
) {
  const integers = [price, ceiling, config.amount, config.limit].every(
    (n) => Number.isSafeInteger(n) && n >= 0,
  );
  const fee = config.payer === "none" ? 0 : config.amount;
  const buyer = price + (config.payer === "buyer" ? fee : 0);
  const seller = price - (config.payer === "seller" ? fee : 0);
  const allowed =
    integers &&
    fee <= config.limit &&
    seller >= 0 &&
    price <= ceiling &&
    (config.payer !== "buyer" ||
      config.buyerFeeOutsideCeiling ||
      buyer <= ceiling) &&
    Number.isSafeInteger(buyer);
  return { allowed, buyer, seller, fee };
}
export function evaluate(price: number, original: number, fees: number) {
  const valid = [price, original, fees].every(
    (n) => Number.isSafeInteger(n) && n >= 0,
  );
  const ceiling = original + fees;
  return {
    allowed: valid && Number.isSafeInteger(ceiling) && price <= ceiling,
    ceiling,
    requested: price,
    platformFee: 0,
    version: policy.version,
  };
}
export function selectPolicy<T extends { effective: string }>(
  versions: T[],
  date: string,
) {
  return (
    versions
      .filter((p) => p.effective <= date)
      .sort((a, b) => b.effective.localeCompare(a.effective))[0] ?? null
  );
}
