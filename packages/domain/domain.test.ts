import { expect, it } from "vitest";
import { syntheticPayments } from "../payments";
import { canTransition } from "./index";
it("prevents disputed payouts and illegal transitions", () => {
  expect(canTransition("disputed", "completed")).toBe(false);
  expect(canTransition("awaiting_confirmation", "completed")).toBe(true);
  expect(() => syntheticPayments.payout(4950, true, true)).toThrow();
  expect(() => syntheticPayments.payout(4950, false, false)).toThrow();
  expect(syntheticPayments.refund(4950).amount).toBe(4950);
});
