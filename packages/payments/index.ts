export interface PaymentProvider {
  readonly name: string;
  secure(amount: number): { kind: "payment_secured"; amount: number };
  payout(
    amount: number,
    verified: boolean,
    disputed: boolean,
  ): { kind: "seller_payout"; amount: number };
  refund(amount: number): { kind: "refund"; amount: number };
}
function checked(amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw Error("Invalid amount");
  return amount;
}
export const syntheticPayments: PaymentProvider = {
  name: "synthetic",
  secure: (amount) => ({ kind: "payment_secured", amount: checked(amount) }),
  payout: (amount, verified, disputed) => {
    if (!verified || disputed) throw Error("Payout not eligible");
    return { kind: "seller_payout", amount: checked(amount) };
  },
  refund: (amount) => ({ kind: "refund", amount: checked(amount) }),
};
