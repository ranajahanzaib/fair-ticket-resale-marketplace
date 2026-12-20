import { expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "./index";
it("authenticates exact payloads and rejects altered signatures", async () => {
  const signature = await signWebhook('{"event":"test"}', "secret");
  expect(await verifyWebhook('{"event":"test"}', signature, "secret")).toBe(
    true,
  );
  expect(await verifyWebhook('{"event":"other"}', signature, "secret")).toBe(
    false,
  );
  expect(await verifyWebhook('{"event":"test"}', signature, "wrong")).toBe(
    false,
  );
});
