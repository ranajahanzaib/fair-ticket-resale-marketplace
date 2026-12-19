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

export async function signWebhook(payload: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function verifyWebhook(
  payload: string,
  signature: string,
  secret: string,
) {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(signature.match(/../g)!, (v) =>
    parseInt(v, 16),
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    new TextEncoder().encode(payload),
  );
}
