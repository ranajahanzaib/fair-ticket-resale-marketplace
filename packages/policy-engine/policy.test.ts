import { describe, it, expect } from "vitest";
import { evaluate, calculateFees, selectPolicy } from "./index";
describe("face value policy", () => {
  it("includes mandatory original fees and rejects excess", () => {
    expect(evaluate(4950, 4500, 450).allowed).toBe(true);
    expect(evaluate(4951, 4500, 450).allowed).toBe(false);
    expect(evaluate(-1, 4500, 450).allowed).toBe(false);
    expect(evaluate(1.5, 4500, 450).allowed).toBe(false);
  });
  it("keeps platform fees single sided and bounded", () => {
    const base = {
      payer: "buyer" as const,
      amount: 200,
      limit: 200,
      buyerFeeOutsideCeiling: true,
    };
    expect(calculateFees(4950, 4950, base)).toEqual({
      allowed: true,
      buyer: 5150,
      seller: 4950,
      fee: 200,
    });
    expect(
      calculateFees(4950, 4950, { ...base, buyerFeeOutsideCeiling: false })
        .allowed,
    ).toBe(false);
    expect(calculateFees(4950, 4950, { ...base, payer: "seller" }).seller).toBe(
      4750,
    );
    expect(calculateFees(4950, 4950, { ...base, limit: 199 }).allowed).toBe(
      false,
    );
  });
  it("selects effective versions", () => {
    expect(
      selectPolicy(
        [{ effective: "2025-01-01" }, { effective: "2028-01-01" }],
        "2027-01-01",
      )?.effective,
    ).toBe("2025-01-01");
  });
});
