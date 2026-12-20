import { verifyWebhook } from "@facevalue/payments";
import { z } from "zod";
export const transferEvent = z.object({
  id: z.string().min(8),
  orderId: z.string(),
  kind: z.literal("transfer.verified"),
  timestamp: z.number().int(),
});
export async function processTransferWebhook(
  db: D1Database,
  payload: string,
  signature: string,
  secret: string,
) {
  if (!(await verifyWebhook(payload, signature, secret)))
    return { status: 401, error: "Invalid signature" };
  let event: z.infer<typeof transferEvent>;
  try {
    event = transferEvent.parse(JSON.parse(payload));
  } catch {
    return { status: 400, error: "Invalid event" };
  }
  if (Math.abs(Date.now() - event.timestamp) > 300000)
    return { status: 400, error: "Expired event" };
  const existing = await db
    .prepare("SELECT id FROM webhook_events WHERE id=?")
    .bind(event.id)
    .first();
  if (existing) return { status: 200, duplicate: true };
  const result = await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO webhook_events SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM transfers t JOIN orders o ON o.id=t.order_id WHERE t.order_id=? AND t.status='initiated' AND o.status='awaiting_confirmation')",
      )
      .bind(event.id, event.kind, event.orderId, Date.now(), event.orderId),
    db
      .prepare(
        "UPDATE transfers SET status='verified',verified=? WHERE order_id=? AND status='initiated' AND EXISTS(SELECT 1 FROM webhook_events WHERE id=? AND order_id=?)",
      )
      .bind(Date.now(), event.orderId, event.id, event.orderId),
    db
      .prepare(
        "INSERT INTO audit(actor,action,detail,created) SELECT 'provider','transfer_verified',?,? WHERE EXISTS(SELECT 1 FROM webhook_events WHERE id=?)",
      )
      .bind(event.orderId, Date.now(), event.id),
  ]);
  return result[0].meta.changes
    ? { status: 200 }
    : { status: 409, error: "Transfer unavailable" };
}
