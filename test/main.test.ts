import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import {
  install,
  uninstall,
  handleWebhook,
  normaliseWebhook,
  normaliseOrderEvent,
  normaliseProductEvent,
  RETIRED_MESSAGE,
} from "../src/main.ts";
import { WoocommerceErrorCode } from "../src/error.ts";

const srcDir = join(import.meta.dir, "..", "src");

describe("woocommerce manifest", () => {
  test("identity", () => {
    expect(manifest.slug).toBe("woocommerce");
    expect(manifest.version).toBe("1.0.1");
    expect(manifest.attribution?.trailblazer).toBeUndefined();
  });

  test("requires pins the woocommerce-api http_basic credential on operator-endpoint, no destinationHosts", () => {
    expect(manifest.requires).toEqual([
      {
        role: "woocommerce-api",
        issuer: "operator-endpoint",
        shape: "http_basic",
        purpose:
          "Reads orders, products, customers and coupons from the connected store. HTTP Basic, REST consumer key and secret; the operator binds the store origin.",
      },
    ]);
    expect(manifest.requires![0]!.purpose!.length).toBeLessThanOrEqual(200);
    expect(manifest.requires![0]).not.toHaveProperty("destinationHosts");
  });

  test("permissions are exactly these, with one egress grant and no webhooks.subscribe", () => {
    expect(manifest.permissions).toEqual([
      { domain: "egress", action: "authenticated_send", qualifier: ["woocommerce-api"] },
    ]);
    expect(manifest.permissions.filter((p) => p.domain === "egress")).toHaveLength(1);
    expect(manifest.permissions.some((p) => p.domain === "webhooks")).toBe(false);
    expect(manifest.permissions.some((p) => p.domain === "tables")).toBe(false); // no tables create/schema, no tables use in src
  });

  test("declares the api_get sandbox function on src/background.ts", () => {
    const fns = manifest.surfaces.background_logic!.functions!;
    expect(fns.map((f) => f.name)).toEqual(["api_get"]);
    expect(fns[0]!.runtime).toBe("bun");
    expect(fns[0]!.tier).toBe("sandbox");
    expect(fns[0]!.entry_point).toBe("src/background.ts");
  });

  test("declares no schema (nothing is persisted)", () => {
    expect(manifest.schema).toBeUndefined();
  });

  test("launch scope: no hooks and no webhookIngress", () => {
    const m = manifest as unknown as Record<string, unknown>;
    expect(m["hooks"]).toBeUndefined();
    expect(m["webhookIngress"]).toBeUndefined();
  });

});

describe("retired entry points", () => {
  test("install refuses with the typed code, whatever it is given", async () => {
    for (const args of [[], [{ config: { WOOCOMMERCE_STORE_URL: "https://shop.example.com" } }]]) {
      let caught: unknown;
      try {
        await install(...args);
      } catch (e) {
        caught = e;
      }
      expect((caught as { code?: string }).code).toBe(WoocommerceErrorCode.CREDENTIAL_BROKER_UNAVAILABLE);
      expect((caught as Error).message).toBe(RETIRED_MESSAGE);
    }
    expect(WoocommerceErrorCode.CREDENTIAL_BROKER_UNAVAILABLE).toBe(
      "WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE",
    );
  });

  test("handleWebhook refuses even for a well-formed delivery", async () => {
    let caught: unknown;
    try {
      await handleWebhook({
        headers: { "x-wc-webhook-topic": "order.created" },
        rawBody: '{"id":1}',
      });
    } catch (e) {
      caught = e;
    }
    expect((caught as { code?: string }).code).toBe("WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE");
  });

  test("uninstall is a harmless no-op", () => {
    expect(uninstall()).toBeUndefined();
  });
});

describe("normaliseWebhook (pure)", () => {
  test("order.created", () => {
    const rawBody = JSON.stringify({
      id: 42,
      number: "WC-42",
      status: "processing",
      total: "29.99",
      currency: "EUR",
      billing: { email: "customer@example.com" },
      date_created: "2026-05-16T10:00:00Z",
    });
    const r = normaliseWebhook({
      headers: { "x-wc-webhook-topic": "order.created", "x-wc-webhook-delivery-id": "d-1" },
      rawBody,
    });
    expect(r.accepted).toBe(true);
    if (!r.accepted || r.eventType !== "order") throw new Error("expected order");
    expect(r.event).toMatchObject({
      eventId: "d-1",
      topic: "order.created",
      orderId: 42,
      orderNumber: "WC-42",
      status: "processing",
      totalAmount: "29.99",
      currency: "EUR",
      customerEmail: "customer@example.com",
      createdAt: "2026-05-16T10:00:00Z",
    });
  });

  test("product.updated with mixed-case header names", () => {
    const r = normaliseWebhook({
      headers: { "X-WC-Webhook-Topic": "product.updated", "X-WC-Webhook-Delivery-ID": "d-2" },
      rawBody: JSON.stringify({ id: 99, name: "Test Product", price: "19.99" }),
    });
    if (!r.accepted || r.eventType !== "product") throw new Error("expected product");
    expect(r.event).toMatchObject({
      eventId: "d-2",
      productId: 99,
      name: "Test Product",
      type: "simple",
      status: "publish",
      price: "19.99",
      stockStatus: "instock",
    });
  });

  test("customer, unknown topic, invalid JSON", () => {
    const c = normaliseWebhook({ headers: { "x-wc-webhook-topic": "customer.created" }, rawBody: '{"id":5}' });
    expect(c).toEqual({ accepted: true, eventType: "customer", event: { id: 5 } });
    const u = normaliseWebhook({ headers: { "x-wc-webhook-topic": "coupon.created" }, rawBody: "{}" });
    expect(u).toEqual({ accepted: true, eventType: "unknown", topic: "coupon.created" });
    expect(normaliseWebhook({ headers: {}, rawBody: "not json" })).toEqual({
      accepted: false,
      reason: "invalid JSON body",
    });
    expect(normaliseWebhook({ headers: {}, rawBody: "[1]" })).toEqual({
      accepted: false,
      reason: "invalid JSON body",
    });
  });

  test("normaliser defaults", () => {
    const o = normaliseOrderEvent("e", "order.created", { id: 3 });
    expect(o.orderNumber).toBe("3");
    expect(o.totalAmount).toBe("0");
    expect(o.currency).toBe("USD");
    expect(o.customerEmail).toBe("");
    expect(normaliseProductEvent("e", "product.created", {}).productId).toBe(0);
  });
});

describe("no credential custody in src", () => {
  const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));

  test("src has the expected files", () => {
    expect(files.sort()).toEqual(["background.ts", "error.ts", "handlers.ts", "main.ts", "outbound.ts", "route-sender.ts", "webhook.ts"]);
  });

  test("no src file mentions kibo, client/consumer secret, refresh token, Authorization or process.env", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      // route-sender.ts sends the frame's plugin token as a Bearer header to the platform route; it is the only file that may.
      const pattern = f === "route-sender.ts" ? /kibo|client_secret|consumer_secret|refresh_token|process\.env/i : /kibo|client_secret|consumer_secret|refresh_token|authorization|process\.env/i;
      if (pattern.test(text)) {
        offenders.push(f);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("outbound.ts does no direct network I/O and imports no client", () => {
    const text = readFileSync(join(srcDir, "outbound.ts"), "utf8");
    expect(/\bfetch\s*\(/.test(text)).toBe(false);
    expect(text).not.toContain("@k9o/extension-runtime");
    expect(text).not.toContain("webhook-verify");
  });
});
