import { expect, it } from "vitest";
import { firstEligible, OFFER_DURATION_MS } from "./index";
it("selects the earliest waiting entry regardless of input order", () => {
  expect(
    firstEligible([
      { sequence: 4, status: "waiting" },
      { sequence: 1, status: "expired" },
      { sequence: 2, status: "waiting" },
    ])?.sequence,
  ).toBe(2);
  expect(OFFER_DURATION_MS).toBe(900000);
});
