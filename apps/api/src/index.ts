import { OFFER_DURATION_MS } from "@facevalue/waitlist";
import { syntheticTickets } from "@facevalue/ticket-providers";
import { listingInput, checkoutInput } from "@facevalue/contracts";
import { createAuth } from "./auth";
import { Hono } from "hono";
import { z } from "zod";
import { canTransition } from "@facevalue/domain";
import { syntheticPayments } from "@facevalue/payments";
import { evaluate, policy } from "@facevalue/policy-engine";
type Env = {
  SANDBOX?: string;
  AUTH_SECRET?: string;
  APP_ORIGIN?: string;
  MARKET_JOBS: Queue<{ id: string }>;
  DB: D1Database;
  EVIDENCE: R2Bucket;
  ASSETS: Fetcher;
};
const app = new Hono<{
  Bindings: Env;
  Variables: { user: { id: string; role: string; name: string } | null };
}>();
const id = () => crypto.randomUUID();
const now = () => Date.now();
const audit = (db: D1Database, actor: string, action: string, detail: string) =>
  db
    .prepare("INSERT INTO audit(actor,action,detail,created) VALUES(?,?,?,?)")
    .bind(actor, action, detail, now());
app.use("/api/*", async (c, next) => {
  c.header("X-Request-ID", id());
  if (
    c.req.method !== "GET" &&
    c.req.header("Origin") &&
    c.req.header("Origin") !== (c.env.APP_ORIGIN || new URL(c.req.url).origin)
  )
    return c.json({ error: "Invalid origin" }, 403);
  const secret =
    c.env.AUTH_SECRET ||
    (c.env.SANDBOX === "true"
      ? "local-sandbox-only-facevalue-secret-32-characters"
      : null);
  const session = secret
    ? await createAuth(
        c.env.DB,
        c.env.APP_ORIGIN || new URL(c.req.url).origin,
        secret,
      ).api.getSession({ headers: c.req.raw.headers })
    : null;
  const user = session
    ? {
        id: session.user.id,
        name: session.user.name,
        role: String(session.user.role),
      }
    : null;
  c.set("user", user);
  if (c.req.path.startsWith("/api/v1/"))
    await expireOffers(c.env.DB, c.env.MARKET_JOBS);
  await next();
});
app.onError((e, c) => {
  console.error(e.message);
  return c.json({ error: "Request could not be completed" }, 409);
});
app.post("/api/v1/auth/login", async (c) => {
  if (c.env.SANDBOX !== "true")
    return c.json({ error: "Sandbox login disabled" }, 403);
  const { account } = z
    .object({ account: z.enum(["buyer", "seller", "admin"]) })
    .parse(await c.req.json());
  const secret =
    c.env.AUTH_SECRET || "local-sandbox-only-facevalue-secret-32-characters";
  const response = await createAuth(
    c.env.DB,
    c.env.APP_ORIGIN || new URL(c.req.url).origin,
    secret,
  ).api.signInEmail({
    body: {
      email: account + "@facevalue.test",
      password: "sandbox-only-facevalue",
    },
    asResponse: true,
  });
  if (!response.ok) return c.json({ error: "Sandbox sign-in failed" }, 401);
  for (const cookie of response.headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  return c.json({ account });
});
app.post("/api/v1/auth/logout", async (c) => {
  const secret =
    c.env.AUTH_SECRET ||
    (c.env.SANDBOX === "true"
      ? "local-sandbox-only-facevalue-secret-32-characters"
      : null);
  if (secret) {
    const response = await createAuth(
      c.env.DB,
      c.env.APP_ORIGIN || new URL(c.req.url).origin,
      secret,
    ).api.signOut({ headers: c.req.raw.headers, asResponse: true });
    for (const cookie of response.headers.getSetCookie())
      c.header("Set-Cookie", cookie, { append: true });
  }
  return c.json({ ok: true });
});
app.get("/api/v1/auth/me", (c) => c.json(c.get("user")));
app.get("/api/v1/events", async (c) => {
  const q = c.req.query();
  const page = Math.max(1, Number(q.page) || 1);
  const rows = await c.env.DB.prepare(
    `SELECT e.*,v.name venue,v.city,t.id type_id,t.price,t.fees,(SELECT count(*) FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=t.id AND l.status='available') available FROM events e JOIN venues v ON v.id=e.venue_id JOIN ticket_types t ON t.event_id=e.id WHERE (?='' OR lower(e.title||' '||v.name) LIKE ?) AND (?='' OR e.category=?) AND (?='' OR e.starts>=?) AND (?='' OR e.starts<=?) AND (?='' OR v.name=?) AND t.price>=? AND t.price<=? ORDER BY e.starts LIMIT 12 OFFSET ?`,
  )
    .bind(
      q.q || "",
      "%" + (q.q || "").toLowerCase() + "%",
      q.category || "",
      q.category || "",
      q.from || "",
      q.from || "",
      q.to || "",
      q.to || "",
      q.venue || "",
      q.venue || "",
      Number(q.min) || 0,
      Number(q.max) || 1000000,
      (page - 1) * 12,
    )
    .all();
  return c.json(
    rows.results.filter((r: any) => q.available !== "1" || r.available > 0),
  );
});
app.get("/api/v1/events/:id", async (c) => {
  const event = await c.env.DB.prepare(
    "SELECT e.*,v.name venue,v.city,t.id type_id,t.price,t.fees FROM events e JOIN venues v ON v.id=e.venue_id JOIN ticket_types t ON t.event_id=e.id WHERE e.id=?",
  )
    .bind(c.req.param("id"))
    .first();
  if (!event) return c.json({ error: "Not found" }, 404);
  const listings = await c.env.DB.prepare(
    "SELECT l.id,l.price,k.fees,k.owner FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=? AND l.status='available' LIMIT 20",
  )
    .bind(event.type_id)
    .all();
  return c.json({ event, listings: listings.results });
});
app.use("/api/v1/*", async (c, next) => {
  await next();
});
app.post("/api/v1/tickets/:id/evidence", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const ticket = await c.env.DB.prepare(
    "SELECT id FROM tickets WHERE id=? AND owner=?",
  )
    .bind(c.req.param("id"), u.id)
    .first();
  if (!ticket) return c.json({ error: "Not found" }, 404);
  const length = Number(c.req.header("Content-Length") || 0);
  if (length > 5_100_000) return c.json({ error: "File too large" }, 413);
  const form = await c.req.formData();
  const file = form.get("file");
  if (
    !(file instanceof File) ||
    file.size > 5_000_000 ||
    !["application/pdf", "image/jpeg", "image/png"].includes(file.type)
  )
    return c.json({ error: "Expected PDF, JPEG or PNG up to 5 MB" }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const signature =
    file.type === "application/pdf"
      ? [37, 80, 68, 70, 45]
      : file.type === "image/png"
        ? [137, 80, 78, 71, 13, 10, 26, 10]
        : [255, 216, 255];
  if (!signature.every((b, i) => bytes[i] === b))
    return c.json({ error: "Invalid file signature" }, 400);
  const key = id();
  await c.env.EVIDENCE.put(key, bytes, {
    httpMetadata: { contentType: file.type },
  });
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO evidence VALUES(?,?,?)").bind(
      id(),
      c.req.param("id"),
      key,
    ),
    audit(c.env.DB, u.id, "evidence_uploaded", c.req.param("id")),
  ]);
  return c.json({ ok: true });
});
app.get("/api/v1/evidence/:id", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const e = await c.env.DB.prepare(
    "SELECT e.object_key FROM evidence e JOIN tickets k ON k.id=e.ticket_id WHERE e.id=? AND (k.owner=? OR ?='admin')",
  )
    .bind(c.req.param("id"), u.id, u.role)
    .first<{ object_key: string }>();
  if (!e) return c.json({ error: "Not found" }, 404);
  const obj = await c.env.EVIDENCE.get(e.object_key);
  if (!obj) return c.json({ error: "Not found" }, 404);
  return new Response(obj.body, {
    headers: {
      "Content-Type":
        obj.httpMetadata?.contentType || "application/octet-stream",
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
app.post("/api/v1/listings", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const b = listingInput.parse(await c.req.json());
  const t = await c.env.DB.prepare(
    "SELECT k.* FROM tickets k WHERE k.type_id=? AND k.owner=? AND k.reference=? AND NOT EXISTS(SELECT 1 FROM listings l WHERE l.ticket_id=k.id)",
  )
    .bind(b.typeId, u.id, b.reference)
    .first<{ id: string; price: number; fees: number }>();
  if (!t)
    return c.json(
      {
        error: "No matching verified, unlisted sandbox ticket for this account",
      },
      400,
    );
  const p = evaluate(b.price, t.price, t.fees);
  if (!p.allowed) {
    await audit(c.env.DB, u.id, "price_blocked", JSON.stringify(p)).run();
    return c.json({ error: "Price exceeds ceiling", ...p }, 400);
  }
  const listing = id();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO listings VALUES(?,?,?,?,?)").bind(
      listing,
      t.id,
      b.price,
      "available",
      policy.version,
    ),
    audit(c.env.DB, u.id, "sandbox_verified_listing", listing),
  ]);
  await allocate(c.env.DB, b.typeId, c.env.MARKET_JOBS);
  return c.json({ id: listing });
});
async function allocate(
  db: D1Database,
  type: number,
  queue?: Queue<{ id: string }>,
) {
  const l = await db
    .prepare(
      "SELECT l.id FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=? AND l.status='available' AND NOT EXISTS(SELECT 1 FROM offers f WHERE f.listing_id=l.id AND f.status='active') ORDER BY l.id LIMIT 1",
    )
    .bind(type)
    .first<{ id: string }>();
  const w = await db
    .prepare(
      "SELECT id FROM waitlist WHERE type_id=? AND status='waiting' ORDER BY id LIMIT 1",
    )
    .bind(type)
    .first<{ id: number }>();
  if (!l || !w) return;
  const f = id();
  const results = await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO offers SELECT ?,?, ?,?,'active' WHERE EXISTS(SELECT 1 FROM waitlist WHERE id=? AND status='waiting') AND EXISTS(SELECT 1 FROM listings WHERE id=? AND status='available')",
      )
      .bind(f, w.id, l.id, now() + OFFER_DURATION_MS, w.id, l.id),
    db
      .prepare(
        "UPDATE listings SET status='offered' WHERE id=? AND EXISTS(SELECT 1 FROM offers WHERE id=?)",
      )
      .bind(l.id, f),
    db
      .prepare(
        "UPDATE waitlist SET status='offered' WHERE id=? AND EXISTS(SELECT 1 FROM offers WHERE id=?)",
      )
      .bind(w.id, f),
    db
      .prepare(
        "INSERT OR IGNORE INTO background_jobs SELECT ?,'offer_notification',?,'pending',? WHERE EXISTS(SELECT 1 FROM offers WHERE id=?)",
      )
      .bind(f, JSON.stringify({ entryId: w.id, offerId: f }), now(), f),
    audit(db, "system", "offer_allocated", l.id),
  ]);
  if (results[0].meta.changes && queue)
    try {
      await queue.send({ id: f });
    } catch {
      /* Scheduled retry dispatches pending jobs. */
    }
}
app.post("/api/v1/waitlists", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const b = z.object({ typeId: z.number().int() }).parse(await c.req.json());
  await c.env.DB.prepare(
    "INSERT INTO waitlist(user_id,type_id,joined) VALUES(?,?,?)",
  )
    .bind(u.id, b.typeId, now())
    .run();
  await allocate(c.env.DB, b.typeId, c.env.MARKET_JOBS);
  return c.json({ ok: true });
});
app.post("/api/v1/checkout", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const b = checkoutInput.parse(await c.req.json());
  const db = c.env.DB;
  const existing = await db
    .prepare("SELECT id,buyer FROM orders WHERE idem=?")
    .bind(b.key)
    .first<{ id: string; buyer: string }>();
  if (existing)
    return existing.buyer === u.id
      ? c.json({ id: existing.id })
      : c.json({ error: "Key conflict" }, 409);
  const l = await db
    .prepare(
      `SELECT l.*,k.owner,k.price original,k.fees,f.id offer_id,w.user_id offered_to,f.expires offer_exp FROM listings l JOIN tickets k ON k.id=l.ticket_id LEFT JOIN offers f ON f.listing_id=l.id AND f.status='active' LEFT JOIN waitlist w ON w.id=f.entry_id WHERE l.id=?`,
    )
    .bind(b.listingId)
    .first<{
      id: string;
      price: number;
      original: number;
      fees: number;
      owner: string;
      status: string;
      offer_id: string;
      offered_to: string;
      offer_exp: number;
    }>();
  if (
    !l ||
    l.owner === u.id ||
    !(
      l.status === "available" ||
      (l.status === "offered" && l.offered_to === u.id && l.offer_exp > now())
    ) ||
    !evaluate(l.price, l.original, l.fees).allowed
  )
    return c.json({ error: "Listing unavailable" }, 409);
  const secured = syntheticPayments.secure(l.price);
  const order = id();
  const result = await db.batch([
    db
      .prepare(
        "INSERT INTO orders SELECT ?,id,?,'awaiting_transfer',?,?,?,? FROM listings WHERE id=? AND ((status='available' AND NOT EXISTS(SELECT 1 FROM tickets k JOIN waitlist w ON w.type_id=k.type_id WHERE k.id=listings.ticket_id AND w.status='waiting')) OR (status='offered' AND EXISTS(SELECT 1 FROM offers f JOIN waitlist w ON w.id=f.entry_id WHERE f.listing_id=listings.id AND f.status='active' AND f.expires>? AND w.user_id=?)))",
      )
      .bind(
        order,
        u.id,
        now() + OFFER_DURATION_MS,
        b.key,
        policy.version,
        now(),
        l.id,
        now(),
        u.id,
      ),
    db
      .prepare(
        "UPDATE listings SET status='sold' WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=?)",
      )
      .bind(l.id, order),
    db
      .prepare(
        "INSERT INTO ledger SELECT ?,id,'payment_secured',? FROM orders WHERE id=?",
      )
      .bind(id(), secured.amount, order),
    db
      .prepare(
        "UPDATE offers SET status='accepted' WHERE listing_id=? AND status='active' AND EXISTS(SELECT 1 FROM orders WHERE id=?)",
      )
      .bind(l.id, order),
    db
      .prepare(
        "UPDATE waitlist SET status='fulfilled' WHERE id IN (SELECT entry_id FROM offers WHERE listing_id=? AND status='accepted')",
      )
      .bind(l.id),
    audit(db, u.id, "sandbox_checkout", order),
  ]);
  if (!result[0].meta.changes)
    return c.json({ error: "Listing unavailable" }, 409);
  return c.json({ id: order });
});
app.get("/api/v1/dashboard", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const db = c.env.DB;
  const orders = await db
    .prepare(
      `SELECT o.*,e.title,l.price,k.owner FROM orders o JOIN listings l ON l.id=o.listing_id JOIN tickets k ON k.id=l.ticket_id JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id WHERE o.buyer=? OR k.owner=? ORDER BY o.created DESC`,
    )
    .bind(u.id, u.id)
    .all();
  const queue = await db
    .prepare(
      "SELECT w.*,e.title,f.listing_id,f.expires,f.id offer_id FROM waitlist w JOIN ticket_types t ON t.id=w.type_id JOIN events e ON e.id=t.event_id LEFT JOIN offers f ON f.entry_id=w.id AND f.status='active' WHERE w.user_id=?",
    )
    .bind(u.id)
    .all();
  const listings = await db
    .prepare(
      "SELECT l.*,e.title FROM listings l JOIN tickets k ON k.id=l.ticket_id JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id WHERE k.owner=?",
    )
    .bind(u.id)
    .all();
  const inventory = await db
    .prepare(
      "SELECT k.id,k.type_id,k.reference,k.price,k.fees,e.title FROM tickets k JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id WHERE k.owner=? AND NOT EXISTS(SELECT 1 FROM listings l WHERE l.ticket_id=k.id)",
    )
    .bind(u.id)
    .all();
  const saved = await db
    .prepare(
      "SELECT e.id,e.title FROM saved s JOIN events e ON e.id=s.event_id WHERE s.user_id=?",
    )
    .bind(u.id)
    .all();
  const notifications = await db
    .prepare(
      "SELECT * FROM notifications WHERE user_id=? ORDER BY created DESC",
    )
    .bind(u.id)
    .all();
  return c.json({
    orders: orders.results,
    queue: queue.results,
    listings: listings.results,
    inventory: inventory.results,
    saved: saved.results,
    notifications: notifications.results,
  });
});
app.post("/api/v1/orders/:id/action", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const b = z
    .object({ action: z.enum(["transfer", "confirm", "dispute", "resolve"]) })
    .parse(await c.req.json());
  const db = c.env.DB;
  const o = await db
    .prepare(
      "SELECT o.*,k.owner,l.price FROM orders o JOIN listings l ON l.id=o.listing_id JOIN tickets k ON k.id=l.ticket_id WHERE o.id=?",
    )
    .bind(c.req.param("id"))
    .first<{
      id: string;
      buyer: string;
      owner: string;
      status: string;
      price: number;
    }>();
  if (!o) return c.json({ error: "Not found" }, 404);
  let target = "";
  if (
    b.action === "transfer" &&
    u.id === o.owner &&
    o.status === "awaiting_transfer"
  )
    target = "awaiting_confirmation";
  if (
    b.action === "confirm" &&
    u.id === o.buyer &&
    o.status === "awaiting_confirmation"
  )
    target = "completed";
  if (
    b.action === "dispute" &&
    u.id === o.buyer &&
    o.status === "awaiting_confirmation"
  )
    target = "disputed";
  if (b.action === "resolve" && u.role === "admin" && o.status === "disputed")
    target = "refunded";
  if (!target || !canTransition(o.status, target))
    return c.json({ error: "Action not permitted" }, 403);
  if (target === "awaiting_confirmation") syntheticTickets.initiate(o.id);
  if (target === "completed") syntheticPayments.payout(o.price, true, false);
  if (target === "refunded") syntheticPayments.refund(o.price);
  const statements = [
    db
      .prepare("UPDATE orders SET status=? WHERE id=? AND status=?")
      .bind(target, o.id, o.status),
    audit(db, u.id, b.action, o.id),
  ];
  if (target === "completed" || target === "refunded")
    statements.push(
      db
        .prepare(
          "INSERT OR IGNORE INTO ledger SELECT ?,id,?,? FROM orders WHERE id=? AND status=?",
        )
        .bind(
          id(),
          target === "completed" ? "seller_payout" : "refund",
          o.price,
          o.id,
          target,
        ),
    );
  if (target === "refunded")
    statements.push(
      db
        .prepare("UPDATE disputes SET status='resolved' WHERE order_id=?")
        .bind(o.id),
    );
  if (target === "disputed")
    statements.push(
      db
        .prepare("INSERT OR IGNORE INTO disputes VALUES(?,?,?,'open')")
        .bind(id(), o.id, "Buyer reported transfer problem"),
    );
  await db.batch(statements);
  return c.json({ status: target });
});
async function expireOffers(db: D1Database, queue?: Queue<{ id: string }>) {
  const expired = await db
    .prepare(
      "SELECT f.id,f.listing_id,f.entry_id,k.type_id FROM offers f JOIN listings l ON l.id=f.listing_id JOIN tickets k ON k.id=l.ticket_id WHERE f.status='active' AND f.expires<=?",
    )
    .bind(now())
    .all<{
      id: string;
      listing_id: string;
      entry_id: number;
      type_id: number;
    }>();
  for (const f of expired.results) {
    await db.batch([
      db
        .prepare(
          "UPDATE offers SET status='expired' WHERE id=? AND status='active'",
        )
        .bind(f.id),
      db
        .prepare(
          "UPDATE listings SET status='available' WHERE id=? AND status='offered' AND NOT EXISTS(SELECT 1 FROM offers WHERE listing_id=? AND status='active')",
        )
        .bind(f.listing_id, f.listing_id),
      db
        .prepare(
          "UPDATE waitlist SET status='expired' WHERE id=? AND status='offered'",
        )
        .bind(f.entry_id),
      audit(db, "system", "offer_expired", f.id),
    ]);
    await allocate(db, f.type_id, queue);
  }
}
app.post("/api/v1/offers/:id/decline", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const db = c.env.DB;
  const f = await db
    .prepare(
      "SELECT f.*,w.type_id FROM offers f JOIN waitlist w ON w.id=f.entry_id WHERE f.id=? AND w.user_id=? AND f.status='active'",
    )
    .bind(c.req.param("id"), u.id)
    .first<{
      id: string;
      listing_id: string;
      entry_id: number;
      type_id: number;
    }>();
  if (!f) return c.json({ error: "Offer unavailable" }, 404);
  await db.batch([
    db
      .prepare(
        "UPDATE offers SET status='declined' WHERE id=? AND status='active'",
      )
      .bind(f.id),
    db
      .prepare(
        "UPDATE listings SET status='available' WHERE id=? AND status='offered'",
      )
      .bind(f.listing_id),
    db
      .prepare("UPDATE waitlist SET status='declined' WHERE id=?")
      .bind(f.entry_id),
    audit(db, u.id, "offer_declined", f.id),
  ]);
  await allocate(db, f.type_id, c.env.MARKET_JOBS);
  return c.json({ ok: true });
});
app.post("/api/v1/saved/:id", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const db = c.env.DB;
  const r = await db
    .prepare("INSERT OR IGNORE INTO saved VALUES(?,?)")
    .bind(u.id, Number(c.req.param("id")))
    .run();
  if (!r.meta.changes)
    await db
      .prepare("DELETE FROM saved WHERE user_id=? AND event_id=?")
      .bind(u.id, Number(c.req.param("id")))
      .run();
  return c.json({ ok: true });
});
app.get("/api/v1/transparency", async (c) => {
  const r = await c.env.DB.prepare(
    "SELECT (SELECT count(*) FROM orders WHERE status='completed') completed,(SELECT count(*) FROM audit WHERE action='price_blocked') blocked,(SELECT count(*) FROM waitlist) waitlist,(SELECT count(*) FROM orders WHERE status='disputed') disputes",
  ).first();
  return c.json(r);
});
app.get("/api/v1/admin", async (c) => {
  if (c.get("user")?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const r = await c.env.DB.prepare(
    "SELECT o.*,e.title FROM orders o JOIN listings l ON l.id=o.listing_id JOIN tickets k ON k.id=l.ticket_id JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id ORDER BY o.created DESC",
  ).all();
  const offers = await c.env.DB.prepare(
    "SELECT id,expires FROM offers WHERE status='active'",
  ).all();
  const logs = await c.env.DB.prepare(
    "SELECT * FROM audit ORDER BY id DESC LIMIT 100",
  ).all();
  return c.json({
    orders: r.results,
    audit: logs.results,
    offers: offers.results,
  });
});
app.post("/api/v1/admin/expire-offer", async (c) => {
  if (c.env.SANDBOX !== "true" || c.get("user")?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const { offerId } = z
    .object({ offerId: z.string() })
    .parse(await c.req.json());
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE offers SET expires=0 WHERE id=? AND status='active'",
    ).bind(offerId),
    audit(c.env.DB, c.get("user")!.id, "sandbox_expire_offer", offerId),
  ]);
  await expireOffers(c.env.DB, c.env.MARKET_JOBS);
  return c.json({ ok: true });
});
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<{ id: string }>, env: Env) {
    for (const message of batch.messages) {
      try {
        const job = await env.DB.prepare(
          "SELECT payload FROM background_jobs WHERE id=? AND status='pending'",
        )
          .bind(message.body.id)
          .first<{ payload: string }>();
        if (job) {
          const payload = JSON.parse(job.payload) as {
            entryId: number;
            offerId: string;
          };
          await env.DB.batch([
            env.DB.prepare(
              "INSERT OR IGNORE INTO notifications SELECT ?,user_id,'A ticket offer is available',?,NULL FROM waitlist WHERE id=?",
            ).bind(message.body.id, now(), payload.entryId),
            env.DB.prepare(
              "UPDATE background_jobs SET status='completed' WHERE id=?",
            ).bind(message.body.id),
          ]);
        }
        message.ack();
      } catch {
        message.retry();
      }
    }
  },
  async scheduled(_controller: ScheduledController, env: Env) {
    await expireOffers(env.DB, env.MARKET_JOBS);
    const pending = await env.DB.prepare(
      "SELECT id FROM background_jobs WHERE status='pending' LIMIT 100",
    ).all<{ id: string }>();
    for (const job of pending.results)
      await env.MARKET_JOBS.send({ id: job.id });
  },
};
