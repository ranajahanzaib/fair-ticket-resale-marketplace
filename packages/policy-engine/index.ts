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

export type PolicyConfiguration = {
  feePayer: "buyer" | "seller" | "none";
  platformFeeLimit: number;
  purchaseLimit: number;
  eligibleFeeCategories: string[];
  requireEvidence: boolean;
  transferMethod: string;
  refundRequiredOnFailure: boolean;
  sourceReferences: string[];
  assumptions: string;
};
export type PolicyVersion = {
  id: string;
  effective: string;
  status: "sandbox" | "proposed" | "enacted";
  config: PolicyConfiguration;
};
export function evaluateCompliance(input: {
  price: number;
  original: number;
  fees: number;
  remaining: number;
  version: PolicyVersion;
  timestamp: number;
}) {
  const base = evaluate(input.price, input.original, input.fees);
  const violations: string[] = [];
  if (!base.allowed)
    violations.push("Price exceeds the permitted ceiling or is invalid");
  if (!Number.isSafeInteger(input.remaining) || input.remaining < 1)
    violations.push("Verified purchase limit exhausted");
  if (input.version.status === "proposed")
    violations.push("Policy is not effective");
  return {
    allowed: violations.length === 0,
    ceiling: base.ceiling,
    requested: input.price,
    permittedFee: input.version.config.platformFeeLimit,
    quantityRemaining: Math.max(0, input.remaining),
    violations,
    version: input.version.id,
    explanation: violations.length
      ? violations.join("; ")
      : "Listing meets the active sandbox policy",
    sourceReferences: input.version.config.sourceReferences,
    timestamp: input.timestamp,
  };
}
