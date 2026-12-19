import { z } from "zod";
export const listingInput = z.object({
  typeId: z.number().int(),
  price: z.number().int().nonnegative(),
  reference: z.string().min(4).max(100),
});
export const checkoutInput = z.object({
  listingId: z.string(),
  key: z.string().min(8),
  reservationId: z.string().optional(),
});

export const venueInput = z.object({
  name: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
});
export const eventInput = z.object({
  title: z.string().trim().min(2).max(120),
  category: z.enum([
    "Live music",
    "Theatre",
    "Comedy",
    "Festivals",
    "Performing arts",
    "Cultural events",
  ]),
  venueId: z.number().int().positive(),
  starts: z.iso.datetime(),
  art: z.enum([
    "/art/1.jpg",
    "/art/2.jpg",
    "/art/3.jpg",
    "/art/4.jpg",
    "/art/5.jpg",
    "/art/6.jpg",
  ]),
  description: z.string().trim().min(10).max(2000),
  price: z.number().int().nonnegative().max(100000000),
  fees: z.number().int().nonnegative().max(100000000),
});

export const policyInput = z.object({
  id: z.string().regex(/^[a-z0-9-]{3,60}$/),
  effective: z.iso.date(),
  status: z.enum(["proposed", "sandbox"]),
  config: z.object({
    feePayer: z.literal("none"),
    platformFeeLimit: z.literal(0),
    purchaseLimit: z.number().int().min(1).max(100),
    eligibleFeeCategories: z.array(z.enum(["mandatory"])).max(1),
    requireEvidence: z.literal(true),
    transferMethod: z.literal("synthetic"),
    refundRequiredOnFailure: z.literal(true),
    sourceReferences: z.array(z.url()).max(10),
    assumptions: z.string().min(10).max(1000),
  }),
});
