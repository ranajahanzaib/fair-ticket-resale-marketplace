import { processTransferWebhook } from "./webhooks";
import { signWebhook } from "@facevalue/payments";
import { openapi } from "./openapi";
import { venueInput, eventInput, policyInput } from "@facevalue/contracts";
import { assessTicket, recordEvaluation } from "./compliance";
import { OFFER_DURATION_MS } from "@facevalue/waitlist";
import { syntheticTickets } from "@facevalue/ticket-providers";
import { listingInput, checkoutInput } from "@facevalue/contracts";
import { createAuth } from "./auth";
import { Hono } from "hono";
import { z } from "zod";
import { canTransition } from "@facevalue/domain";
import { syntheticPayments } from "@facevalue/payments";
import { evaluateCompliance } from "@facevalue/policy-engine";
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
  if (c.req.method === "POST") {
    const ip = c.req.header("CF-Connecting-IP") || "local";
    const salt =
      c.env.AUTH_SECRET ||
      (c.env.SANDBOX === "true" ? "local-rate-limit-sandbox" : "");
    if (!salt)
      return c.json({ error: "Authentication configuration required" }, 503);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(salt + ":" + ip),
    );
    const key =
      Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("") +
      ":" +
      Math.floor(now() / 60000);
    const limit = await c.env.DB.prepare(
      "INSERT INTO rate_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
    )
      .bind(key, now() + 120000)
      .first<{ count: number }>();
    if ((limit?.count ?? 0) > 120)
      return c.json({ error: "Request limit exceeded" }, 429);
  }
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
  await c.env.DB.prepare(
    "UPDATE reservations SET status='expired' WHERE status='active' AND expires<=?",
  )
    .bind(now())
    .run();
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
app.get("/api/v1/openapi.json", (c) => c.json(openapi()));
app.get("/api/v1/venues", async (c) =>
  c.json(
    (await c.env.DB.prepare("SELECT * FROM venues ORDER BY name").all())
      .results,
  ),
);
app.get("/api/v1/admin/:collection", async (c) => {
  if (c.get("user")?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const collection = c.req.param("collection");
  const queries: Record<string, string> = {
    events:
      "SELECT e.*,v.name venue FROM events e JOIN venues v ON v.id=e.venue_id",
    venues: "SELECT * FROM venues",
    users: "SELECT id,name,role FROM users",
    listings:
      "SELECT l.id,l.price,l.status,e.title FROM listings l JOIN tickets k ON k.id=l.ticket_id JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id",
    evidence: "SELECT id,ticket_id FROM evidence",
    waitlist: "SELECT id,type_id,status,joined FROM waitlist",
    ledger: "SELECT * FROM ledger",
    policies: "SELECT id,effective,status,config FROM policy_versions",
    evaluations: "SELECT * FROM policy_evaluations",
  };
  if (!Object.hasOwn(queries, collection))
    return c.json({ error: "Not found" }, 404);
  const page = Math.max(
    1,
    Math.min(10000, Math.floor(Number(c.req.query("page")) || 1)),
  );
  const rows = await c.env.DB.prepare(
    queries[collection] + " LIMIT 100 OFFSET ?",
  )
    .bind((page - 1) * 100)
    .all();
  return c.json(rows.results);
});
app.post("/api/v1/admin/venues", async (c) => {
  const u = c.get("user");
  if (u?.role !== "admin") return c.json({ error: "Forbidden" }, 403);
  const b = venueInput.parse(await c.req.json());
  const r = await c.env.DB.prepare("INSERT INTO venues(name,city) VALUES(?,?)")
    .bind(b.name, b.city)
    .run();
  await audit(
    c.env.DB,
    u.id,
    "venue_created",
    String(r.meta.last_row_id),
  ).run();
  return c.json({ id: r.meta.last_row_id });
});
app.post("/api/v1/admin/events", async (c) => {
  const u = c.get("user");
  if (u?.role !== "admin") return c.json({ error: "Forbidden" }, 403);
  const b = eventInput.parse(await c.req.json());
  const result = await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO events(title,category,venue_id,starts,art,description) VALUES(?,?,?,?,?,?)",
    ).bind(b.title, b.category, b.venueId, b.starts, b.art, b.description),
    c.env.DB.prepare(
      "INSERT INTO ticket_types(event_id,name,price,fees) VALUES(last_insert_rowid(),'General admission',?,?)",
    ).bind(b.price, b.fees),
  ]);
  const eventId = result[0].meta.last_row_id;
  await audit(c.env.DB, u.id, "event_created", String(eventId)).run();
  return c.json({ id: eventId });
});
app.post("/api/v1/listings/:id/cancel", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const db = c.env.DB;
  const r = await db.batch([
    db
      .prepare(
        "UPDATE listings SET status='cancelled' WHERE id=? AND status='available' AND EXISTS(SELECT 1 FROM tickets k WHERE k.id=listings.ticket_id AND k.owner=?) AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.listing_id=listings.id AND r.status='active')",
      )
      .bind(c.req.param("id"), u.id),
    db
      .prepare(
        "INSERT INTO audit(actor,action,detail,created) SELECT ?,'listing_cancelled',?,? WHERE EXISTS(SELECT 1 FROM listings WHERE id=? AND status='cancelled')",
      )
      .bind(u.id, c.req.param("id"), now(), c.req.param("id")),
  ]);
  if (!r[0].meta.changes)
    return c.json({ error: "Listing cannot be cancelled" }, 409);
  return c.json({ ok: true });
});
app.post("/api/v1/admin/policies", async (c) => {
  const u = c.get("user");
  if (c.env.SANDBOX !== "true" || u?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const b = policyInput.parse(await c.req.json());
  if (
    b.status === "sandbox" &&
    b.effective < new Date().toISOString().slice(0, 10)
  )
    return c.json({ error: "Sandbox activation cannot be backdated" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO policy_versions VALUES(?,'uk',?,?,?)").bind(
      b.id,
      b.effective,
      b.status,
      JSON.stringify(b.config),
    ),
    c.env.DB.prepare("INSERT INTO policies VALUES(?,?,?)").bind(
      b.id,
      b.effective,
      JSON.stringify(b.config),
    ),
    audit(c.env.DB, u.id, "policy_created", b.id),
  ]);
  return c.json({ id: b.id });
});
app.get("/api/v1/policies", async (c) => {
  const versions = await c.env.DB.prepare(
    "SELECT id,jurisdiction_id,effective,status,config FROM policy_versions ORDER BY effective DESC",
  ).all();
  return c.json(versions.results);
});
app.get("/api/v1/events", async (c) => {
  const q = c.req.query();
  const page = Math.max(1, Number(q.page) || 1);
  const rows = await c.env.DB.prepare(
    `SELECT e.*,v.name venue,v.city,t.id type_id,t.price,t.fees,(SELECT count(*) FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=t.id AND l.status='available' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.listing_id=l.id AND r.status='active')) available,(SELECT min(l.price) FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=t.id AND l.status='available' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.listing_id=l.id AND r.status='active')) resale FROM events e JOIN venues v ON v.id=e.venue_id JOIN ticket_types t ON t.event_id=e.id WHERE (?='' OR lower(e.title||' '||v.name) LIKE ?) AND (?='' OR e.category=?) AND (?='' OR e.starts>=?) AND (?='' OR e.starts<=?) AND (?='' OR v.name=?) AND t.price>=? AND t.price<=? AND (?<> '1' OR EXISTS(SELECT 1 FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=t.id AND l.status='available' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.listing_id=l.id AND r.status='active'))) ORDER BY e.starts LIMIT 12 OFFSET ?`,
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
      q.available || "",
      (page - 1) * 12,
    )
    .all();
  return c.json(rows.results);
});
app.get("/api/v1/events/:id", async (c) => {
  const event = await c.env.DB.prepare(
    "SELECT e.*,v.name venue,v.city,t.id type_id,t.price,t.fees FROM events e JOIN venues v ON v.id=e.venue_id JOIN ticket_types t ON t.event_id=e.id WHERE e.id=?",
  )
    .bind(c.req.param("id"))
    .first();
  if (!event) return c.json({ error: "Not found" }, 404);
  const listings = await c.env.DB.prepare(
    "SELECT l.id,l.price,k.fees FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE k.type_id=? AND l.status='available' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.listing_id=l.id AND r.status='active') LIMIT 20",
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
    "SELECT k.* FROM tickets k WHERE k.type_id=? AND k.owner=? AND k.reference=? AND NOT EXISTS(SELECT 1 FROM listings l WHERE l.ticket_id=k.id AND l.status<>'cancelled')",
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
  const assessment = await assessTicket(
    c.env.DB,
    t.id,
    c.env.SANDBOX === "true",
  );
  const p = evaluateCompliance({
    price: b.price,
    original: t.price,
    fees: assessment.eligibleFees,
    remaining: assessment.remaining,
    version: assessment.policy,
    timestamp: now(),
  });
  await recordEvaluation(
    c.env.DB,
    u.id,
    t.id,
    "publish",
    assessment.policy,
    p,
  ).run();
  if (!p.allowed) {
    await audit(c.env.DB, u.id, "price_blocked", JSON.stringify(p)).run();
    return c.json({ error: p.explanation, ...p }, 400);
  }
  const previous = await c.env.DB.prepare(
    "SELECT id FROM listings WHERE ticket_id=? AND status='cancelled'",
  )
    .bind(t.id)
    .first<{ id: string }>();
  const listing = previous?.id || id();
  const statement = previous
    ? c.env.DB.prepare(
        "UPDATE listings SET price=?,status='available',policy=? WHERE id=? AND status='cancelled'",
      ).bind(b.price, p.version, listing)
    : c.env.DB.prepare("INSERT INTO listings VALUES(?,?,?,?,?)").bind(
        listing,
        t.id,
        b.price,
        "available",
        p.version,
      );
  const result = await c.env.DB.batch([
    statement,
    c.env.DB.prepare(
      "INSERT INTO audit(actor,action,detail,created) SELECT ?,'sandbox_verified_listing',?,? WHERE EXISTS(SELECT 1 FROM listings WHERE id=? AND status='available')",
    ).bind(u.id, listing, now(), listing),
  ]);
  if (!result[0].meta.changes) return c.json({ error: "Listing changed" }, 409);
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
app.post("/api/v1/reservations", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const { listingId } = z
    .object({ listingId: z.string() })
    .parse(await c.req.json());
  const db = c.env.DB;
  const l = await db
    .prepare(
      "SELECT l.*,k.id ticket_id,k.owner,k.price original,k.fees FROM listings l JOIN tickets k ON k.id=l.ticket_id WHERE l.id=?",
    )
    .bind(listingId)
    .first<{
      ticket_id: string;
      owner: string;
      price: number;
      original: number;
      fees: number;
    }>();
  if (!l || l.owner === u.id)
    return c.json({ error: "Listing unavailable" }, 409);
  const a = await assessTicket(db, l.ticket_id, c.env.SANDBOX === "true");
  const decision = evaluateCompliance({
    price: l.price,
    original: l.original,
    fees: a.eligibleFees,
    remaining: a.remaining,
    version: a.policy,
    timestamp: now(),
  });
  if (!decision.allowed) return c.json({ error: decision.explanation }, 400);
  const reservation = id(),
    expires = now() + 300000;
  const result = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO reservations SELECT ?,l.id,?,'active',?,?,? FROM listings l
      JOIN tickets k ON k.id=l.ticket_id WHERE l.id=? AND k.owner<>? AND
      ((l.status='available' AND NOT EXISTS(SELECT 1 FROM waitlist w WHERE w.type_id=k.type_id AND w.status='waiting'))
      OR (l.status='offered' AND EXISTS(SELECT 1 FROM offers f JOIN waitlist w ON w.id=f.entry_id WHERE f.listing_id=l.id AND f.status='active' AND f.expires>? AND w.user_id=?)))`,
      )
      .bind(
        reservation,
        u.id,
        expires,
        a.policy.id,
        now(),
        listingId,
        u.id,
        now(),
        u.id,
      ),
    recordEvaluation(db, u.id, listingId, "reservation", a.policy, decision),
  ]);
  if (!result[0].meta.changes)
    return c.json({ error: "Listing unavailable" }, 409);
  return c.json({ id: reservation, expires, total: l.price, currency: "GBP" });
});
app.post("/api/v1/reservations/:id/cancel", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  await c.env.DB.prepare(
    "UPDATE reservations SET status='cancelled' WHERE id=? AND buyer=? AND status='active'",
  )
    .bind(c.req.param("id"), u.id)
    .run();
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
      `SELECT l.*,k.id ticket_id,k.owner,k.price original,k.fees,f.id offer_id,w.user_id offered_to,f.expires offer_exp FROM listings l JOIN tickets k ON k.id=l.ticket_id LEFT JOIN offers f ON f.listing_id=l.id AND f.status='active' LEFT JOIN waitlist w ON w.id=f.entry_id WHERE l.id=?`,
    )
    .bind(b.listingId)
    .first<{
      id: string;
      ticket_id: string;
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
    )
  )
    return c.json({ error: "Listing unavailable" }, 409);
  const assessment = await assessTicket(
    db,
    l.ticket_id,
    c.env.SANDBOX === "true",
  );
  const decision = evaluateCompliance({
    price: l.price,
    original: l.original,
    fees: assessment.eligibleFees,
    remaining: assessment.remaining,
    version: assessment.policy,
    timestamp: now(),
  });
  await recordEvaluation(
    db,
    u.id,
    l.id,
    "checkout",
    assessment.policy,
    decision,
  ).run();
  if (!decision.allowed) return c.json({ error: decision.explanation }, 400);
  const secured = syntheticPayments.secure(l.price);
  const order = id();
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO orders SELECT ?,id,?,'awaiting_transfer',?,?,?,? FROM listings WHERE id=? AND
        ((? IS NULL AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.listing_id=listings.id AND r.status='active'))
         OR EXISTS(SELECT 1 FROM reservations r WHERE r.id=? AND r.listing_id=listings.id AND r.buyer=? AND r.status='active' AND r.expires>?))
        AND ((status='available' AND NOT EXISTS(SELECT 1 FROM tickets k JOIN waitlist w ON w.type_id=k.type_id WHERE k.id=listings.ticket_id AND w.status='waiting')) OR (status='offered' AND EXISTS(SELECT 1 FROM offers f JOIN waitlist w ON w.id=f.entry_id WHERE f.listing_id=listings.id AND f.status='active' AND f.expires>? AND w.user_id=?)))`,
      )
      .bind(
        order,
        u.id,
        now() + OFFER_DURATION_MS,
        b.key,
        decision.version,
        now(),
        l.id,
        b.reservationId ?? null,
        b.reservationId ?? null,
        u.id,
        now(),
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
    db
      .prepare(
        "UPDATE reservations SET status='consumed' WHERE id=? AND buyer=? AND EXISTS(SELECT 1 FROM orders WHERE id=?)",
      )
      .bind(b.reservationId ?? null, u.id, order),
    audit(db, u.id, "sandbox_checkout", order),
  ]);
  if (!result[0].meta.changes)
    return c.json({ error: "Listing unavailable" }, 409);
  return c.json({ id: order });
});
app.post("/api/v1/notifications/preferences", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const { offerNotifications } = z
    .object({ offerNotifications: z.boolean() })
    .parse(await c.req.json());
  await c.env.DB.prepare(
    "INSERT INTO notification_preferences VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET offer_notifications=excluded.offer_notifications",
  )
    .bind(u.id, offerNotifications ? 1 : 0)
    .run();
  return c.json({ ok: true });
});
app.get("/api/v1/dashboard", async (c) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Sign in required" }, 401);
  const db = c.env.DB;
  const orders = await db
    .prepare(
      `SELECT o.*,e.title,l.price,k.owner,(SELECT status FROM transfers f WHERE f.order_id=o.id) transfer_status FROM orders o JOIN listings l ON l.id=o.listing_id JOIN tickets k ON k.id=l.ticket_id JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id WHERE o.buyer=? OR k.owner=? ORDER BY o.created DESC`,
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
      "SELECT k.id,k.type_id,k.reference,k.price,k.fees,e.title FROM tickets k JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id WHERE k.owner=? AND NOT EXISTS(SELECT 1 FROM listings l WHERE l.ticket_id=k.id AND l.status<>'cancelled')",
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
  const preferences = await db
    .prepare(
      "SELECT offer_notifications FROM notification_preferences WHERE user_id=?",
    )
    .bind(u.id)
    .first<{ offer_notifications: number }>();
  return c.json({
    offerNotifications: preferences?.offer_notifications !== 0,
    userId: u.id,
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
  if (target === "completed") {
    const verified = await db
      .prepare(
        "SELECT id FROM transfers WHERE order_id=? AND status='verified'",
      )
      .bind(o.id)
      .first();
    if (!verified)
      return c.json({ error: "Provider verification required" }, 409);
  }
  if (target === "awaiting_confirmation") syntheticTickets.initiate(o.id);
  if (target === "completed") syntheticPayments.payout(o.price, true, false);
  if (target === "refunded") syntheticPayments.refund(o.price);
  const statements = [
    db
      .prepare("UPDATE orders SET status=? WHERE id=? AND status=?")
      .bind(target, o.id, o.status),
    audit(db, u.id, b.action, o.id),
  ];
  if (target === "awaiting_confirmation")
    statements.push(
      db
        .prepare(
          "INSERT OR IGNORE INTO transfers SELECT ?,id,?,'initiated',?,NULL FROM orders WHERE id=? AND status='awaiting_confirmation'",
        )
        .bind(id(), "sandbox-transfer-" + o.id, now(), o.id),
    );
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
  const db = c.env.DB;
  const from = Number(c.req.query("from") || 0),
    to = Number(c.req.query("to") || now());
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to)
    return c.json({ error: "Invalid date range" }, 400);
  const summary = await db
    .prepare(
      `SELECT
 (SELECT count(*) FROM orders WHERE status='completed' AND created BETWEEN ? AND ?) completed,
 (SELECT count(*) FROM audit WHERE action='price_blocked' AND created BETWEEN ? AND ?) blocked,
 (SELECT count(*) FROM waitlist WHERE joined BETWEEN ? AND ?) waitlist,
 (SELECT count(*) FROM waitlist WHERE status='fulfilled' AND joined BETWEEN ? AND ?) fulfilled,
 (SELECT count(*) FROM orders WHERE status='disputed' AND created BETWEEN ? AND ?) disputes,
 (SELECT count(*) FROM orders WHERE status='refunded' AND created BETWEEN ? AND ?) refunds,
 (SELECT coalesce(sum(l.price),0) FROM orders o JOIN listings l ON l.id=o.listing_id WHERE o.status='completed' AND o.created BETWEEN ? AND ?) resaleTotal,
 (SELECT coalesce(sum(k.price+k.fees),0) FROM orders o JOIN listings l ON l.id=o.listing_id JOIN tickets k ON k.id=l.ticket_id WHERE o.status='completed' AND o.created BETWEEN ? AND ?) originalTotal
 `,
    )
    .bind(
      from,
      to,
      from,
      to,
      from,
      to,
      from,
      to,
      from,
      to,
      from,
      to,
      from,
      to,
      from,
      to,
    )
    .first();
  const durations = await db
    .prepare(
      "SELECT t.verified-o.created duration FROM transfers t JOIN orders o ON o.id=t.order_id WHERE t.verified IS NOT NULL AND o.status='completed' AND o.created BETWEEN ? AND ? ORDER BY duration",
    )
    .bind(from, to)
    .all<{ duration: number }>();
  const d = durations.results.map((r) => r.duration),
    n = d.length;
  const median = n
    ? (d[Math.floor((n - 1) / 2)] + d[Math.floor(n / 2)]) / 2
    : null;
  return c.json({
    ...summary,
    medianTransferMs: median,
    platformFees: 0,
    from,
    to,
    coverage:
      "Recorded sandbox transactions; platform fees are zero under the active sandbox policy.",
  });
});
app.get("/api/v1/admin", async (c) => {
  if (c.get("user")?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const r = await c.env.DB.prepare(
    "SELECT o.*,e.title FROM orders o JOIN listings l ON l.id=o.listing_id JOIN tickets k ON k.id=l.ticket_id JOIN ticket_types t ON t.id=k.type_id JOIN events e ON e.id=t.event_id ORDER BY o.created DESC",
  ).all();
  const offers = await c.env.DB.prepare(
    "SELECT f.id,f.expires,w.type_id FROM offers f JOIN waitlist w ON w.id=f.entry_id WHERE f.status='active'",
  ).all();
  const logs = await c.env.DB.prepare(
    "SELECT * FROM audit ORDER BY id DESC LIMIT 100",
  ).all();
  const transfers = await c.env.DB.prepare(
    "SELECT * FROM transfers WHERE status='initiated'",
  ).all();
  return c.json({
    orders: r.results,
    audit: logs.results,
    offers: offers.results,
    transfers: transfers.results,
  });
});
app.post("/api/v1/webhooks/synthetic", async (c) => {
  if (c.env.SANDBOX !== "true") return c.json({ error: "Forbidden" }, 403);
  const payload = await c.req.text();
  if (payload.length > 4096) return c.json({ error: "Payload too large" }, 413);
  const result = await processTransferWebhook(
    c.env.DB,
    payload,
    c.req.header("X-Signature") || "",
    "facevalue-local-synthetic-webhook",
  );
  return c.json(
    result,
    result.status === 200
      ? 200
      : result.status === 401
        ? 401
        : result.status === 400
          ? 400
          : 409,
  );
});
app.post("/api/v1/admin/verify-transfer", async (c) => {
  if (c.env.SANDBOX !== "true" || c.get("user")?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const { orderId } = z
    .object({ orderId: z.string() })
    .parse(await c.req.json());
  const payload = JSON.stringify({
    id: id(),
    orderId,
    kind: "transfer.verified",
    timestamp: now(),
  });
  const secret = "facevalue-local-synthetic-webhook";
  const result = await processTransferWebhook(
    c.env.DB,
    payload,
    await signWebhook(payload, secret),
    secret,
  );
  return c.json(result, result.status === 200 ? 200 : 409);
});
app.post("/api/v1/admin/issue-ticket", async (c) => {
  const u = c.get("user");
  if (c.env.SANDBOX !== "true" || u?.role !== "admin")
    return c.json({ error: "Forbidden" }, 403);
  const { typeId } = z
    .object({ typeId: z.number().int().positive() })
    .parse(await c.req.json());
  const db = c.env.DB;
  const t = await db
    .prepare("SELECT price,fees FROM ticket_types WHERE id=?")
    .bind(typeId)
    .first<{ price: number; fees: number }>();
  if (!t) return c.json({ error: "Ticket type not found" }, 404);
  const ticket = id(),
    order = id(),
    reference = "sandbox-" + id();
  await db.batch([
    db
      .prepare("INSERT INTO tickets VALUES(?,?,?,?,?,?)")
      .bind(ticket, typeId, "seller", reference, t.price, t.fees),
    db
      .prepare("INSERT INTO ticket_purchase_orders VALUES(?,?,?,1,1)")
      .bind(order, "seller", typeId),
    db
      .prepare("INSERT INTO ticket_order_links VALUES(?,?)")
      .bind(ticket, order),
    audit(db, u.id, "sandbox_ticket_issued", ticket),
  ]);
  return c.json({ id: ticket });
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
    await env.DB.prepare("DELETE FROM rate_limits WHERE expires<=?")
      .bind(now())
      .run();
    await expireOffers(env.DB, env.MARKET_JOBS);
    const pending = await env.DB.prepare(
      "SELECT id FROM background_jobs WHERE status='pending' LIMIT 100",
    ).all<{ id: string }>();
    for (const job of pending.results)
      await env.MARKET_JOBS.send({ id: job.id });
  },
};
