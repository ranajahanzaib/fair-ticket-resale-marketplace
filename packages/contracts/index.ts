import { z } from "zod";
export const listingInput = z.object({
  typeId: z.number().int(),
  price: z.number().int().nonnegative(),
  reference: z.string().min(4).max(100),
});
export const checkoutInput = z.object({
  listingId: z.string(),
  key: z.string().min(8),
});
