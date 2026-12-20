import { expect, test } from "@playwright/test";
test("sandbox listing, reservation, verification and transfer", async ({
  playwright,
}) => {
  test.skip(test.info().project.name !== "desktop", "API workflow runs once");
  const context = () =>
    playwright.request.newContext({ baseURL: "http://localhost:3000" });
  const seller = await context(),
    buyer = await context(),
    admin = await context();
  for (const [client, account] of [
    [seller, "seller"],
    [buyer, "buyer"],
    [admin, "admin"],
  ] as const) {
    expect(
      (await client.post("/api/v1/auth/login", { data: { account } })).ok(),
    ).toBeTruthy();
  }
  const dash = await (await seller.get("/api/v1/dashboard")).json();
  const k = dash.inventory.find(
    (ticket: { type_id: number }) => ticket.type_id % 7 !== 0,
  );
  test.skip(!k, "No remaining sandbox seller inventory");
  const payload = {
    typeId: k.type_id,
    reference: k.reference,
    price: k.price + k.fees,
  };
  expect(
    (
      await seller.post("/api/v1/listings", {
        data: { ...payload, price: payload.price + 1 },
      })
    ).status(),
  ).toBe(400);
  const listing = await (
    await seller.post("/api/v1/listings", { data: payload })
  ).json();
  const response = await buyer.post("/api/v1/reservations", {
    data: { listingId: listing.id },
  });
  expect(response.ok()).toBeTruthy();
  const reservation = await response.json();
  expect(
    (
      await buyer.post("/api/v1/reservations", {
        data: { listingId: listing.id },
      })
    ).status(),
  ).toBe(409);
  const data = {
    listingId: listing.id,
    key: crypto.randomUUID(),
    reservationId: reservation.id,
  };
  const order = await (await buyer.post("/api/v1/checkout", { data })).json();
  expect(order.id).toBeTruthy();
  expect(
    (await (await buyer.post("/api/v1/checkout", { data })).json()).id,
  ).toBe(order.id);
  const action = "/api/v1/orders/" + order.id + "/action";
  expect(
    (await buyer.post(action, { data: { action: "confirm" } })).status(),
  ).toBe(403);
  expect(
    (await seller.post(action, { data: { action: "transfer" } })).ok(),
  ).toBeTruthy();
  expect(
    (await buyer.post(action, { data: { action: "confirm" } })).status(),
  ).toBe(409);
  expect(
    (
      await admin.post("/api/v1/admin/verify-transfer", {
        data: { orderId: order.id },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (await buyer.post(action, { data: { action: "confirm" } })).ok(),
  ).toBeTruthy();
  await Promise.all([seller.dispose(), buyer.dispose(), admin.dispose()]);
});

test("FIFO offers advance after expiration", async ({ playwright }) => {
  test.skip(test.info().project.name !== "desktop", "API workflow runs once");
  const context = () =>
    playwright.request.newContext({ baseURL: "http://localhost:3000" });
  const admin = await context(),
    buyer = await context(),
    seller = await context();
  for (const [client, account] of [
    [admin, "admin"],
    [buyer, "buyer"],
    [seller, "seller"],
  ] as const)
    expect(
      (await client.post("/api/v1/auth/login", { data: { account } })).ok(),
    ).toBeTruthy();
  const created = await admin.post("/api/v1/admin/events", {
    data: {
      title: "Sandbox FIFO " + crypto.randomUUID(),
      category: "Comedy",
      venueId: 1,
      starts: "2030-01-01T19:30:00.000Z",
      art: "/art/4.jpg",
      description: "Synthetic queue integration test event.",
      price: 4500,
      fees: 450,
    },
  });
  expect(created.ok()).toBeTruthy();
  const event = await created.json();
  const detail = await (await buyer.get("/api/v1/events/" + event.id)).json();
  const typeId = detail.event.type_id;
  expect(
    (await buyer.post("/api/v1/waitlists", { data: { typeId } })).ok(),
  ).toBeTruthy();
  expect(
    (await admin.post("/api/v1/waitlists", { data: { typeId } })).ok(),
  ).toBeTruthy();
  const issued = await (
    await admin.post("/api/v1/admin/issue-ticket", { data: { typeId } })
  ).json();
  const inventory = (await (await seller.get("/api/v1/dashboard")).json())
    .inventory;
  const ticket = inventory.find((k: { id: string }) => k.id === issued.id);
  const listing = await seller.post("/api/v1/listings", {
    data: { typeId, reference: ticket.reference, price: 4950 },
  });
  expect(listing.ok()).toBeTruthy();
  const first = (
    await (await buyer.get("/api/v1/dashboard")).json()
  ).queue.find((w: { type_id: number }) => w.type_id === typeId);
  expect(first.status).toBe("offered");
  expect(
    (
      await admin.post("/api/v1/admin/expire-offer", {
        data: { offerId: first.offer_id },
      })
    ).ok(),
  ).toBeTruthy();
  const second = (
    await (await admin.get("/api/v1/dashboard")).json()
  ).queue.find((w: { type_id: number }) => w.type_id === typeId);
  expect(second.status).toBe("offered");
  await Promise.all([admin.dispose(), buyer.dispose(), seller.dispose()]);
});

test("concurrent checkout and disputed transfer refund", async ({
  playwright,
}) => {
  test.skip(test.info().project.name !== "desktop", "API workflow runs once");
  const context = () =>
    playwright.request.newContext({ baseURL: "http://localhost:3000" });
  const admin = await context(),
    buyer = await context(),
    seller = await context();
  for (const [client, account] of [
    [admin, "admin"],
    [buyer, "buyer"],
    [seller, "seller"],
  ] as const)
    expect(
      (await client.post("/api/v1/auth/login", { data: { account } })).ok(),
    ).toBeTruthy();
  const created = await (
    await admin.post("/api/v1/admin/events", {
      data: {
        title: "Sandbox dispute " + crypto.randomUUID(),
        category: "Theatre",
        venueId: 1,
        starts: "2030-01-01T19:30:00.000Z",
        art: "/art/2.jpg",
        description: "Synthetic dispute integration test event.",
        price: 4500,
        fees: 450,
      },
    })
  ).json();
  const detail = await (await buyer.get("/api/v1/events/" + created.id)).json();
  const typeId = detail.event.type_id;
  const issued = await (
    await admin.post("/api/v1/admin/issue-ticket", { data: { typeId } })
  ).json();
  const inventory = (await (await seller.get("/api/v1/dashboard")).json())
    .inventory;
  const ticket = inventory.find((k: { id: string }) => k.id === issued.id);
  const listing = await (
    await seller.post("/api/v1/listings", {
      data: { typeId, reference: ticket.reference, price: 4950 },
    })
  ).json();
  const attempts = await Promise.all(
    [1, 2].map(() =>
      buyer.post("/api/v1/checkout", {
        data: { listingId: listing.id, key: crypto.randomUUID() },
      }),
    ),
  );
  expect(attempts.map((r) => r.status()).sort()).toEqual([200, 409]);
  const order = await attempts.find((r) => r.ok())!.json();
  const action = "/api/v1/orders/" + order.id + "/action";
  expect(
    (await seller.post(action, { data: { action: "transfer" } })).ok(),
  ).toBeTruthy();
  expect(
    (await buyer.post(action, { data: { action: "dispute" } })).ok(),
  ).toBeTruthy();
  expect(
    (
      await admin.post("/api/v1/admin/verify-transfer", {
        data: { orderId: order.id },
      })
    ).status(),
  ).toBe(409);
  expect(
    (await buyer.post(action, { data: { action: "resolve" } })).status(),
  ).toBe(403);
  expect(
    (await admin.post(action, { data: { action: "resolve" } })).ok(),
  ).toBeTruthy();
  expect(
    (await buyer.post(action, { data: { action: "confirm" } })).status(),
  ).toBe(403);
  await Promise.all([admin.dispose(), buyer.dispose(), seller.dispose()]);
});
