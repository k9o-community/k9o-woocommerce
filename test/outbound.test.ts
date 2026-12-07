import { describe, expect, test } from "bun:test";
import {
  apiGet,
  refusingSender,
  WOOCOMMERCE_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "../src/outbound.ts";
import * as main from "../src/main.ts";
import { ExtensionError } from "../src/error.ts";

type Call = { role: string; request: SenderRequest };

function fakeSender(
  res: Partial<SenderResponse> | ((r: SenderRequest) => Partial<SenderResponse>),
): { sender: AuthenticatedSender; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    sender: {
      async send(role, request) {
        calls.push({ role, request });
        const r = typeof res === "function" ? res(request) : res;
        return { status: 200, headers: {}, body: "", ...r };
      },
    },
  };
}

async function err(p: Promise<unknown>): Promise<ExtensionError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ExtensionError);
    return e as ExtensionError;
  }
  throw new Error("expected rejection");
}

describe("apiGet request shape", () => {
  test("GET path-relative url under /wp-json/wc/v3, no credential headers", async () => {
    const { sender, calls } = fakeSender({ body: JSON.stringify({ id: 42, total: "29.99" }) });
    const out = await apiGet<{ id: number }>("orders/42", sender);
    expect(out).toEqual({ id: 42, total: "29.99" } as never);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role).toBe(WOOCOMMERCE_API_ROLE);
    expect(WOOCOMMERCE_API_ROLE).toBe("woocommerce-api");
    const r = calls[0]!.request;
    expect(r.method).toBe("GET");
    expect(r.url).toBe("/wp-json/wc/v3/orders/42");
    expect(r.url.startsWith("/")).toBe(true);
    expect(r.url).not.toMatch(/^[a-z]+:\/\//i);
    expect(r.headers).toEqual({ Accept: "application/json" });
    expect(r.body).toBeUndefined();
    const names = Object.keys(r.headers!).map((h) => h.toLowerCase());
    expect(names).not.toContain("authorization");
    expect(names.some((n) => /api-?key|token|secret/.test(n))).toBe(false);
  });

  test("a single leading slash is stripped", async () => {
    const { sender, calls } = fakeSender({ body: "[]" });
    await apiGet("/products/7", sender);
    expect(calls[0]!.request.url).toBe("/wp-json/wc/v3/products/7");
  });

  test("query string is preserved", async () => {
    const { sender, calls } = fakeSender({ body: "[]" });
    await apiGet("orders?status=processing&per_page=5", sender);
    expect(calls[0]!.request.url).toBe("/wp-json/wc/v3/orders?status=processing&per_page=5");
  });
});

describe("apiGet validation rejections make no call", () => {
  test("illegal resources", async () => {
    const { sender, calls } = fakeSender({ body: "{}" });
    const bad = [
      "",
      "   ",
      "/",
      "?x=1",
      "../../wp-admin",
      "orders/../../x",
      "./orders",
      "orders/./1",
      "https://evil.example/x",
      "//evil.example/x",
      "orders\u0000",
      "orders\nX-Injected: 1",
      "orders#frag",
      "orders\\1",
      "orders/%2e%2e/x",
      "orders/%2E%2E/x",
      undefined as unknown as string,
      42 as unknown as string,
    ];
    for (const b of bad) {
      expect((await err(apiGet(b, sender))).code).toBe("WOOCOMMERCE_VALIDATION_ERROR");
    }
    expect(calls).toHaveLength(0);
  });
});

describe("apiGet response and error mapping", () => {
  const run = (res: Partial<SenderResponse>) => apiGet("orders", fakeSender(res).sender);

  test("non-2xx -> WOOCOMMERCE_API_ERROR with the original message text and status", async () => {
    for (const status of [400, 401, 403, 404, 429, 500, 302]) {
      const e = await err(run({ status, body: "nope" }));
      expect(e.code).toBe("WOOCOMMERCE_API_ERROR");
      expect(e.message).toBe(`WooCommerce API error ${status}: nope`);
      expect(e.details?.["status"]).toBe(status);
    }
  });

  test("error body is truncated", async () => {
    const e = await err(run({ status: 500, body: "x".repeat(5000) }));
    expect(e.message.length).toBeLessThan(600);
    expect(e.message.endsWith("...")).toBe(true);
  });

  test("empty error body reports (unreadable) like before", async () => {
    const e = await err(run({ status: 502, body: "" }));
    expect(e.message).toBe("WooCommerce API error 502: (unreadable)");
  });

  test("boundary statuses 199 and 300 are errors, 200 and 299 succeed", async () => {
    expect((await err(run({ status: 199, body: "{}" }))).code).toBe("WOOCOMMERCE_API_ERROR");
    expect((await err(run({ status: 300, body: "{}" }))).code).toBe("WOOCOMMERCE_API_ERROR");
    expect(await run({ status: 200, body: "{}" })).toEqual({});
    expect(await run({ status: 299, body: "[1]" })).toEqual([1]);
  });

  test("non-JSON and empty 2xx bodies -> WOOCOMMERCE_API_ERROR", async () => {
    expect((await err(run({ status: 200, body: "<html>" }))).code).toBe("WOOCOMMERCE_API_ERROR");
    expect((await err(run({ status: 200, body: "" }))).code).toBe("WOOCOMMERCE_API_ERROR");
  });
});

describe("refusingSender (production default)", () => {
  test("rejects with WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE and makes no fetch", async () => {
    const realFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    try {
      const direct = await err(
        refusingSender.send(WOOCOMMERCE_API_ROLE, { method: "GET", url: "/wp-json/wc/v3/orders" }),
      );
      expect(direct.code).toBe("WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE");
      expect(direct.message).toContain("authenticated-send");

      expect((await err(apiGet("orders", refusingSender))).code).toBe(
        "WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE",
      );
      // Default argument is the refusing sender too.
      expect((await err(apiGet("orders"))).code).toBe("WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE");
      expect(fetchCalls).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("main.ts re-exports the seam", () => {
    expect(main.refusingSender).toBe(refusingSender);
    expect(main.apiGet).toBe(apiGet);
    expect(main.WOOCOMMERCE_API_ROLE).toBe("woocommerce-api");
  });
});
