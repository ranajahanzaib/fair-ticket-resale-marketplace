import {
  evaluateCompliance,
  type PolicyVersion,
} from "@facevalue/policy-engine";

export async function assessTicket(
  db: D1Database,
  ticketId: string,
  sandbox: boolean,
) {
  const version = await db
    .prepare(
      "SELECT id,effective,status,config FROM policy_versions WHERE jurisdiction_id='uk' AND effective<=? AND (status='enacted' OR (?=1 AND status='sandbox')) ORDER BY effective DESC LIMIT 1",
    )
    .bind(new Date().toISOString().slice(0, 10), sandbox ? 1 : 0)
    .first<{
      id: string;
      effective: string;
      status: PolicyVersion["status"];
      config: string;
    }>();
  if (!version) throw Error("No active policy");
  const ticket = await db
    .prepare(
      `SELECT t.price,t.fees,p.verified_quantity,p.purchase_limit,
    (SELECT count(*) FROM listings l JOIN ticket_order_links x ON x.ticket_id=l.ticket_id
     WHERE x.order_id=p.id AND l.ticket_id<>t.id AND l.status<>'cancelled') used
    FROM tickets t JOIN ticket_order_links link ON link.ticket_id=t.id
    JOIN ticket_purchase_orders p ON p.id=link.order_id AND p.owner=t.owner
    WHERE t.id=?`,
    )
    .bind(ticketId)
    .first<{
      price: number;
      fees: number;
      verified_quantity: number;
      purchase_limit: number;
      used: number;
    }>();
  if (!ticket) throw Error("Verified purchase order required");
  const policy: PolicyVersion = {
    ...version,
    config: JSON.parse(version.config),
  };
  return {
    ticket,
    policy,
    eligibleFees: policy.config.eligibleFeeCategories.includes("mandatory")
      ? ticket.fees
      : 0,
    remaining:
      Math.min(
        ticket.verified_quantity,
        ticket.purchase_limit,
        policy.config.purchaseLimit,
      ) - ticket.used,
  };
}
export function recordEvaluation(
  db: D1Database,
  actor: string,
  subject: string,
  stage: string,
  version: PolicyVersion,
  result: ReturnType<typeof evaluateCompliance>,
) {
  return db
    .prepare("INSERT INTO policy_evaluations VALUES(?,?,?,?,?,?,?)")
    .bind(
      crypto.randomUUID(),
      actor,
      version.id,
      subject,
      stage,
      JSON.stringify({ policy: version, result }),
      Date.now(),
    );
}
